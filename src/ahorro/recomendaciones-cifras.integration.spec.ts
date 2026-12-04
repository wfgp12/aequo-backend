import { JwtService } from '@nestjs/jwt';
import {
  MENSAJE_SIN_META,
  codigosDe,
  recomendacion,
  sembrarMesBaseConCategorias,
} from '../../test/ahorro/arnes-recomendaciones.js';
import { cerca, SECRETO_JWT, USUARIO_ID, usarEntornoProgreso } from '../../test/ahorro/arnes-progreso.js';

const ERROR_401 = {
  statusCode: 401,
  error: 'Unauthorized',
  message: 'Sesión inválida o vencida',
  code: 'SESION_INVALIDA',
  action: 'Vuelve a iniciar sesión',
};

/**
 * GET /ahorro/recomendaciones: contrato, sesión, parámetros, mes y cifras del mes (RF-46, 4.2.2). Integración con el
 * guard de sesión real, el formato estándar de errores y MongoDB simulado. Las reglas, los textos y el orden son los de
 * 4.2.1 (`recomendaciones.spec.ts`): aquí solo se comprueba que el endpoint las alimenta con las cifras correctas.
 */
describe('GET /ahorro/recomendaciones: contrato, mes y cifras (RF-46, integración)', () => {
  const entorno = usarEntornoProgreso({ conErrores: true });

  const consultar = async (mes = '2026-11') => {
    const respuesta = await entorno.recomendaciones(`mes=${mes}`);
    expect(respuesta.status).toBe(200);
    return respuesta.body;
  };

  describe('contrato, sesión y parámetros', () => {
    it('CA-RF46-32 la respuesta tiene exactamente periodo y recomendaciones', async () => {
      const { mercado } = sembrarMesBaseConCategorias(entorno);
      await entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo: 250_000, periodo: '2026-11' });
      entorno.egresoEn(mercado, '2026-10-15', 400_000);

      const body = await consultar();

      expect(Object.keys(body).sort()).toEqual(['periodo', 'recomendaciones']);
      expect(body.periodo).toBe('2026-11');
      expect(Array.isArray(body.recomendaciones)).toBe(true);
      expect(body.recomendaciones.length).toBeGreaterThan(0);
      for (const recomendada of body.recomendaciones) {
        expect(Object.keys(recomendada).sort()).toEqual(['codigo', 'datos', 'mensaje']);
        expect(typeof recomendada.mensaje).toBe('string');
        for (const [campo, valor] of Object.entries(recomendada.datos)) {
          if (campo !== 'categoriaId' && campo !== 'nombre') expect(typeof valor).toBe('number');
        }
      }
      expect(JSON.stringify(body)).not.toMatch(/usuarioId|_id|__v/);
    });

    const sesiones: Array<[string, () => string | null]> = [
      ['sin el header Authorization', () => null],
      ['con un token que no emitió este backend', () => 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-falsa'],
      [
        'con un token vencido',
        () =>
          new JwtService({ secret: SECRETO_JWT, signOptions: { algorithm: 'HS256' } }).sign(
            { sub: USUARIO_ID },
            { expiresIn: -10 },
          ),
      ],
    ];

    it.each(sesiones)('CA-RF46-33 responde 401 %s y no devuelve datos', async (_caso, obtenerToken) => {
      sembrarMesBaseConCategorias(entorno);

      const respuesta = await entorno.recomendaciones('mes=2026-11', { token: obtenerToken() });

      expect(respuesta.status).toBe(401);
      expect(respuesta.body).toEqual(ERROR_401);
    });

    const invalidos: Array<[string, string, string | undefined]> = [
      ['mes con mes 13', 'mes=2026-13', undefined],
      ['mes con texto', 'mes=noviembre', undefined],
      ['mes sin cero a la izquierda', 'mes=2026-1', undefined],
      ['un rango desde/hasta (solo se acepta mes)', 'desde=2026-11-01&hasta=2026-11-30', undefined],
      ['un parámetro desconocido', 'mes=2026-11&extra=1', undefined],
      ['una zona horaria que no existe', '', 'No/Existe'],
      ['una zona horaria que no existe junto a un mes válido', 'mes=2026-11', 'No/Existe'],
    ];

    it.each(invalidos)('CA-RF46-34 parámetros inválidos: %s responde 400', async (_caso, consulta, zona) => {
      sembrarMesBaseConCategorias(entorno);

      const respuesta = await entorno.recomendaciones(consulta, { zona });

      expect(respuesta.status).toBe(400);
      expect(Array.isArray(respuesta.body.message)).toBe(true);
      expect(respuesta.body.code).toBe('VALIDACION');
      expect(respuesta.body.action).toBe('Revisa los datos marcados');
    });
  });

  describe('mes consultado', () => {
    it('CA-RF46-35 un mes explícito calcula ese mes', async () => {
      sembrarMesBaseConCategorias(entorno);
      await entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo: 250_000, periodo: '2026-11' });
      entorno.egreso('2026-12-01', 900_000);

      const body = await consultar('2026-11');

      expect(body.periodo).toBe('2026-11');
      expect(codigosDe(body)).toEqual(['META_CUBIERTA']);
      cerca(body.recomendaciones[0].datos.ahorroDelMes, 300_000);
    });

    it('CA-RF46-36 sin mes, el mes actual según la zona horaria del usuario', async () => {
      // En UTC es 1 de diciembre de 2026, 03:00; en Bogotá todavía es el 30 de noviembre, 10:00 p. m.
      entorno.hoyEs('2026-12-01T03:00:00.000Z');
      sembrarMesBaseConCategorias(entorno);
      await entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo: 300_000, periodo: '2026-11' });
      await entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo: 100_000, periodo: '2026-12' });

      const bogota = await entorno.recomendaciones('', { zona: 'America/Bogota' });
      expect(bogota.status).toBe(200);
      expect(bogota.body.periodo).toBe('2026-11');
      expect(codigosDe(bogota.body)).toEqual(['META_CUBIERTA']);
      expect(bogota.body.recomendaciones[0].datos).toEqual({ montoMeta: 300_000, ahorroDelMes: 300_000, excedente: 0 });

      const utc = await entorno.recomendaciones('');
      expect(utc.status).toBe(200);
      expect(utc.body.periodo).toBe('2026-12');
      expect(codigosDe(utc.body)).toEqual(['META_EN_RIESGO']);
      expect(utc.body.recomendaciones[0].datos).toEqual({ montoMeta: 100_000, ahorroDelMes: 0, faltante: 100_000 });

      const explicito = await entorno.recomendaciones('mes=2026-12', { zona: 'America/Bogota' });
      expect(explicito.status).toBe(200);
      expect(explicito.body.periodo).toBe('2026-12');
    });
  });

  describe('cifras del mes: ingreso propio, egresos y meta', () => {
    it('CA-RF46-37 mes con meta cubierta', async () => {
      sembrarMesBaseConCategorias(entorno);
      await entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo: 250_000, periodo: '2026-11' });

      const body = await consultar();

      expect(body.recomendaciones).toEqual([
        {
          codigo: 'META_CUBIERTA',
          mensaje: 'Tu meta de ahorro de $250.000 ya está cubierta.',
          datos: { montoMeta: 250_000, ahorroDelMes: 300_000, excedente: 50_000 },
        },
      ]);
    });

    it('CA-RF46-38 mes sin meta', async () => {
      sembrarMesBaseConCategorias(entorno);

      const body = await consultar();

      expect(body.recomendaciones).toEqual([
        { codigo: 'SIN_META', mensaje: MENSAJE_SIN_META, datos: { ahorroDelMes: 300_000 } },
      ]);
    });

    it('CA-RF46-39 la meta de porcentaje se calcula sobre el ingreso propio, sin el dinero recibido', async () => {
      sembrarMesBaseConCategorias(entorno);
      await entorno.sembrarMeta({ tipoMeta: 'PORCENTAJE', valorObjetivo: 20, periodo: '2026-11' });

      const body = await consultar();

      expect(body.recomendaciones).toEqual([
        {
          codigo: 'META_EN_RIESGO',
          mensaje: 'Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.',
          datos: { montoMeta: 600_000, ahorroDelMes: 300_000, faltante: 300_000 },
        },
      ]);
    });

    it('CA-RF46-40 la meta de otro mes no se usa', async () => {
      sembrarMesBaseConCategorias(entorno);
      await entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo: 250_000, periodo: '2026-12' });

      const noviembre = await consultar('2026-11');
      expect(codigosDe(noviembre)).toEqual(['SIN_META']);

      const diciembre = await consultar('2026-12');
      expect(codigosDe(diciembre)).toEqual(['META_EN_RIESGO']);
      expect(diciembre.recomendaciones[0].datos).toEqual({ montoMeta: 250_000, ahorroDelMes: 0, faltante: 250_000 });
    });

    it('CA-RF46-41 una meta de monto 0 no es «sin meta» y la lista vacía es un 200', async () => {
      await entorno.sembrarMeta({ tipoMeta: 'PORCENTAJE', valorObjetivo: 20, periodo: '2026-11' });

      const respuesta = await entorno.recomendaciones('mes=2026-11');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.periodo).toBe('2026-11');
      expect(respuesta.body.recomendaciones).toEqual([]);
    });

    it('CA-RF46-42 un mes futuro o sin ningún movimiento ni meta responde 200', async () => {
      const body = await consultar('2031-05');

      expect(body.periodo).toBe('2031-05');
      expect(body.recomendaciones).toEqual([
        { codigo: 'SIN_META', mensaje: MENSAJE_SIN_META, datos: { ahorroDelMes: 0 } },
      ]);
    });

    it('CA-RF46-43 las cifras son las de GET /ahorro/progreso', async () => {
      sembrarMesBaseConCategorias(entorno);
      await entorno.sembrarMeta({ tipoMeta: 'PORCENTAJE', valorObjetivo: 20, periodo: '2026-11' });

      const progreso = (await entorno.progreso('mes=2026-11')).body;
      const body = await consultar();
      const datos = recomendacion(body, 'META_EN_RIESGO')?.datos;

      expect(datos).toBeDefined();
      cerca(datos?.ahorroDelMes, progreso.ahorroDelMes);
      cerca(datos?.montoMeta, progreso.meta.montoMeta);
    });

    it('CA-RF46-44 los pagos de tarjeta y los abonos cuentan como egresos; el dinero recibido no es ingreso propio', async () => {
      entorno.ingreso('2026-11-01', 1_000_000);
      entorno.pagoTarjeta('2026-11-10', 800_000);
      entorno.abonoDeuda('2026-11-12', 300_000);
      entorno.dineroRecibido('2026-11-08', 500_000);

      const body = await consultar();

      expect(body.recomendaciones).toEqual([
        { codigo: 'SIN_META', mensaje: MENSAJE_SIN_META, datos: { ahorroDelMes: -100_000 } },
        {
          codigo: 'GASTOS_SUPERAN_INGRESO',
          mensaje: 'Este mes tus egresos superan tu ingreso propio en $100.000.',
          datos: { ingresoPropio: 1_000_000, egresos: 1_100_000, exceso: 100_000 },
        },
      ]);
    });

    it('CA-RF46-45 datos conserva la precisión completa y el mensaje la redondea (RNF-11)', async () => {
      entorno.ingreso('2026-11-01', 1_254_700);
      entorno.pagoTarjeta('2026-11-10', 119_802.13);
      await entorno.sembrarMeta({ tipoMeta: 'MONTO_FIJO', valorObjetivo: 1_200_000, periodo: '2026-11' });

      const body = await consultar();

      expect(codigosDe(body)).toEqual(['META_EN_RIESGO']);
      const { mensaje, datos } = body.recomendaciones[0];
      cerca(datos.ahorroDelMes, 1_134_897.87, 2);
      cerca(datos.faltante, 65_102.13, 2);
      expect(mensaje).toBe('Tu meta de ahorro está en riesgo: te faltan $65.102 para cubrirla.');
    });
  });
});
