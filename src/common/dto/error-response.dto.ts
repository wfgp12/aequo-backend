import { STATUS_CODES } from 'node:http';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ERROR_ACTIONS, type ErrorCode } from '../error-catalog.js';

// Forma estándar de error: { statusCode, error, message, code, action? } (la arma `ErrorsModule`).
// Una clase por caso porque cambian los ejemplos y el tipo de `message` (arreglo en las validaciones, texto en el resto).

/** Todo menos `message`, con los ejemplos del estado y del código más representativo de cada clase. */
function errorBase(status: number, code: ErrorCode) {
  abstract class BaseErrorDto {
    @ApiProperty({ type: Number, example: status, description: 'Código HTTP de la respuesta.' })
    statusCode: number;

    @ApiProperty({ type: String, example: STATUS_CODES[status], description: 'Nombre del estado HTTP.' })
    error: string;

    @ApiProperty({
      type: String,
      example: code,
      description:
        'Identificador estable del error, siempre presente: el cliente decide por este campo, no por el texto. El catálogo está en la descripción general.',
    })
    code: string;

    @ApiPropertyOptional({
      type: String,
      // Swagger exige un ejemplo también en los códigos sin `action`.
      example: ERROR_ACTIONS[code] ?? ERROR_ACTIONS.VALIDATION_ERROR,
      description:
        'Qué puede hacer el usuario, en español. Solo algunos códigos la tienen: en los demás la propiedad no aparece.',
    })
    action?: string;
  }
  return BaseErrorDto;
}

export class ValidationErrorDto extends errorBase(400, 'VALIDATION_ERROR') {
  @ApiProperty({
    type: [String],
    example: ['idToken should not be empty', 'idToken must be a string'],
    description:
      'Lista con un mensaje por cada regla de validación incumplida (en español y empezando por el nombre del campo o de la cabecera, salvo algunas reglas; los de `idToken` y «property X should not exist», de un campo no declarado, salen en inglés). Es siempre un arreglo, aunque tenga un solo elemento.',
  })
  message: string[];
}

export class UnauthorizedErrorDto extends errorBase(401, 'INVALID_GOOGLE_TOKEN') {
  @ApiProperty({
    type: String,
    example: 'ID Token inválido o vencido',
    description: 'Motivo del rechazo, en texto. No distingue entre token malformado, vencido o revocado a propósito.',
  })
  message: string;
}

export class InvalidSessionErrorDto extends errorBase(401, 'INVALID_SESSION') {
  @ApiProperty({
    type: String,
    example: 'Sesión inválida o vencida',
    description:
      'Mismo mensaje para token ausente, vencido, manipulado o de un usuario que ya no existe: no se da pistas sobre el motivo.',
  })
  message: string;
}

export class NotFoundErrorDto extends errorBase(404, 'ROUTE_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Cannot POST /auth/dev-login',
    description: 'Mensaje que genera NestJS cuando la ruta no está registrada.',
  })
  message: string;
}

export class InternalErrorDto extends errorBase(500, 'INTERNAL_ERROR') {
  @ApiProperty({
    type: String,
    example: 'Internal server error',
    description: 'Mensaje genérico: el detalle del fallo no se expone al cliente, solo queda en el log del servidor.',
  })
  message: string;
}

export class UnprocessableErrorDto extends errorBase(422, 'IDEMPOTENCY_KEY_REUSED') {
  @ApiProperty({
    type: String,
    example: 'La clave Idempotency-Key ya se usó con otra petición: genera una clave nueva para una acción nueva',
    description: 'La petición está bien formada, pero no se puede procesar tal como llegó.',
  })
  message: string;
}

export class ForbiddenErrorDto extends errorBase(403, 'CATEGORY_IS_DEFAULT') {
  @ApiProperty({
    type: String,
    example: 'Las categorías generales no se pueden modificar',
    description: 'Motivo por el que la operación no está permitida, en texto.',
  })
  message: string;
}

export class ConflictErrorDto extends errorBase(409, 'CATEGORY_ALREADY_EXISTS') {
  @ApiProperty({
    type: String,
    example: 'Ya existe una categoría con ese nombre',
    description: 'Motivo del conflicto con datos que ya existen, en texto.',
  })
  message: string;
}

export class TransactionNotFoundErrorDto extends errorBase(404, 'TRANSACTION_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Transacción no encontrada',
    description:
      'La transacción no existe o es de otro usuario: no se distingue a propósito, para no revelar qué ids existen.',
  })
  message: string;
}

export class GoalNotFoundErrorDto extends errorBase(404, 'GOAL_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Meta de ahorro no encontrada',
    description:
      'La meta no existe o es de otro usuario: no se distingue a propósito, para no revelar qué ids existen.',
  })
  message: string;
}

export class CardNotFoundErrorDto extends errorBase(404, 'CARD_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Tarjeta no encontrada',
    description:
      'La tarjeta no existe o es de otro usuario: no se distingue a propósito, para no revelar qué ids existen.',
  })
  message: string;
}

