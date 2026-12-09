import { ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { ValidateIf } from 'class-validator';
import { CreatePurchaseDto, PURCHASE_DESCRIPTION_MAX, PurchaseDescription } from './create-purchase.dto.js';

export const CASH_ADVANCE_DESCRIPTION = 'Avance en efectivo';

/** Un avance no lleva categoría (la fija el servidor) y su descripción es opcional. */
export class CreateCashAdvanceDto extends OmitType(CreatePurchaseDto, ['categoryId', 'description'] as const) {
  @ApiPropertyOptional({
    type: String,
    maxLength: PURCHASE_DESCRIPTION_MAX,
    example: 'Avance para el arriendo',
    description: `Para qué es el avance, de 1 a ${PURCHASE_DESCRIPTION_MAX} caracteres (se recortan los espacios de los extremos). Opcional: sin ella es "${CASH_ADVANCE_DESCRIPTION}".`,
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @PurchaseDescription()
  description?: string;
}
