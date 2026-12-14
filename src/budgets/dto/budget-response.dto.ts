import { ApiProperty } from '@nestjs/swagger';

export class BudgetResponseDto {
  @ApiProperty({ type: String, example: '66a0b3c4d5e6f70012ab3601', description: 'Identificador del presupuesto.' })
  id: string;

  @ApiProperty({
    type: String,
    example: '665f1c2e9b1d4a0012ab34cd',
    description: 'Id de la categoría de egresos presupuestada.',
  })
  categoryId: string;

  @ApiProperty({ type: String, example: '2026-12', description: 'Mes del presupuesto, `YYYY-MM`.' })
  period: string;

  @ApiProperty({
    type: Number,
    example: 600000,
    description:
      'Monto presupuestado en pesos colombianos, sin redondear. No incluye lo gastado: eso se calcula aparte.',
  })
  amount: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-01T15:04:05.000Z',
    description: 'Cuándo se creó, ISO 8601 en UTC.',
  })
  createdAt: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-03T09:30:00.000Z',
    description: 'Cuándo se modificó por última vez, ISO 8601 en UTC.',
  })
  updatedAt: string;
}
