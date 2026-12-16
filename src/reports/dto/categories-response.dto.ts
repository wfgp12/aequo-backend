import { ApiProperty } from '@nestjs/swagger';

export class CategorySpendingDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: '665f1c2e9b1d4a0012ab3a01',
    description:
      'Id de la categoría. `null` solo en la entrada "Sin categoría": gasto cuya categoría ya no se encuentra o que no tiene.',
  })
  categoryId: string | null;

  @ApiProperty({
    type: String,
    example: 'Alimentación',
    description:
      'Nombre actual de la categoría (si se renombra, el reporte muestra el nombre nuevo).',
  })
  name: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'FOOD',
    description:
      'Clave estable de las categorías generales (`FOOD`, `TRANSPORT`, `HOME`, `HEALTH`, `SALARY`, `OTHER_EXPENSES`, `OTHER_INCOME`) para que el cliente traduzca el nombre según el idioma del dispositivo; `name` queda como respaldo. Vale `null` en las categorías del usuario y en la entrada "Sin categoría". Siempre viene.',
  })
  systemKey: string | null;

  @ApiProperty({
    type: Number,
    example: 600000,
    description:
      'Suma del gasto propio de esa categoría en el periodo: los egresos ordinarios más las compras con tarjeta de esa categoría, por su valor completo (no la cuota) y en el mes de la compra.',
  })
  total: number;

  @ApiProperty({
    type: Number,
    example: 60,
    description:
      'Parte del gasto total que representa la categoría: `total` de la categoría ÷ `total` del reporte × 100. Sin redondear: el redondeo lo hace el cliente.',
  })
  percentage: number;
}

export class CategoriesResponseDto {
  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-10-01',
    description: 'Primer día del periodo efectivo del reporte, `YYYY-MM-DD`.',
  })
  from: string;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-10-31',
    description:
      'Último día del periodo efectivo del reporte, `YYYY-MM-DD`, incluido.',
  })
  to: string;

  @ApiProperty({
    type: Number,
    example: 1000000,
    description:
      'Gasto propio del periodo: los egresos ordinarios más las compras con tarjeta (por su valor completo, en el mes de la compra). Es la suma de los `total` de `categories` y ya no es igual a `expenses` de `GET /reports/period`, que no incluye las compras. Los avances, los pagos de tarjeta y los abonos no cuentan. Vale 0 si no hubo gastos.',
  })
  total: number;

  @ApiProperty({
    type: [CategorySpendingDto],
    description:
      'Una entrada por cada categoría con gasto en el periodo (egresos ordinarios y compras con tarjeta juntos, sin distinguir la fuente), de mayor a menor `total` y, en empate, por `name` de la A a la Z. Vacío si no hubo gastos.',
  })
  categories: CategorySpendingDto[];
}
