import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { withCode } from '../common/error-catalog.js';
import {
  type CreateSavingGoalDto,
  MAX_PERCENTAGE,
} from './dto/create-saving-goal.dto.js';
import type { ListSavingGoalsQueryDto } from './dto/list-saving-goals-query.dto.js';
import type { SavingGoalResponseDto } from './dto/saving-goal-response.dto.js';
import type { UpdateSavingGoalDto } from './dto/update-saving-goal.dto.js';
import { GoalType } from './saving-goal.enums.js';
import { SavingGoal, type SavingGoalDocument } from './saving-goal.schema.js';

const MESSAGES = {
  notFound: 'Meta de ahorro no encontrada',
  duplicate: 'Ya existe una meta de ahorro para ese mes',
  hasSavings: 'No se puede eliminar una meta que ya tiene ahorro registrado',
};

/** El periodo se guarda siempre como el día 1 del mes a medianoche UTC; acepta `YYYY-MM` o `YYYY-MM-DD`. */
const toPeriod = (text: string) =>
  new Date(`${text.slice(0, 7)}-01T00:00:00.000Z`);

/** Lo que el cliente puede ver de una meta: el periodo sale como YYYY-MM y no se expone el usuario. */
export function toSavingGoalResponse(
  goal: SavingGoalDocument,
): SavingGoalResponseDto {
  return {
    id: goal.id,
    goalType: goal.goalType,
    targetValue: goal.targetValue,
    period: goal.period.toISOString().slice(0, 7),
    actualSavings: goal.actualSavings,
    createdAt: goal.createdAt.toISOString(),
    updatedAt: goal.updatedAt.toISOString(),
  };
}

/** Un porcentaje de ahorro no puede pasar de 100; el monto fijo no tiene tope. */
function validateCap(goalType: GoalType, targetValue: number): void {
  if (goalType === GoalType.PERCENTAGE && targetValue > MAX_PERCENTAGE) {
    throw new BadRequestException([
      `targetValue no puede pasar de ${MAX_PERCENTAGE} cuando la meta es un porcentaje`,
    ]);
  }
}

/** El índice único `{ userId, period }` frena las carreras: su error de clave duplicada (11000) es un 409. */
function asConflict(error: unknown): never {
  if ((error as { code?: number })?.code === 11000)
    throw withCode(
      'GOAL_ALREADY_EXISTS',
      new ConflictException(MESSAGES.duplicate),
    );
  throw error;
}

/** Al editar: al menos un campo, ninguno en null (a una meta no se le quita un dato) y un cambio de tipo trae su valor. */
function validateBody(dto: UpdateSavingGoalDto): void {
  const sent = Object.entries(dto).filter(([, value]) => value !== undefined);
  const nulls = sent
    .filter(([, value]) => value === null)
    .map(([field]) => `${field} no puede ser null`);
  if (nulls.length > 0) throw new BadRequestException(nulls);
  if (sent.length === 0)
    throw new BadRequestException([
      'Debes enviar al menos un campo para modificar',
    ]);
  if (dto.goalType !== undefined && dto.targetValue === undefined) {
    throw new BadRequestException([
      'targetValue es obligatorio al cambiar goalType: el valor se valida contra el tipo nuevo',
    ]);
  }
}

@Injectable()
export class SavingGoalsService {
  constructor(
    @InjectModel(SavingGoal.name) private readonly goals: Model<SavingGoal>,
  ) {}

  /** Crea la meta de un mes. Una sola por usuario y mes: si ya existe (incluso por una petición simultánea) es 409. */
  async create(
    userId: string,
    dto: CreateSavingGoalDto,
  ): Promise<SavingGoalResponseDto> {
    validateCap(dto.goalType, dto.targetValue);
    try {
      const goal = await this.goals.create({
        userId: new Types.ObjectId(userId),
        goalType: dto.goalType,
        targetValue: dto.targetValue,
        period: toPeriod(dto.period),
        ...(dto.actualSavings === undefined
          ? {}
          : { actualSavings: dto.actualSavings }),
      });
      return toSavingGoalResponse(goal);
    } catch (error) {
      return asConflict(error);
    }
  }

  /** Las metas del usuario de la más reciente a la más antigua, con los extremos del rango (`YYYY-MM`) incluidos. */
  async list(
    userId: string,
    { from, to }: ListSavingGoalsQueryDto,
  ): Promise<SavingGoalResponseDto[]> {
    if (from && to && from > to)
      throw new BadRequestException(['from no puede ser posterior a to']);
    const range: Record<string, Date> = {};
    if (from) range.$gte = toPeriod(from);
    if (to) range.$lte = toPeriod(to);
    const goals = await this.goals
      .find({
        userId: new Types.ObjectId(userId),
        ...(from || to ? { period: range } : {}),
      })
      .sort({ period: -1 });
    return goals.map(toSavingGoalResponse);
  }

  async get(userId: string, id: string): Promise<SavingGoalResponseDto> {
    return toSavingGoalResponse(await this.findOwned(userId, id));
  }

  /**
   * Edita una meta propia; solo cambia lo que llega. El valor se revalida aquí contra el tipo final, porque el tope
   * de 100 del esquema depende del tipo y no cubre toda ruta de actualización. Mover el periodo a un mes ocupado es
   * 409, también cuando la colisión ocurre entre la lectura y el guardado.
   */
  async update(
    userId: string,
    id: string,
    dto: UpdateSavingGoalDto,
  ): Promise<SavingGoalResponseDto> {
    validateBody(dto);
    const goal = await this.findOwned(userId, id);
    validateCap(
      dto.goalType ?? goal.goalType,
      dto.targetValue ?? goal.targetValue,
    );

    if (dto.goalType !== undefined) goal.goalType = dto.goalType;
    if (dto.targetValue !== undefined) goal.targetValue = dto.targetValue;
    if (dto.period !== undefined) goal.period = toPeriod(dto.period);
    if (dto.actualSavings !== undefined) goal.actualSavings = dto.actualSavings;
    try {
      await goal.save();
    } catch (error) {
      return asConflict(error);
    }
    return toSavingGoalResponse(goal);
  }

  /** Elimina una meta propia sin ahorro registrado (ni positivo ni negativo): con ahorro hay que dejarlo en 0 antes. */
  async remove(userId: string, id: string): Promise<void> {
    const goal = await this.findOwned(userId, id);
    if (goal.actualSavings !== 0)
      throw withCode(
        'GOAL_HAS_SAVINGS',
        new ConflictException(MESSAGES.hasSavings),
      );
    await this.goals.deleteOne({ _id: goal._id });
  }

  /** La meta solo si es del usuario: una inexistente y una ajena dan el mismo 404, para no revelar qué ids existen. */
  private async findOwned(userId: string, id: string) {
    const goal = await this.goals.findOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });
    if (!goal)
      throw withCode(
        'GOAL_NOT_FOUND',
        new NotFoundException(MESSAGES.notFound),
      );
    return goal;
  }
}
