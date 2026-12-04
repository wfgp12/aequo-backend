import { ApiProperty } from '@nestjs/swagger';
import { CodigoRecomendacion } from '../recomendaciones.js';

export class RecomendacionDto {
  @ApiProperty({
    enum: Object.values(CodigoRecomendacion),
    example: CodigoRecomendacion.CATEGORIA_DISPARADA,
    description:
      'Qué regla generó el aviso: `SIN_META`, `GASTOS_SUPERAN_INGRESO`, `META_EN_RIESGO`, `CATEGORIA_DISPARADA` o `META_CUBIERTA`. El cliente decide con este valor cómo mostrarlo.',
  })
  codigo: CodigoRecomendacion;

  @ApiProperty({
    type: String,
    example:
      'Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.',
    description:
      'Texto en español listo para mostrar; los pesos van redondeados al entero y con punto de miles.',
  })
  mensaje: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: {
      categoriaId: '66a0b3c4d5e6f70012ab34cd',
      nombre: 'Mercado',
      gastoMes: 600000,
      gastoMesAnterior: 400000,
      aumento: 200000,
      porcentajeAumento: 50,
    },
    description:
      'Cifras de la regla, sin redondear, para que el cliente arme su propio texto. Dependen del `codigo` (ver la descripción del endpoint).',
  })
  datos: Record<string, number | string>;
}

export class RecomendacionesRespuestaDto {
  @ApiProperty({
    type: String,
    example: '2026-11',
    description:
      'Mes calculado, `YYYY-MM`: el de `mes` o, sin él, el mes actual en la zona horaria del usuario.',
  })
  periodo: string;

  @ApiProperty({
    type: [RecomendacionDto],
    description:
      'Recomendaciones del mes en el orden fijo: sin meta, gastos superan ingreso, meta en riesgo, categoría disparada, meta cubierta. Lista vacía (`[]`) si ninguna regla aplica.',
  })
  recomendaciones: RecomendacionDto[];
}
