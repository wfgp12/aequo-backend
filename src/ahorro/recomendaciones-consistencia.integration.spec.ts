import {
  MENSAJE_SIN_META,
  codigosDe,
  sembrarMesBaseConCategorias,
} from '../../test/ahorro/arnes-recomendaciones.js';
import {
  cerca,
  OTRO_USUARIO_ID,
  TERCER_USUARIO_ID,
  usarEntornoProgreso,
} from '../../test/ahorro/arnes-progreso.js';

/**
 * GET /ahorro/recomendaciones: datos de otros usuarios, consistencia y solo lectura (RF-46, 4.2.2).
 * Integración con el guard de sesión real y MongoDB simulado.
 */
describe('GET /ahorro/recomendaciones: aislamiento, consistencia y solo lectura (RF-46, integración)', () => {
  const entorno = usarEntornoProgreso({ conErrores: true });

  const consultar = async (opciones?: { token?: string }) => {
    const respuesta = await entorno.recomendaciones('mes=2026-11', opciones);
    expect(respuesta.status).toBe(200);
    return respuesta.body;
  };

  it('CA-RF46-58 los datos de otro usuario nunca cuentan', async () => {
    sembrarMesBaseConCategorias(entorno);
    await entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo: 250_000, periodo: '2026-11' });

    // El usuario B: gasto muy distinto, una categoría suya y la general «Otros» disparadas, y una meta enorme.
    const otros = String(entorno.categorias.docs.find((c) => c.esPredeterminada)?._id);
    const mercadoDeB = entorno.categoria('Mercado', OTRO_USUARIO_ID);
    entorno.ingreso('2026-11-01', 9_000_000, OTRO_USUARIO_ID);
    entorno.egresoEn(mercadoDeB, '2026-10-10', 1_000_000, OTRO_USUARIO_ID);
    entorno.egresoEn(mercadoDeB, '2026-11-10', 4_000_000, OTRO_USUARIO_ID);
    entorno.egresoEn(otros, '2026-10-12', 500_000, OTRO_USUARIO_ID);
    entorno.egresoEn(otros, '2026-11-12', 4_000_000, OTRO_USUARIO_ID);
    await entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo: 5_000_000, periodo: '2026-11' }, OTRO_USUARIO_ID);

    const body = await consultar();

    expect(body.recomendaciones).toEqual([
      {
        codigo: 'META_CUBIERTA',
        mensaje: 'Tu meta de ahorro de $250.000 ya está cubierta.',
        datos: { montoMeta: 250_000, ahorroDelMes: 300_000, excedente: 50_000 },
      },
    ]);

    const vacio = await consultar({ token: entorno.tokenDe(TERCER_USUARIO_ID) });
    expect(vacio.recomendaciones).toEqual([
      { codigo: 'SIN_META', mensaje: MENSAJE_SIN_META, datos: { ahorroDelMes: 0 } },
    ]);
  });

  it('CA-RF46-59 el resultado refleja de inmediato los cambios', async () => {
    const { mercado } = sembrarMesBaseConCategorias(entorno);
    const idMeta = await entorno.sembrarMeta({ tipoMeta: 'PORCENTAJE', valorObjetivo: 20, periodo: '2026-11' });

    const inicial = await consultar();
    expect(codigosDe(inicial)).toEqual(['META_EN_RIESGO']);
    cerca(inicial.recomendaciones[0].datos.faltante, 300_000);

    const ajuste = await entorno.editarMeta(idMeta, { valorObjetivo: 5 });
    expect(ajuste.status).toBe(200);
    const ajustada = await consultar();
    expect(codigosDe(ajustada)).toEqual(['META_CUBIERTA']);
    cerca(ajustada.recomendaciones[0].datos.montoMeta, 150_000);

    entorno.egresoEn(mercado, '2026-11-25', 1_000_000);
    const conGasto = await consultar();
    expect(codigosDe(conGasto)).toEqual(['GASTOS_SUPERAN_INGRESO']);
    cerca(conGasto.recomendaciones[0].datos.egresos, 3_700_000);
    cerca(conGasto.recomendaciones[0].datos.exceso, 700_000);
  });

  it('CA-RF46-60 consultar no modifica nada ni exige Idempotency-Key', async () => {
    sembrarMesBaseConCategorias(entorno);
    const idMeta = await entorno.sembrarMeta({
      tipoMeta: 'PORCENTAJE',
      valorObjetivo: 20,
      periodo: '2026-11',
      ahorroReal: 150_000,
    });
    vi.stubEnv('IDEMPOTENCIA_OBLIGATORIA', 'true');
    const instantanea = () =>
      JSON.stringify([
        entorno.metas.docs,
        entorno.transacciones.docs,
        entorno.categorias.docs,
        entorno.compras.docs,
      ]);
    const antes = instantanea();

    for (let i = 0; i < 3; i++) {
      const respuesta = await entorno.recomendaciones('mes=2026-11');
      expect(respuesta.status).toBe(200);
    }

    expect(instantanea()).toBe(antes);
    expect(entorno.metaGuardada(idMeta)?.ahorroReal).toBe(150_000);
  });
});
