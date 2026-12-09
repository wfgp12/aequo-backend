import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { CalendarMonth } from '../../common/validators.js';
import { PurchaseType } from '../credit-purchase.enums.js';

export class ListPurchasesQueryDto {
  @ApiPropertyOptional({
    enum: Object.values(PurchaseType),
    example: 'PURCHASE',
    description: 'Filtra por tipo: `PURCHASE` solo las compras, `CASH_ADVANCE` solo los avances. Sin él, ambos.',
  })
  @IsOptional()
  @IsEnum(PurchaseType, { message: 'type debe ser PURCHASE o CASH_ADVANCE' })
  type?: PurchaseType;

  @ApiPropertyOptional({
    type: String,
    example: '2026-11',
    description:
      'Filtra por el mes (`YYYY-MM`) de la **fecha de la compra** (no el del primer pago), con ambos extremos del mes incluidos. Sin él, todos los meses.',
  })
  @IsOptional()
  @CalendarMonth('month')
  month?: string;
}