export class ChargeNotFoundErrorDto extends errorBase(404, 'CHARGE_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Cargo fijo no encontrado',
    description:
      'El cargo no existe, es de otro usuario o es de otra tarjeta que la de la ruta; si la tarjeta de la ruta no es propia, el mensaje es el de tarjeta no encontrada.',
  })
  message: string;
}

export class PaymentNotFoundErrorDto extends errorBase(404, 'CARD_PAYMENT_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Pago no encontrado',
    description:
      'El pago no existe, es de otro usuario, es de otra tarjeta que la de la ruta o la transacción no es un pago de tarjeta; si la tarjeta de la ruta no es propia, el mensaje es `Tarjeta no encontrada`.',
  })
  message: string;
}

export class PurchaseNotFoundErrorDto extends errorBase(404, 'PURCHASE_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Compra no encontrada',
    description:
      'La compra no existe, es de otro usuario o es de otra tarjeta que la de la ruta. Si la tarjeta de la ruta no es propia, el mensaje es `Tarjeta no encontrada`; si la categoría enviada no existe o es de otro usuario, `Categoría no encontrada`.',
  })
  message: string;
}

export class LoanNotFoundErrorDto extends errorBase(404, 'LOAN_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Préstamo no encontrado',
    description:
      'La transacción no existe, es de otro usuario, es de otra deuda o no es un préstamo (un abono, un avance, un egreso). Si la deuda de la ruta no existe o es de otro usuario, el mensaje es `Deuda no encontrada`.',
  })
  message: string;
}

export class DebtNotFoundErrorDto extends errorBase(404, 'DEBT_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Deuda no encontrada',
    description:
      'La deuda no existe o es de otro usuario: no se distingue a propósito, para no revelar qué ids existen.',
  })
  message: string;
}

export class DebtPaymentNotFoundErrorDto extends errorBase(404, 'DEBT_PAYMENT_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Abono no encontrado',
    description:
      'La transacción no existe, es de otro usuario, es de otra deuda o no es un abono (un préstamo, un egreso ordinario). Si la deuda de la ruta no existe o es de otro usuario, el mensaje es `Deuda no encontrada`.',
  })
  message: string;
}

export class ResourceNotFoundErrorDto extends errorBase(404, 'CATEGORY_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Categoría no encontrada',
    description:
      'El recurso no existe o es de otro usuario: no se distingue a propósito, para no revelar qué ids existen.',
  })
  message: string;
}

export class BudgetNotFoundErrorDto extends errorBase(404, 'BUDGET_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Presupuesto no encontrado',
    description:
      'El presupuesto no existe o es de otro usuario: no se distingue a propósito, para no revelar qué ids existen.',
  })
  message: string;
}

export class ObligationNotFoundErrorDto extends errorBase(404, 'OBLIGATION_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Obligación no encontrada',
    description:
      'La obligación no existe o es de otro usuario. Si lo que no existe es la categoría enviada, el código es `CATEGORY_NOT_FOUND`; si es el egreso o la compra que la paga, `TRANSACTION_NOT_FOUND` o `PURCHASE_NOT_FOUND`.',
  })
  message: string;
}

export class ObligationConflictErrorDto extends errorBase(409, 'OBLIGATION_ALREADY_PAID') {
  @ApiProperty({
    type: String,
    example: 'La obligación ya está pagada',
    description:
      'Al pagar: `OBLIGATION_ALREADY_PAID` si la obligación ya tiene un pago, u `OBLIGATION_EXPENSE_IN_USE` si el egreso o la compra enviados ya pagan otra obligación.',
  })
  message: string;
}

export class RecurringIncomeNotFoundErrorDto extends errorBase(404, 'RECURRING_INCOME_NOT_FOUND') {
  @ApiProperty({
    type: String,
    example: 'Ingreso recurrente no encontrado',
    description:
      'El ingreso recurrente no existe o es de otro usuario: no se distingue a propósito, para no revelar qué ids existen. Si lo que no existe es la categoría enviada, el código es `CATEGORY_NOT_FOUND`.',
  })
  message: string;
}

/** El 404 de las rutas que, además del ingreso recurrente, validan una categoría enviada: el `code` dice cuál de las dos no existe. */
export class RecurringIncomeOrCategoryNotFoundErrorDto extends RecurringIncomeNotFoundErrorDto {
  @ApiProperty({
    type: String,
    enum: ['RECURRING_INCOME_NOT_FOUND', 'CATEGORY_NOT_FOUND'],
    example: 'RECURRING_INCOME_NOT_FOUND',
    description:
      'Qué no se encontró: `RECURRING_INCOME_NOT_FOUND` si el ingreso recurrente no existe o es de otro usuario, `CATEGORY_NOT_FOUND` si la categoría enviada no existe o es de otro usuario. El cliente decide por este campo.',
  })
  // Con valor inicial porque redeclara la propiedad de la clase base (solo cambia su documentación).
  override code = 'RECURRING_INCOME_NOT_FOUND';
}
