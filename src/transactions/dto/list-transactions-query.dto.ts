import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsMongoId, IsOptional, IsString, Max, Min } from 'class-validator';
import { CalendarDate } from '../../common/validators.js';
import { TRANSACTION_PAYMENT_METHODS, TransactionType } from '../transaction.enums.js';

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export class ListTransactionsQueryDto {
  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-10-01',
    description:
      'Fecha inicial del filtro Desde/Hasta, YYYY-MM-DD, incluida. Sin ella no hay límite inferior. No puede ser posterior a `to`.',
  })
  @IsOptional()
  @CalendarDate('from')
  from?: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-10-31',
    description: 'Fecha final del filtro Desde/Hasta, YYYY-MM-DD, incluida. Sin ella no hay límite superior.',
  })
  @IsOptional()
  @CalendarDate('to')
  to?: string;

  @ApiPropertyOptional({
    enum: Object.values(TransactionType),
    example: 'EXPENSE',
    description: 'Devuelve solo ingresos o solo egresos.',
  })
  @IsOptional()
  @IsEnum(TransactionType, { message: 'type debe ser INCOME o EXPENSE' })
  type?: TransactionType;

  @ApiPropertyOptional({
    type: String,
    example: '665f1c2e9b1d4a0012ab34ce',
    description: 'Devuelve solo las transacciones de esta categoría.',
  })
  @IsOptional()
  @IsMongoId({ message: 'categoryId debe ser un id de categoría válido' })
  categoryId?: string;

  @ApiPropertyOptional({
    enum: TRANSACTION_PAYMENT_METHODS,
    example: 'CASH',
    description: 'Devuelve solo las transacciones pagadas con este método.',
  })
  @IsOptional()
  @IsIn(TRANSACTION_PAYMENT_METHODS, { message: 'paymentMethod debe ser CASH, DEBIT o TRANSFER' })
  paymentMethod?: (typeof TRANSACTION_PAYMENT_METHODS)[number];

  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    maximum: MAX_LIMIT,
    default: DEFAULT_LIMIT,
    example: 20,
    description: `Cuántas transacciones devolver por página, de 1 a ${MAX_LIMIT}. Por defecto ${DEFAULT_LIMIT}.`,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: `limit debe ser un entero entre 1 y ${MAX_LIMIT}` })
  @Min(1, { message: `limit debe ser un entero entre 1 y ${MAX_LIMIT}` })
  @Max(MAX_LIMIT, { message: `limit debe ser un entero entre 1 y ${MAX_LIMIT}` })
  limit?: number;

  @ApiPropertyOptional({
    type: String,
    example: 'MTc2MTM0NDQwMDAwMF82NmEwYjNjNGQ1ZTZmNzAwMTJhYjM0Y2Q',
    description:
      'Para la carga progresiva: el `nextCursor` de la página anterior, tal cual. Es opaco: no lo interpretes ni lo armes. Sin él se pide la primera página.',
  })
  @IsOptional()
  @IsString({ message: 'cursor debe ser texto' })
  cursor?: string;
}
