import { ApiProperty } from '@nestjs/swagger';

export class DebtSummaryResponseDto {
  @ApiProperty({
    type: Number,
    minimum: 0,
    example: 2428233.68186937,
    description:
      'Lo que el usuario debe en tarjetas de crédito, en pesos y sin redondear: la suma de `totalDebt` de todas sus tarjetas en `GET /cards` (cuotas con los intereses de las futuras, sin cargos fijos). 0 si no tiene tarjetas o ninguna debe.',
  })
  cards: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    example: 2820000,
    description:
      'Lo que el usuario debe a otras personas por préstamos recibidos, en pesos y sin redondear: el `totalOwed` de `GET /debts`, que suma solo los saldos positivos (un saldo a favor no resta). Acumula interés solo hasta hoy. 0 si no tiene deudas.',
  })
  loans: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    example: 5248233.68186937,
    description:
      '`cards + loans`, en pesos y sin redondear. Es deuda comprometida, no lo que costaría saldarla hoy: `cards` incluye los intereses de las cuotas futuras y `loans` solo el interés hasta hoy.',
  })
  total: number;
}
