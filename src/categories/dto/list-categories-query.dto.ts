import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { TransactionType } from '../../transactions/transaction.enums.js';

export class ListCategoriesQueryDto {
  @ApiPropertyOptional({
    enum: Object.values(TransactionType),
    example: 'EXPENSE',
    description: 'Devuelve solo las categorías de este tipo. Sin este filtro devuelve las de ingreso y las de egreso.',
  })
  @IsOptional()
  @IsEnum(TransactionType, { message: 'type debe ser INCOME o EXPENSE' })
  type?: TransactionType;
}
