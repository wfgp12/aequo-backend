import { ApiProperty } from '@nestjs/swagger';
import { RecommendationCode } from '../recommendations.js';

export class RecommendationDto {
  @ApiProperty({
    enum: Object.values(RecommendationCode),
    example: RecommendationCode.CATEGORY_SPIKE,
    description:
      'Qué regla generó el aviso: `NO_GOAL`, `EXPENSES_EXCEED_INCOME`, `GOAL_AT_RISK`, `CATEGORY_SPIKE` o `GOAL_MET`. El cliente decide con este valor cómo mostrarlo.',
  })
  code: RecommendationCode;

  @ApiProperty({
    type: String,
    example:
      'Tu gasto en Alimentación subió $200.000 (50 %) frente al mes anterior.',
    description:
      'Texto en español listo para mostrar; los pesos van redondeados al entero y con punto de miles.',
  })
  message: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: {
      categoryId: '66a0b3c4d5e6f70012ab34cd',
      name: 'Alimentación',
      systemKey: 'FOOD',
      monthSpending: 600000,
      previousMonthSpending: 400000,
      increase: 200000,
      increasePercentage: 50,
    },
    description:
      'Cifras de la regla, sin redondear, para que el cliente arme su propio texto. Dependen del `code` (ver la descripción del endpoint).',
  })
  data: Record<string, number | string | null>;
}

export class RecommendationsResponseDto {
  @ApiProperty({
    type: String,
    example: '2026-11',
    description:
      'Mes calculado, `YYYY-MM`: el de `month` o, sin él, el mes actual en la zona horaria del usuario.',
  })
  period: string;

  @ApiProperty({
    type: [RecommendationDto],
    description:
      'Recomendaciones del mes en el orden fijo: sin meta, gastos superan ingreso, meta en riesgo, categoría disparada, meta cubierta. Lista vacía (`[]`) si ninguna regla aplica.',
  })
  recommendations: RecommendationDto[];
}
