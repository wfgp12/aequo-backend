import mongoose from 'mongoose';
import {
  codigosDe,
  recomendacion,
  sembrarMesBaseConCategorias,
} from '../../test/ahorro/arnes-recomendaciones.js';
import { cerca, USUARIO_ID, usarEntornoProgreso } from '../../test/ahorro/arnes-progreso.js';

const ObjectId = mongoose.Types.ObjectId;

/**
 * GET /ahorro/recomendaciones: gasto por categoría y mes anterior (RF-46, 4.2.2; decisiones E1 a E5). «Mes base» =
 * 2026-11 con las categorías `Arriendo` (1.200.000) y `Mercado` (600.000); octubre de 2026 no tiene movimientos salvo
 * que la prueba lo siembre. Integración con el guard de sesión real y MongoDB simulado.
 */
describe('GET /ahorro/recomendaciones: gasto por categoría y mes anterior (RF-46, integración)', () => {
  const entorno = usarEntornoProgreso({ conErrores: true });

  const consultar = async (mes = '2026-11') => {
    const respuesta = await entorno.recomendaciones(`mes=${mes}`);
    expect(respuesta.status).toBe(200);
    return respuesta.body;
  };
  const metaFija = (valorObjetivo: number, periodo = '2026-11') =>
    entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo, periodo });

  it('CA-RF46-46 una categoría que sube 30 % o más frente al mes anterior se avisa', async () => {
    const { mercado } = sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    entorno.egresoEn(mercado, '2026-10-15', 400_000);

    const body = await consultar();

    expect(codigosDe(body)).toEqual(['CATEGORIA_DISPARADA', 'META_CUBIERTA']);
    expect(body.recomendaciones[0]).toEqual({
      codigo: 'CATEGORIA_DISPARADA',
      mensaje: 'Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.',
      datos: {
        categoriaId: mercado,
        nombre: 'Mercado',
        gastoMes: 600_000,
        gastoMesAnterior: 400_000,
        aumento: 200_000,
        porcentajeAumento: 50,
      },
    });
  });

  it('CA-RF46-47 el gasto por categoría es el de GET /reportes/categorias de cada mes', async () => {
    const { mercado } = sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    entorno.egresoEn(mercado, '2026-10-15', 400_000);
    entorno.pagoTarjeta('2026-10-20', 900_000);
    entorno.abonoDeuda('2026-11-25', 800_000);

    const octubre = (await entorno.reporteCategorias('mes=2026-10')).body;
    const noviembre = (await entorno.reporteCategorias('mes=2026-11')).body;
    const totalDe = (reporte: any) => reporte.categorias.find((c: any) => c.categoriaId === mercado)?.total;
    const body = await consultar();
    const datos = recomendacion(body, 'CATEGORIA_DISPARADA')?.datos;

    expect(datos).toBeDefined();
    cerca(datos?.gastoMesAnterior, totalDe(octubre));
    cerca(datos?.gastoMes, totalDe(noviembre));
    cerca(datos?.gastoMesAnterior, 400_000);
    cerca(datos?.gastoMes, 600_000);
    // Los pagos de tarjeta y los abonos no son gasto por categoría: la única categoría avisada es Mercado.
    expect(body.recomendaciones.filter((r: any) => r.codigo === 'CATEGORIA_DISPARADA')).toHaveLength(1);
  });

  const umbral: Array<[string, number, boolean]> = [
    ['exactamente 30 % dispara', 260_000, true],
    ['un peso por debajo de 30 % no dispara', 259_999, false],
  ];

  it.each(umbral)('CA-RF46-48 el umbral de 30 %% es exacto: %s', async (_caso, gastoNoviembre, dispara) => {
    sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    const hogar = entorno.categoria('Hogar');
    entorno.egresoEn(hogar, '2026-10-10', 200_000);
    entorno.egresoEn(hogar, '2026-11-12', gastoNoviembre);
    // Un ingreso adicional del mismo monto deja el ahorro del mes en 300.000.
    entorno.ingreso('2026-11-12', gastoNoviembre);

    const body = await consultar();

    if (dispara) {
      const disparada = recomendacion(body, 'CATEGORIA_DISPARADA');
      expect(disparada?.datos.nombre).toBe('Hogar');
      cerca(disparada?.datos.aumento, 60_000);
      cerca(disparada?.datos.porcentajeAumento, 30);
    } else {
      expect(codigosDe(body)).toEqual(['META_CUBIERTA']);
    }
  });

  it('CA-RF46-49 solo cuenta el mes calendario anterior', async () => {
    const { mercado } = sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    entorno.egresoEn(mercado, '2026-09-15', 1_000_000);

    const body = await consultar();

    expect(codigosDe(body)).toEqual(['META_CUBIERTA']);
  });

  it('CA-RF46-50 en enero el mes anterior es diciembre del año previo', async () => {
    const mercado = entorno.categoria('Mercado');
    entorno.egresoEn(mercado, '2026-11-10', 1_000_000);
    entorno.egresoEn(mercado, '2026-12-10', 400_000);
    entorno.egresoEn(mercado, '2027-01-10', 600_000);

    const body = await consultar('2027-01');

    const disparada = recomendacion(body, 'CATEGORIA_DISPARADA');
    expect(disparada).toBeDefined();
    expect(disparada?.datos).toMatchObject({ nombre: 'Mercado', gastoMes: 600_000, gastoMesAnterior: 400_000 });
    cerca(disparada?.datos.porcentajeAumento, 50);
  });

  it('CA-RF46-51 los extremos de fin de mes y febrero bisiesto', async () => {
    const mercado = entorno.categoria('Mercado');
    entorno.egresoEn(mercado, '2028-02-01', 100_000);
    entorno.egresoEn(mercado, '2028-02-29', 300_000);
    entorno.egresoEn(mercado, '2028-03-31', 600_000);

    const body = await consultar('2028-03');

    const disparada = recomendacion(body, 'CATEGORIA_DISPARADA');
    expect(disparada).toBeDefined();
    expect(disparada?.datos).toMatchObject({ nombre: 'Mercado', gastoMes: 600_000, gastoMesAnterior: 400_000 });
  });

  it('CA-RF46-52 una categoría nueva o una que dejó de gastarse no disparan', async () => {
    sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    const salud = entorno.categoria('Salud');
    entorno.egresoEn(salud, '2026-10-12', 300_000);

    const body = await consultar();

    expect(codigosDe(body)).toEqual(['META_CUBIERTA']);
  });

  it('CA-RF46-53 el gasto «Sin categoría» no genera aviso de categoría', async () => {
    sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    const inexistente = new ObjectId().toString();
    entorno.egresoEn(inexistente, '2026-10-12', 100_000);
    entorno.egresoEn(inexistente, '2026-11-12', 300_000);
    entorno.ingreso('2026-11-12', 300_000);

    const reporte = (await entorno.reporteCategorias('mes=2026-11')).body;
    expect(reporte.categorias.some((c: any) => c.nombre === 'Sin categoría' && c.categoriaId === null)).toBe(true);
    const body = await consultar();

    expect(codigosDe(body)).toEqual(['META_CUBIERTA']);
  });

  it('CA-RF46-54 si varias se disparan, solo se avisa la de mayor aumento en pesos', async () => {
    const { arriendo, mercado } = sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    entorno.egresoEn(mercado, '2026-10-15', 400_000);
    entorno.egresoEn(arriendo, '2026-10-03', 800_000);

    const body = await consultar();

    const disparadas = body.recomendaciones.filter((r: any) => r.codigo === 'CATEGORIA_DISPARADA');
    expect(disparadas).toHaveLength(1);
    expect(disparadas[0].datos).toMatchObject({ nombre: 'Arriendo', aumento: 400_000 });
  });

  // E5: en un empate de aumento en pesos gana la de mayor gasto del mes y, con el mismo gasto, la de nombre primero.
  const empates: Array<[string, Array<[string, number, number]>, string]> = [
    ['mayor gasto del mes', [['Salud', 300_000, 400_000], ['Mercado', 100_000, 200_000]], 'Salud'],
    ['mayor gasto del mes (creadas al revés)', [['Mercado', 100_000, 200_000], ['Salud', 300_000, 400_000]], 'Salud'],
    ['mismo gasto: nombre primero', [['Mercado', 100_000, 200_000], ['Alimentación', 100_000, 200_000]], 'Alimentación'],
    ['mismo gasto: nombre primero (creadas al revés)', [['Alimentación', 100_000, 200_000], ['Mercado', 100_000, 200_000]], 'Alimentación'],
  ];

  it.each(empates)('CA-RF46-55 con empate en pesos el resultado es estable: %s', async (_caso, categorias, ganadora) => {
    entorno.ingreso('2026-11-01', 3_000_000);
    await metaFija(250_000);
    for (const [nombre, anterior, actual] of categorias) {
      const id = entorno.categoria(nombre);
      entorno.egresoEn(id, '2026-10-12', anterior);
      entorno.egresoEn(id, '2026-11-12', actual);
    }

    for (let vez = 0; vez < 3; vez++) {
      const body = await consultar();
      const disparadas = body.recomendaciones.filter((r: any) => r.codigo === 'CATEGORIA_DISPARADA');
      expect(disparadas).toHaveLength(1);
      expect(disparadas[0].datos.nombre).toBe(ganadora);
    }
  });

  it('CA-RF46-56 varios avisos a la vez salen en el orden de 4.2.1', async () => {
    entorno.ingreso('2026-11-01', 1_000_000);
    const mercado = entorno.categoria('Mercado');
    const hogar = entorno.categoria('Hogar');
    entorno.egresoEn(hogar, '2026-10-05', 1_000_000);
    entorno.egresoEn(hogar, '2026-11-05', 1_000_000);
    entorno.egresoEn(mercado, '2026-10-10', 100_000);
    entorno.egresoEn(mercado, '2026-11-10', 200_000);

    const body = await consultar();

    expect(codigosDe(body)).toEqual(['SIN_META', 'GASTOS_SUPERAN_INGRESO', 'CATEGORIA_DISPARADA']);
    expect(body.recomendaciones[0].datos).toEqual({ ahorroDelMes: -200_000 });
    expect(body.recomendaciones[1].datos).toEqual({ ingresoPropio: 1_000_000, egresos: 1_200_000, exceso: 200_000 });
    expect(body.recomendaciones[2].datos).toMatchObject({ nombre: 'Mercado', aumento: 100_000 });
    cerca(body.recomendaciones[2].datos.porcentajeAumento, 100);
  });

  // CA-RF46-57 («las compras con tarjeta no cuentan», E1) quedó sin vigencia con el paquete 3.1.5: lo reemplaza CA-RF46-64.
  it('CA-RF46-64 una categoría que sube 30 % o más por compras con tarjeta se avisa (reemplaza a CA-RF46-57)', async () => {
    const { mercado } = sembrarMesBaseConCategorias(entorno);
    await metaFija(250_000);
    entorno.egresoEn(mercado, '2026-10-15', 600_000);
    await entorno.compraEn(mercado, '2026-11-12', 500_000);
    expect(entorno.compras.docs).toHaveLength(1);

    const body = await consultar();

    expect(codigosDe(body)).toEqual(['CATEGORIA_DISPARADA', 'META_CUBIERTA']);
    const [disparada, cubierta] = body.recomendaciones;
    expect(disparada.datos).toMatchObject({
      categoriaId: mercado,
      nombre: 'Mercado',
      gastoMes: 1_100_000,
      gastoMesAnterior: 600_000,
      aumento: 500_000,
    });
    cerca(disparada.datos.porcentajeAumento, 83.3333);
    expect(disparada.mensaje).toBe('Tu gasto en Mercado subió $500.000 (83 %) frente al mes anterior.');
    // La compra no afecta el balance: el ahorro del mes sigue en 300.000.
    expect(cubierta.datos).toEqual({ montoMeta: 250_000, ahorroDelMes: 300_000, excedente: 50_000 });
  });

  it('CA-RF46-62 en enero lee exactamente diciembre del año previo, no el mes actual ni otro cercano', async () => {
    const mercado = entorno.categoria('Mercado');
    // Año lejano para que «el mes actual del reloj» nunca coincida con diciembre de 2098.
    entorno.egresoEn(mercado, '2098-11-10', 1_000_000);
    entorno.egresoEn(mercado, '2098-12-10', 400_000);
    entorno.egresoEn(mercado, '2099-01-10', 600_000);
    // Gasto en el mes actual real: solo lo vería quien leyera el mes equivocado.
    entorno.egresoEn(mercado, `${new Date().toISOString().slice(0, 7)}-15`, 900_000);

    const body = await consultar('2099-01');

    const disparada = recomendacion(body, 'CATEGORIA_DISPARADA');
    expect(disparada).toBeDefined();
    expect(disparada?.datos).toMatchObject({ gastoMes: 600_000, gastoMesAnterior: 400_000 });
    cerca(disparada?.datos.porcentajeAumento, 50);
  });

  const mesesConCero: Array<[string, string, string]> = [
    ['2027-03', '2027-02', '2027-01'],
    ['2027-10', '2027-09', '2027-08'],
  ];

  it.each(mesesConCero)('CA-RF46-63 el mes anterior de %s es %s', async (mes, anterior, otro) => {
    const mercado = entorno.categoria('Mercado');
    entorno.egresoEn(mercado, `${otro}-10`, 1_000_000);
    entorno.egresoEn(mercado, `${anterior}-10`, 400_000);
    entorno.egresoEn(mercado, `${mes}-10`, 600_000);

    const body = await consultar(mes);

    const disparada = recomendacion(body, 'CATEGORIA_DISPARADA');
    expect(disparada).toBeDefined();
    expect(disparada?.datos).toMatchObject({ gastoMes: 600_000, gastoMesAnterior: 400_000 });
  });
});
