import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId } from 'class-validator';

/** Ruta `/recurring-incomes/:id`. */
export class RecurringIncomeIdParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3801',
    description: 'Id del ingreso recurrente, tal como lo devuelven POST y GET /recurring-incomes.',
  })
  @IsMongoId({ message: 'id debe ser un id de ingreso recurrente válido' })
  id: string;
}

/** `GET /recurring-incomes` no admite parámetros: existe para que el ValidationPipe estricto rechace cualquiera que llegue. */
export class ListRecurringIncomesQueryDto {}
