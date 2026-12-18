import { ApiProperty } from '@nestjs/swagger';

export class ContributionSettingsResponseDto {
  @ApiProperty({
    type: Boolean,
    example: true,
    description: '`true` si los aportes se descuentan del ingreso propio en el resumen. Sin configuración guardada es `false`.',
  })
  active: boolean;

  @ApiProperty({
    type: Number,
    example: 2000000,
    description: 'Base de cotización mensual en pesos, sin redondear. Sin configuración guardada es 0.',
  })
  contributionBase: number;

  @ApiProperty({
    type: Number,
    example: 4,
    description: 'Porcentaje de salud sobre la base, sin redondear. Sin configuración guardada es 0.',
  })
  healthPercentage: number;

  @ApiProperty({
    type: Number,
    example: 4,
    description: 'Porcentaje de pensión sobre la base, sin redondear. Sin configuración guardada es 0.',
  })
  pensionPercentage: number;

  @ApiProperty({
    type: Number,
    example: 0.522,
    description: 'Porcentaje de ARL sobre la base, sin redondear. Sin configuración guardada es 0.',
  })
  arlPercentage: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-10T15:30:00.000Z',
    description:
      'Instante ISO-8601 de la última vez que se guardó la configuración; `null` mientras el usuario nunca la ha guardado.',
  })
  updatedAt: string | null;
}

export class ContributionsSummaryResponseDto {
  @ApiProperty({ type: String, example: '2026-12', description: 'El mes calculado, siempre `YYYY-MM`.' })
  period: string;

  @ApiProperty({
    type: Boolean,
    example: true,
    description: '`true` si la configuración está activa. Con `false` (o sin configuración) todos los aportes valen 0.',
  })
  active: boolean;

  @ApiProperty({
    type: Number,
    example: 3500000,
    description:
      'Ingreso propio del mes en pesos: el `income` de `GET /reports/period` para ese mes (ingresos ordinarios; no cuenta el dinero recibido).',
  })
  ownIncome: number;

  @ApiProperty({
    type: Number,
    example: 80000,
    description: 'Aporte de salud: base × porcentaje de salud / 100. Sin redondear.',
  })
  health: number;

  @ApiProperty({
    type: Number,
    example: 80000,
    description: 'Aporte de pensión: base × porcentaje de pensión / 100. Sin redondear.',
  })
  pension: number;

  @ApiProperty({
    type: Number,
    example: 10440,
    description: 'Aporte de ARL: base × porcentaje de ARL / 100. Sin redondear.',
  })
  arl: number;

  @ApiProperty({
    type: Number,
    example: 170440,
    description:
      'Suma exacta de salud, pensión y ARL (no de los conceptos redondeados). Sigue la configuración aunque el mes no tenga ingreso propio.',
  })
  total: number;

  @ApiProperty({
    type: Number,
    example: 170440,
    description: 'Lo que realmente se descuenta del ingreso propio: el menor entre `total` e `ownIncome`; 0 si está desactivada.',
  })
  deducted: number;

  @ApiProperty({
    type: Number,
    example: 3329560,
    description: 'Ingreso propio neto: `ownIncome − deducted`. Nunca es negativo.',
  })
  netOwnIncome: number;
}
