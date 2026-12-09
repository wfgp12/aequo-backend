import { PartialType } from '@nestjs/swagger';
import { CreatePurchaseDto } from './create-purchase.dto.js';

/**
 * Los mismos campos y reglas que al crear una compra, todos opcionales. Que llegue al menos uno y que ninguno sea null
 * lo comprueba el servicio, igual que que `categoryId` solo se edite en compras. `cardId`, `type`, la tasa y la
 * bandera no son editables.
 */
export class UpdatePurchaseDto extends PartialType(CreatePurchaseDto) {}
