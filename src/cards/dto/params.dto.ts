import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId } from 'class-validator';

/** Ruta `/cards/:id`. */
export class IdCardParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab34cd',
    description: 'Id de la tarjeta, tal como lo devuelven POST y GET /cards.',
  })
  @IsMongoId({ message: 'id debe ser un id de tarjeta válido' })
  id: string;
}

/** Rutas `/cards/:cardId/charges`, `…/purchases`, `…/cash-advances` y `…/payments`. */
export class CardIdParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab34cd',
    description: 'Id de la tarjeta dueña de los cargos, compras, avances o pagos, tal como lo devuelven POST y GET /cards.',
  })
  @IsMongoId({ message: 'cardId debe ser un id de tarjeta válido' })
  cardId: string;
}

/** Ruta `/cards/:cardId/charges/:id`. */
export class IdChargeParamDto extends CardIdParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab34ce',
    description: 'Id del cargo fijo, tal como lo devuelven POST y GET /cards/:cardId/charges.',
  })
  @IsMongoId({ message: 'id debe ser un id de cargo fijo válido' })
  id: string;
}

/** Ruta `/cards/:cardId/purchases/:id`. */
export class IdPurchaseParamDto extends CardIdParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab34cf',
    description: 'Id de la compra o del avance, tal como lo devuelven POST y GET /cards/:cardId/purchases.',
  })
  @IsMongoId({ message: 'id debe ser un id de compra válido' })
  id: string;
}

/** Ruta `/cards/:cardId/payments/:id`. */
export class IdPaymentParamDto extends CardIdParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3501',
    description: 'Id del pago, tal como lo devuelven POST y GET /cards/:cardId/payments.',
  })
  @IsMongoId({ message: 'id debe ser un id de pago válido' })
  id: string;
}
