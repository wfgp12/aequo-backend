import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId } from 'class-validator';
import { CalendarMonth } from '../../common/validators.js';

/** Ruta `/budgets/:id`. */
export class BudgetIdParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3601',
    description: 'Id del presupuesto, tal como lo devuelven PUT y GET /budgets.',
  })
  @IsMongoId({ message: 'id debe ser un id de presupuesto válido' })
  id: string;
}

/** Rutas `/fixed-obligations/:id` y `/fixed-obligations/:id/payment`. */
export class ObligationIdParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3701',
    description: 'Id de la obligación fija, tal como lo devuelven POST y GET /fixed-obligations.',
  })
  @IsMongoId({ message: 'id debe ser un id de obligación válido' })
  id: string;
}

/** Query de `GET /budgets` y `GET /fixed-obligations`: el mes, obligatorio. */
export class PeriodQueryDto {
  @ApiProperty({
    type: String,
    example: '2026-12',
    description: 'Mes que se consulta, en formato `YYYY-MM` (de 01 a 12). Obligatorio; no admite una fecha completa.',
  })
  @CalendarMonth('period')
  period: string;
}
