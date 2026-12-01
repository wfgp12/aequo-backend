import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { cerca, usarEntornoCompras } from '../../test/tarjetas/arnes-compras.js';
import {
  CLAVES_DEL_POST,
  pagosGuardados,
  sembrarEscenarioBase,
} from '../../test/tarjetas/escenario-pagos.js';
import { construirConfigSwagger } from '../common/swagger.js';

const SECRETO = 'fallo secreto mongodb://usuario:clave@host';

// Corrección del 5.3.2 (RF-32): un pago ya guardado nunca responde error porque falle la comparación.
describe('POST /tarjetas/:tarjetaId/pagos: falla la comparación con el pago ya guardado (integración)', () => {
  const e = usarEntornoCompras();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  type Coleccion = 'tarjetas' | 'compras' | 'cargos' | 'transacciones';

  /** Desde ahora, toda lectura de esa colección falla (las escrituras no: el pago se puede guardar). */
  const fallanLasLecturas = (coleccion: Coleccion) => {
    e[coleccion].alOperar = (operacion) => {
      if (operacion === 'leer') throw new Error(SECRETO);
    };
  };
  const yaNoFalla = (coleccion: Coleccion) => {
    e[coleccion].alOperar = undefined;
  };

  const espiarLog = () => vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

  const textoDelLog = (espia: ReturnType<typeof espiarLog>) =>
    espia.mock.calls
      .flat()
      .map((dato: unknown) => {
        if (dato instanceof Error) return `${dato.message}\n${dato.stack}`;
        return typeof dato === 'string' ? dato : JSON.stringify(dato);
      })
      .join('\n');

  it.each<[string, Coleccion]>([
    ['las compras', 'compras'],
    ['los cargos', 'cargos'],
    ['los pagos del mes', 'transacciones'],
  ])(
    'CA-RF32-55 si falla la lectura de %s, responde 201 con `comparacion: null` y registra el error',
    async (_caso, coleccion) => {
      const { visa } = await sembrarEscenarioBase(e);
      const log = espiarLog();
      fallanLasLecturas(coleccion);

      const { status, body } = await e.crearPago(visa, e.pagoBase());

      expect(status).toBe(201);
      expect(Object.keys(body).sort()).toEqual(CLAVES_DEL_POST);
      expect(body).toMatchObject({
        tarjetaId: visa,
        valor: 300000,
        fecha: '2026-12-05',
        metodoPago: 'TRANSFERENCIA',
        descripcion: 'Pago de diciembre',
      });
      expect(body.comparacion).toBeNull();
      expect(JSON.stringify(body)).not.toContain('secreto');
      expect(pagosGuardados(e).map((pago) => String(pago._id))).toEqual([body.id]);
      expect(textoDelLog(log)).toContain(SECRETO);
    },
  );

  it('CA-RF32-56 el reintento con la misma clave no duplica y la comparación se ve en la proyección', async () => {
    const { visa } = await sembrarEscenarioBase(e);
    const clave = randomUUID();
    espiarLog();
    fallanLasLecturas('compras');
    const primera = await e.crearPago(visa, e.pagoBase(), { clave });
    expect(primera.status).toBe(201);
    expect(primera.body.comparacion).toBeNull();
    yaNoFalla('compras');

    const repetida = await e.crearPago(visa, e.pagoBase(), { clave });
    const proyeccion = await e.proyeccion(visa, 'mes=2026-12');

    expect(repetida.status).toBe(201);
    expect(repetida.body).toStrictEqual(primera.body);
    expect(repetida.headers['idempotent-replayed']).toBe('true');
    expect(pagosGuardados(e)).toHaveLength(1);
    expect(proyeccion.status).toBe(200);
    expect(proyeccion.body.pagado).toBe(300000);
    cerca(proyeccion.body.diferencia, -46270.050165, 6);
  });

  it('CA-RF32-57 un fallo al leer la tarjeta, antes de guardar, sigue siendo 500, no crea nada y libera la clave', async () => {
    const { visa } = await sembrarEscenarioBase(e);
    const clave = randomUUID();
    fallanLasLecturas('tarjetas');

    const fallida = await e.crearPago(visa, e.pagoBase(), { clave });

    expect(fallida.status).toBe(500);
    expect(e.transacciones.docs).toHaveLength(0);
    yaNoFalla('tarjetas');

    const reintento = await e.crearPago(visa, e.pagoBase(), { clave });

    expect(reintento.status).toBe(201);
    expect(reintento.headers['idempotent-replayed']).toBeUndefined();
    expect(pagosGuardados(e)).toHaveLength(1);
  });

  describe('Swagger', () => {
    type Esquema = { required?: string[]; properties?: Record<string, { nullable?: boolean }> };
    let documento: OpenAPIObject;

    beforeEach(() => {
      documento = SwaggerModule.createDocument(e.app, construirConfigSwagger());
    });

    it('CA-RF32-58 `comparacion` es obligatoria y puede ser null', () => {
      const esquema = documento.components?.schemas?.PagoRegistradoRespuestaDto as Esquema & { allOf?: Esquema[] };
      // Un DTO que hereda de otro puede documentarse como un solo objeto o como `allOf`.
      const partes = [esquema, ...(esquema.allOf ?? [])];

      expect(partes.flatMap((parte) => parte.required ?? [])).toContain('comparacion');
      expect(partes.find((parte) => parte.properties?.comparacion)?.properties?.comparacion.nullable).toBe(true);
    });

    it('CA-RF32-58 la descripción dice cuándo llega null, que no se registre de nuevo y dónde consultarla', () => {
      const operacion = documento.paths['/tarjetas/{tarjetaId}/pagos']?.post;
      const lineas = (operacion?.description ?? '').split('\n');

      const explicacion = lineas.find((linea) => linea.includes('/proyeccion?mes='));

      expect(explicacion, 'falta remitir a GET /tarjetas/:tarjetaId/proyeccion?mes=').toBeDefined();
      expect(explicacion).toContain('comparacion');
      expect(explicacion).toMatch(/\bnull\b/);
      expect(explicacion).toMatch(/\bno\b[^.]*registr/i);
    });
  });
});
