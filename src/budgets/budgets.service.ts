import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { CategoriesService } from '../categories/categories.service.js';
import { budgetNotFound, findExpenseCategory, isDuplicateKey } from './budget-errors.js';
import { Budget, type BudgetDocument } from './budget.schema.js';
import type { BudgetResponseDto } from './dto/budget-response.dto.js';
import type { PutBudgetDto } from './dto/put-budget.dto.js';
import { periodText, toPeriod } from './period.js';

/** Lo que el cliente puede ver de un presupuesto: sin usuario, `_id` ni `__v`, y el mes como `YYYY-MM`. */
export function toBudgetResponse(budget: BudgetDocument): BudgetResponseDto {
  return {
    id: budget.id,
    categoryId: String(budget.categoryId),
    period: periodText(budget.period),
    amount: budget.amount,
    createdAt: budget.createdAt.toISOString(),
    updatedAt: budget.updatedAt.toISOString(),
  };
}

@Injectable()
export class BudgetsService {
  constructor(
    @InjectModel(Budget.name) private readonly budgets: Model<Budget>,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
  ) {}

  /**
   * Define el presupuesto de una categoría en un mes: lo crea o, si ya existe, le cambia el monto (CU-22 2a). Es un
   * `upsert` sobre el índice único `{ userId, period, categoryId }`, así que repetirlo es inofensivo.
   */
  async define(userId: string, dto: PutBudgetDto): Promise<BudgetResponseDto> {
    const category = await findExpenseCategory(this.categories, userId, dto.categoryId);
    const filter = { userId: new Types.ObjectId(userId), categoryId: category._id, period: toPeriod(dto.period) };
    const upsert = () =>
      this.budgets.findOneAndUpdate(filter, { $set: { amount: dto.amount } }, { upsert: true, returnDocument: 'after' });
    // Dos peticiones a la vez para un presupuesto que no existe: el índice único frena a la segunda, que reintenta y actualiza.
    const budget = await upsert().catch((error: unknown) => {
      if (!isDuplicateKey(error)) throw error;
      return upsert();
    });
    return toBudgetResponse(budget);
  }

  /** Los presupuestos del usuario en un mes, el más antiguo primero. */
  async list(userId: string, period: string): Promise<{ items: BudgetResponseDto[] }> {
    const budgets = await this.budgets
      .find({ userId: new Types.ObjectId(userId), period: toPeriod(period) })
      .sort({ createdAt: 1, _id: 1 });
    return { items: budgets.map(toBudgetResponse) };
  }

  async remove(userId: string, id: string): Promise<void> {
    const { deletedCount } = await this.budgets.deleteOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });
    if (deletedCount === 0) throw budgetNotFound();
  }
}
