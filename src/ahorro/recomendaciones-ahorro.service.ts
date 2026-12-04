import { Inject, Injectable } from '@nestjs/common';
import { ReportesService } from '../reportes/reportes.service.js';
import type { RecomendacionesQueryDto } from './dto/recomendaciones-query.dto.js';
import type { RecomendacionesRespuestaDto } from './dto/recomendaciones-respuesta.dto.js';
import { ProgresoAhorroService } from './progreso-ahorro.service.js';
import { generarRecomendaciones } from './recomendaciones.js';

/** Mes calendario anterior de un `YYYY-MM`, sin restar a una fecha (evita errores con los días 29, 30 y 31). */
const mesAnterior = (periodo: string): string => {
  const [anio, mes] = periodo.split('-').map(Number);
  return mes === 1
    ? `${anio - 1}-12`
    : `${anio}-${String(mes - 1).padStart(2, '0')}`;
};

/** Recomendaciones de ahorro del mes (RF-46): reúne las cifras ya calculadas y aplica las reglas de 4.2.1. */
@Injectable()
export class RecomendacionesAhorroService {
  constructor(
    @Inject(ProgresoAhorroService)
    private readonly progreso: ProgresoAhorroService,
    @Inject(ReportesService) private readonly reportes: ReportesService,
  ) {}

  /**
   * Solo lee y no guarda nada (ADR-0015). Ingreso, egresos y meta salen del progreso, y el gasto por categoría del
   * reporte por categoría de cada mes (mismas cifras que ve el usuario; ADR-014: incluye las compras con tarjeta, 3.1.5).
   */
  async obtener(
    usuarioId: string,
    { mes }: RecomendacionesQueryDto,
    zona?: string,
  ): Promise<RecomendacionesRespuestaDto> {
    const { periodo, ingresoPropio, egresos, meta } =
      await this.progreso.obtenerProgreso(usuarioId, { mes }, zona);
    const [actual, anterior] = await Promise.all([
      this.reportes.obtenerPorCategoria(usuarioId, { mes: periodo }),
      this.reportes.obtenerPorCategoria(usuarioId, {
        mes: mesAnterior(periodo),
      }),
    ]);
    const previo = new Map(
      anterior.categorias.map(({ categoriaId, total }) => [categoriaId, total]),
    );

    // El orden del reporte (mayor gasto, luego nombre) desempata de forma estable (E5). Se omiten «Sin categoría»
    // (E2) y las categorías sin gasto este mes: no pueden dispararse.
    const gastoPorCategoria = actual.categorias.flatMap(
      ({ categoriaId, nombre, total }) =>
        categoriaId
          ? [
              {
                categoriaId,
                nombre,
                gastoMes: total,
                gastoMesAnterior: previo.get(categoriaId) ?? 0,
              },
            ]
          : [],
    );

    return {
      periodo,
      recomendaciones: generarRecomendaciones({
        ingresoPropio,
        egresos,
        montoMeta: meta?.montoMeta ?? null,
        gastoPorCategoria,
      }),
    };
  }
}
