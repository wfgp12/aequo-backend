import mongoose from 'mongoose';
import { codigosDe, recomendacion, sembrarMesBaseConCategorias } from '../../test/ahorro/arnes-recomendaciones.js';
import { cerca, OTRO_USUARIO_ID, usarEntornoProgreso } from '../../test/ahorro/arnes-progreso.js';

const ObjectId = mongoose.Types.ObjectId;

/**
 * GET /ahorro/recomendaciones con compras con tarjeta (RF-46, paquete 3.1.5): el gasto por categoría de la regla es el de
 * `GET /reportes/categorias`, que desde 3.1.5 suma las compras `COMPRA` por su valor completo y en el mes de su `fecha`
 * (los avances no cuentan). El ingreso propio, los egresos y la meta no cambian: una compra no afecta el balance hasta
 * que se paga la tarjeta (ADR-014). «Mes base» = 2026-11 con las categorías `Arriendo` y `Mercado`; octubre no tiene
 * movimientos salvo que la prueba los siembre. Criterios en `criterios/04-recomendaciones.md`, «Revisión por el paquete
 * 3.1.5» (CA-RF46-65 a 73; CA-RF46-64 está en `recomendaciones-categorias.integration.spec.ts`).
 */
describe('GET /ahorro/recomendaciones con compras con tarjeta (RF-46, integración)', () => {
  const entorno = usarEntornoProgreso({ conErrores: true });

  const consultar = async (mes = '2026-11') => {
    const respuesta = await entorno.recomendaciones(`mes=${mes}`);
    expect(respuesta.status).toBe(200);
    return respuesta.body;
  };
  const metaFija = (valorObjetivo: number, periodo = '2026-11') =>
    entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo, periodo });
  const disparadas = (body: any) => body.recomendaciones.filter((r: any) => r.codigo === 'CATEGORIA_DISPARADA');

  it('CA-RF46-65 una categoría que solo tiene compras con tarjeta también se compara', async () => {
    sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    const salud = entorno.categoria('Salud');
    await entorno.compraEn(salud, '2026-10-12', 100_000);
    await entorno.compraEn(salud, '2026-11-12', 150_000);

    const body = await consultar();

    expect(codigosDe(body)).toEqual(['CATEGORIA_DISPARADA', 'META_CUBIERTA']);
    expect(body.recomendaciones[0].datos).toMatchObject({
      categoriaId: salud,
      nombre: 'Salud',
      gastoMes: 150_000,
      gastoMesAnterior: 100_000,
      aumento: 50_000,
    });
    cerca(body.recomendaciones[0].datos.porcentajeAumento, 50);
    expect(body.recomendaciones[1].datos.ahorroDelMes).toBe(300_000);
  });

  it('CA-RF46-66 el mes anterior también suma las compras con tarjeta', async () => {
    const { mercado } = sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    await entorno.compraEn(mercado, '2026-10-15', 400_000);

    const body = await consultar();

    expect(codigosDe(body)).toEqual(['CATEGORIA_DISPARADA', 'META_CUBIERTA']);
    expect(body.recomendaciones[0].datos).toMatchObject({
      nombre: 'Mercado',
      gastoMes: 600_000,
      gastoMesAnterior: 400_000,
      aumento: 200_000,
    });
    cerca(body.recomendaciones[0].datos.porcentajeAumento, 50);
  });

  it('CA-RF46-67 el gasto por categoría es el de GET /reportes/categorias con compras presentes', async () => {
    const { mercado } = sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    entorno.egresoEn(mercado, '2026-10-15', 400_000);
    await entorno.compraEn(mercado, '2026-10-16', 100_000);
    entorno.pagoTarjeta('2026-10-20', 900_000);
    await entorno.compraEn(mercado, '2026-11-14', 300_000);
    entorno.abonoDeuda('2026-11-25', 800_000);
    await entorno.avance('2026-11-26', 700_000);

    const octubre = (await entorno.reporteCategorias('mes=2026-10')).body;
    const noviembre = (await entorno.reporteCategorias('mes=2026-11')).body;
    const totalDe = (reporte: any) => reporte.categorias.find((c: any) => c.categoriaId === mercado)?.total;
    const body = await consultar();
    const datos = recomendacion(body, 'CATEGORIA_DISPARADA')?.datos;

    expect(datos).toBeDefined();
    cerca(totalDe(octubre), 500_000);
    cerca(totalDe(noviembre), 900_000);
    cerca(datos?.gastoMesAnterior, totalDe(octubre));
    cerca(datos?.gastoMes, totalDe(noviembre));
    // El pago de tarjeta, el abono y el avance no son gasto por categoría: Mercado es la única categoría avisada.
    expect(disparadas(body)).toHaveLength(1);
  });

  it('CA-RF46-68 un avance no genera aviso de categoría', async () => {
    sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    await entorno.avance('2026-10-10', 300_000);
    await entorno.avance('2026-11-10', 900_000);

    const body = await consultar();

    expect(codigosDe(body)).toEqual(['META_CUBIERTA']);
  });

  it('CA-RF46-69 las compras no cambian el ingreso propio, los egresos ni la meta', async () => {
    sembrarMesBaseConCategorias(entorno);
    await entorno.sembrarMeta({ tipoMeta: 'PORCENTAJE', valorObjetivo: 20, periodo: '2026-11' });
    await entorno.compraEn(entorno.categoria('Hogar'), '2026-11-15', 2_000_000);

    const body = await consultar();
    const progreso = (await entorno.progreso('mes=2026-11')).body;

    expect(codigosDe(body)).toEqual(['META_EN_RIESGO']);
    expect(body.recomendaciones[0].datos).toEqual({ montoMeta: 600_000, ahorroDelMes: 300_000, faltante: 300_000 });
    cerca(progreso.egresos, 2_700_000);
    cerca(progreso.ahorroDelMes, 300_000);
  });

  it('CA-RF46-70 una compra cuya categoría no se encuentra no genera aviso de categoría', async () => {
    sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    const inexistente = new ObjectId().toString();
    await entorno.compraEn(inexistente, '2026-10-12', 100_000);
    await entorno.compraEn(inexistente, '2026-11-12', 300_000);

    const reporte = (await entorno.reporteCategorias('mes=2026-11')).body;
    // El reporte por categoría las reúne en «Sin categoría» (si no cuentan compras, esta entrada no existe).
    expect(reporte.categorias.some((c: any) => c.nombre === 'Sin categoría' && c.categoriaId === null)).toBe(true);
    const body = await consultar();

    expect(codigosDe(body)).toEqual(['META_CUBIERTA']);
  });

  it('CA-RF46-71 las compras de otro usuario no cuentan', async () => {
    sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    const personalDelOtro = entorno.categoria('Ocio', OTRO_USUARIO_ID);
    const general = entorno.categorias.docs[0]._id.toString();
    for (const categoria of [personalDelOtro, general]) {
      await entorno.compraEn(categoria, '2026-10-12', 100_000, OTRO_USUARIO_ID);
      await entorno.compraEn(categoria, '2026-11-12', 900_000, OTRO_USUARIO_ID);
    }

    const body = await consultar();

    expect(codigosDe(body)).toEqual(['META_CUBIERTA']);
    expect(body.recomendaciones[0].datos).toEqual({ montoMeta: 250_000, ahorroDelMes: 300_000, excedente: 50_000 });
  });

  const umbral: Array<[string, number, boolean]> = [
    ['exactamente 30 % dispara', 160_000, true],
    ['un peso por debajo de 30 % no dispara', 159_999, false],
  ];

  it.each(umbral)('CA-RF46-72 el umbral del 30 por ciento es exacto con gasto de las dos fuentes: %s', async (_caso, compraNoviembre, dispara) => {
    sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    const hogar = entorno.categoria('Hogar');
    await entorno.compraEn(hogar, '2026-10-10', 200_000);
    entorno.egresoEn(hogar, '2026-11-12', 100_000);
    await entorno.compraEn(hogar, '2026-11-13', compraNoviembre);
    // Un ingreso adicional del monto del egreso deja el ahorro del mes en 300.000.
    entorno.ingreso('2026-11-12', 100_000);

    const body = await consultar();

    if (dispara) {
      const aviso = recomendacion(body, 'CATEGORIA_DISPARADA');
      expect(aviso?.datos).toMatchObject({ nombre: 'Hogar', gastoMes: 260_000, gastoMesAnterior: 200_000 });
      cerca(aviso?.datos.aumento, 60_000);
      cerca(aviso?.datos.porcentajeAumento, 30);
    } else {
      expect(codigosDe(body)).toEqual(['META_CUBIERTA']);
    }
  });

  type Categoria = [nombre: string, fuente: 'compra' | 'egreso', anterior: number, actual: number];
  const empates: Array<[string, Categoria[], string]> = [
    ['mayor gasto del mes, contando compras', [['Salud', 'compra', 300_000, 400_000], ['Ocio', 'egreso', 100_000, 200_000]], 'Salud'],
    ['mayor gasto del mes (creadas al revés)', [['Ocio', 'egreso', 100_000, 200_000], ['Salud', 'compra', 300_000, 400_000]], 'Salud'],
    ['mismo gasto: nombre primero', [['Ocio', 'compra', 100_000, 200_000], ['Alimentación', 'egreso', 100_000, 200_000]], 'Alimentación'],
    ['mismo gasto: nombre primero (creadas al revés)', [['Alimentación', 'egreso', 100_000, 200_000], ['Ocio', 'compra', 100_000, 200_000]], 'Alimentación'],
  ];

  it.each(empates)('CA-RF46-73 con empate en pesos el gasto del mes incluye las compras: %s', async (_caso, categorias, ganadora) => {
    entorno.ingreso('2026-11-01', 3_000_000);
    await metaFija(250_000);
    for (const [nombre, fuente, anterior, actual] of categorias) {
      const id = entorno.categoria(nombre);
      for (const [fecha, monto] of [['2026-10-12', anterior], ['2026-11-12', actual]] as const) {
        if (fuente === 'compra') await entorno.compraEn(id, fecha, monto);
        else entorno.egresoEn(id, fecha, monto);
      }
    }

    for (let vez = 0; vez < 3; vez++) {
      const body = await consultar();
      expect(disparadas(body)).toHaveLength(1);
      expect(disparadas(body)[0].datos.nombre).toBe(ganadora);
    }
  });
});
