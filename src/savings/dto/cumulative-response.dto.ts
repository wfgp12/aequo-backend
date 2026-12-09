import { ApiProperty } from '@nestjs/swagger';

export class CumulativeMonthDto {
  @ApiProperty({
    type: String,
    example: '2026-09',
    description: 'Mes de la meta, `YYYY-MM`.',
  })
  period: string;

  @ApiProperty({
    type: Number,
    example: -80000,
    description:
      'Ahorro real guardado en la meta de ese mes, en pesos. Puede ser negativo.',
  })
  actualSavings: number;

  @ApiProperty({
    type: Number,
    example: 170000,
    description:
      'Suma de los `actualSavings` de todos los meses hasta este, incluido.',
  })
  cumulative: number;
}

export class CumulativeResponseDto {
  @ApiProperty({
    type: Number,
    example: 320000,
    description:
      'Ahorro real acumulado: el `cumulative` del último mes. Vale 0 si no hay metas.',
  })
  total: number;

  @ApiProperty({
    type: () => [CumulativeMonthDto],
    description:
      'Un elemento por cada meta del usuario, de la más antigua a la más reciente. Los meses sin meta no aparecen.',
  })
  months: CumulativeMonthDto[];
}
