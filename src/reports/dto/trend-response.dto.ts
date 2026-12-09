import { ApiProperty } from '@nestjs/swagger';

export class TrendPointDto {
  @ApiProperty({
    type: String,
    example: '2026-09',
    description: 'Mes del punto, `YYYY-MM`.',
  })
  period: string;

  @ApiProperty({
    type: Number,
    example: 1780197.87,
    description:
      'Balance del mes con la regla de flujo de caja (ADR-014): income − expenses − cardPayments − debtPayments; el dinero recibido no suma. Es igual al `balance` de `GET /reports/period?month=` de ese mes. Puede ser negativo y vale 0 en un mes sin movimientos. Sin redondear.',
  })
  balance: number;
}

export class TrendResponseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-07',
    description:
      'Primer mes del rango efectivo, `YYYY-MM`: el enviado o, si se omitió, el primer mes con movimientos. `null` si se omitió y no hay movimientos que lo definan.',
  })
  from: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-10',
    description:
      'Último mes del rango efectivo, `YYYY-MM`: el enviado o, si se omitió, el último mes con movimientos. `null` si se omitió y no hay movimientos que lo definan.',
  })
  to: string | null;

  @ApiProperty({
    type: [TrendPointDto],
    description:
      'Un punto por cada mes del rango, de más antiguo a más reciente, con los meses sin movimientos en 0. Vacío si el rango no tiene movimientos.',
  })
  points: TrendPointDto[];
}
