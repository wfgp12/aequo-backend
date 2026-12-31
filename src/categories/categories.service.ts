import {
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { Budget } from '../budgets/budget.schema.js';
import { FixedObligation } from '../budgets/fixed-obligation.schema.js';
import { CreditPurchase } from '../cards/credit-purchase.schema.js';
import { withCode } from '../common/error-catalog.js';
import { RecurringIncome } from '../incomes/recurring-income.schema.js';
import type { TransactionType } from '../transactions/transaction.enums.js';
import { Transaction } from '../transactions/transaction.schema.js';
import { CATEGORY_ICONS, Category, type CategoryDocument } from './category.schema.js';
import type { CategoryResponseDto, CategorySummaryDto } from './dto/category-response.dto.js';
import type { CreateCategoryDto } from './dto/create-category.dto.js';
import type { UpdateCategoryDto } from './dto/update-category.dto.js';

/** Para comparar nombres sin distinguir mayúsculas ni tildes: "Alimentación" y "alimentacion" son el mismo. */
const normalize = (text: string) =>
  text
    .trim()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('es');

export function toCategorySummary(category: CategoryDocument): CategorySummaryDto {
  return {
    id: category.id,
    name: category.name,
    type: category.type,
    isDefault: category.isDefault,
    systemKey: category.systemKey ?? null,
    // El administrador escribe en la base a mano: lo que no esté en la lista sale como TAG.
    icon: CATEGORY_ICONS.find((icon) => icon === category.icon) ?? 'TAG',
  };
}

@Injectable()
export class CategoriesService {
  constructor(
    @InjectModel(Category.name) private readonly categories: Model<Category>,
    @InjectModel(Transaction.name) private readonly transactions: Model<Transaction>,
    @InjectModel(CreditPurchase.name) private readonly purchases: Model<CreditPurchase>,
    @InjectModel(Budget.name) private readonly budgets: Model<Budget>,
    @InjectModel(FixedObligation.name) private readonly obligations: Model<FixedObligation>,
    @InjectModel(RecurringIncome.name) private readonly recurringIncomes: Model<RecurringIncome>,
  ) {}

  /** Las categorías que el usuario puede usar: las generales del sistema y las suyas. */
  async list(userId: string, type?: TransactionType): Promise<CategoryResponseDto[]> {
    const categories = await this.categories.find({
      userId: { $in: [null, new Types.ObjectId(userId)] },
      ...(type ? { type } : {}),
    });
    const usage = await this.countUsage(
      userId,
      categories.map((category) => category._id),
    );
    return [...categories]
      .sort(
        (a, b) =>
          a.type.localeCompare(b.type) ||
          Number(b.isDefault) - Number(a.isDefault) ||
          a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }),
      )
      .map((category) => ({ ...toCategorySummary(category), ...usage(category._id) }));
  }

  async create(userId: string, dto: CreateCategoryDto): Promise<CategoryResponseDto> {
    await this.validateFreeName(userId, dto.type, dto.name);
    // ponytail: dos altas simultáneas con el mismo nombre podrían colarse; con un índice único por nombre normalizado se cerraría.
    const category = await this.categories.create({
      userId: new Types.ObjectId(userId),
      name: dto.name,
      type: dto.type,
      isDefault: false,
      isFallback: false,
      icon: dto.icon ?? 'TAG',
    });
    return { ...toCategorySummary(category), entries: 0, usageCount: 0 };
  }

  async update(userId: string, id: string, { name, icon }: UpdateCategoryDto): Promise<CategoryResponseDto> {
    const category = await this.findOwned(userId, id, 'modificar');
    if (name !== undefined) {
      await this.validateFreeName(userId, category.type, name, id);
      category.name = name;
    }
    if (icon !== undefined) {
      category.icon = icon;
    }
    // Solo lo modificado: un icono inválido ya guardado no debe impedir renombrar.
    await category.save({ validateModifiedOnly: true });
    const usage = await this.countUsage(userId, [category._id]);
    return { ...toCategorySummary(category), ...usage(category._id) };
  }

  /**
   * Elimina una categoría personalizada. Sus movimientos pasan solos a la categoría general de respaldo del mismo
   * tipo (RF-12), así que ningún movimiento queda sin categoría. Los movimientos se reasignan antes de borrar la
   * categoría: si algo falla a mitad, la categoría sigue existiendo y la petición se puede repetir.
   */
  async remove(userId: string, id: string): Promise<void> {
    const category = await this.findOwned(userId, id, 'eliminar');
    await this.reassignToFallback(userId, category);
    await this.categories.deleteOne({ _id: category._id });
  }

  /** La categoría solo si el usuario puede usarla (general o suya); null en cualquier otro caso. */
  async findAvailable(userId: string, id: string): Promise<CategoryDocument | null> {
    const category = await this.categories.findById(id);
    if (!category || (category.userId && String(category.userId) !== userId)) {
      return null;
    }
    return category;
  }

  /** Varias categorías por id, indexadas por id, para completar el listado de transacciones con su nombre. */
  async findByIds(ids: string[]): Promise<Map<string, CategoryDocument>> {
    if (ids.length === 0) {
      return new Map();
    }
    const categories = await this.categories.find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } });
    return new Map(categories.map((category) => [String(category._id), category]));
  }

  /** Para editar o eliminar: debe ser del usuario (404 si no existe o es de otro) y no general (403). */
  private async findOwned(userId: string, id: string, action: 'modificar' | 'eliminar') {
    const category = await this.findAvailable(userId, id);
    if (!category) {
      throw withCode('CATEGORY_NOT_FOUND', new NotFoundException('Categoría no encontrada'));
    }
    if (category.isDefault) {
      throw withCode(
        'CATEGORY_IS_DEFAULT',
        new ForbiddenException(`Las categorías generales no se pueden ${action}`),
      );
    }
    return category;
  }

  /** La categoría general de respaldo ("Otros") del tipo dado: adonde van los movimientos de una categoría eliminada. */
  async findFallback(type: TransactionType): Promise<CategoryDocument> {
    const fallback = await this.categories.findOne({ isFallback: true, type });
    if (!fallback) {
      // Un error de datos, no del cliente: la siembra debe haber creado una de respaldo por tipo.
      throw new InternalServerErrorException(`No existe la categoría general de respaldo de ${type}`);
    }
    return fallback;
  }

  /**
   * Mueve a la categoría de respaldo los ingresos recurrentes, las transacciones, las compras con tarjeta y las
   * obligaciones fijas de la categoría que se elimina, y elimina sus presupuestos: un monto por categoría no se puede
   * juntar con otro (D11). Los ingresos recurrentes van ANTES que las transacciones: una generación que corre a la vez
   * relee su ingreso después de crear (`IncomesService.followCategory`) y, si ya lo ve movido, corrige lo que creó con
   * la categoría vieja; si no lo ve movido, sus transacciones quedan dentro de este mismo movimiento.
   */
  private async reassignToFallback(userId: string, category: CategoryDocument): Promise<void> {
    const fallback = await this.findFallback(category.type);
    const filter = { userId: new Types.ObjectId(userId), categoryId: category._id };
    await this.recurringIncomes.updateMany(filter, { categoryId: fallback._id });
    await this.transactions.updateMany(filter, { categoryId: fallback._id });
    await this.purchases.updateMany(filter, { categoryId: fallback._id });
    await this.obligations.updateMany(filter, { categoryId: fallback._id });
    await this.budgets.deleteMany(filter);
  }

  private async validateFreeName(userId: string, type: TransactionType, name: string, ignoreId?: string) {
    const existing = await this.categories.find({
      userId: { $in: [null, new Types.ObjectId(userId)] },
      type,
    });
    const key = normalize(name);
    if (existing.some((other) => String(other._id) !== ignoreId && normalize(other.name) === key)) {
      throw withCode('CATEGORY_ALREADY_EXISTS', new ConflictException('Ya existe una categoría con ese nombre'));
    }
  }

  /**
   * `entries` son los movimientos del usuario en cada categoría; `usageCount` suma además sus compras con tarjeta. Un
   * avance tiene `transactionId` y no cuenta: su categoría la asigna el servidor, no el usuario.
   */
  private async countUsage(userId: string, categoryIds: Types.ObjectId[]) {
    const match = { userId: new Types.ObjectId(userId), categoryId: { $in: categoryIds } };
    const group = { $group: { _id: '$categoryId', total: { $sum: 1 } } };
    type Row = { _id: Types.ObjectId; total: number };
    const [transactions, purchases] = await Promise.all([
      this.transactions.aggregate<Row>([{ $match: match }, group]),
      this.purchases.aggregate<Row>([{ $match: { ...match, transactionId: null } }, group]),
    ]);
    const totals = (rows: Row[]) => new Map(rows.map((row) => [String(row._id), row.total]));
    const [entries, bought] = [totals(transactions), totals(purchases)];
    return (categoryId: Types.ObjectId) => {
      const id = String(categoryId);
      const own = entries.get(id) ?? 0;
      return { entries: own, usageCount: own + (bought.get(id) ?? 0) };
    };
  }
}
