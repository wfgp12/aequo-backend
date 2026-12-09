import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { TrendQueryDto } from './trend-query.dto.js';

/** Qué se compara entre los meses (RF-16). Cerrada: un tipo no soportado se rechaza con 400. */
export enum ComparisonType {
  BALANCE = 'balance',
  INCOME_EXPENSES = 'income-expenses',
  CATEGORY = 'category',
}

export class ComparisonQueryDto extends TrendQueryDto {
  @ApiProperty({
    enum: ComparisonType,
    example: ComparisonType.BALANCE,
    description:
      'Qué se compara en cada mes. `balance`: el balance del mes; `income-expenses`: el ingreso y el gasto propios; `category`: el gasto total y su distribución por categoría, con las compras con tarjeta incluidas. Obligatorio.',
  })
  @IsIn(Object.values(ComparisonType), {
    message: `type debe ser uno de: ${Object.values(ComparisonType).join(', ')}`,
  })
  type: ComparisonType;
}
