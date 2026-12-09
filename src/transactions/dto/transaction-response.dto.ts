import { ApiProperty } from '@nestjs/swagger';
import { CategorySummaryDto } from '../../categories/dto/category-response.dto.js';
import { FlowType, TRANSACTION_PAYMENT_METHODS, TransactionType } from '../transaction.enums.js';

export class TransactionResponseDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab34cd',
    description: 'Identificador de la transacción (ObjectId de MongoDB).',
  })
  id: string;

  @ApiProperty({ enum: Object.values(TransactionType), example: 'EXPENSE', description: 'Ingreso o egreso.' })
  type: TransactionType;

  @ApiProperty({
    type: Number,
    example: 45000,
    description: 'Valor en pesos colombianos. Siempre positivo: el signo lo da el tipo.',
  })
  amount: number;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-10-20',
    description: 'Fecha del movimiento, YYYY-MM-DD, sin hora ni zona horaria.',
  })
  date: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '665f1c2e9b1d4a0012ab34cd',
    description:
      'Id de la categoría. Es null en las transacciones que no cuentan por categoría (pagos de tarjeta y abonos a deudas), que crean otros módulos.',
  })
  categoryId: string | null;

  @ApiProperty({
    type: CategorySummaryDto,
    nullable: true,
    description:
      'La categoría completa (id, name, type, isDefault y systemKey), para mostrar su nombre sin otra petición. Es null en las transacciones sin categoría.',
  })
  category: CategorySummaryDto | null;

  @ApiProperty({
    enum: TRANSACTION_PAYMENT_METHODS,
    example: 'CASH',
    description: 'Método con que se movió el dinero.',
  })
  paymentMethod: string;

  @ApiProperty({
    type: String,
    example: 'Mercado de la semana',
    description: 'Descripción del usuario; cadena vacía si no escribió ninguna.',
  })
  description: string;

  @ApiProperty({
    enum: Object.values(FlowType),
    example: 'REGULAR',
    description:
      'Cómo cuenta en el balance y los reportes (ADR-014). Las que se crean con POST /transactions son siempre REGULAR.',
  })
  flowType: FlowType;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-10-20T15:30:00.000Z',
    description: 'Fecha y hora (ISO 8601, UTC) en que se registró la transacción.',
  })
  createdAt: string;
}
