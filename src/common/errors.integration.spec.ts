import { randomUUID } from 'node:crypto';
import {
  BadGatewayException,
  GatewayTimeoutException,
  Logger,
  NotImplementedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import mongoose from 'mongoose';
import {
  day,
  type Doc,
  duplicateKeyError,
  errorBody,
  type Method,
  OTHER_USER_ID,
  type RequestOptions,
  USER_ID,
  useErrorsEnvironment,
} from '../../test/errors/errors-harness.js';
import { computeFingerprint } from '../idempotency/fingerprint.js';

// Paquete 8.3.8: toda respuesta de error es `{ statusCode, error, message, code, action? }` (criteria/08-errors.md).
const ObjectId = mongoose.Types.ObjectId;
const FOREIGN = new ObjectId(OTHER_USER_ID);
const MISSING = '665f1c2e9b1d4a0012ab0000';

const CHECK_DATA = 'Revisa los datos marcados';
const SIGN_IN_AGAIN = 'Vuelve a iniciar sesión';
const RETRY_LATER = 'Inténtalo de nuevo en unos minutos';
const REFRESH_LIST = 'Actualiza la lista: puede que ya se haya eliminado';

describe('Formato de las respuestas de error (integración)', () => {
  const e = useErrorsEnvironment();

  /** Una petición lista para enviarse más tarde, después de sembrar y de fotografiar la base. */
  const pending = (method: Method, path: string, body?: unknown, options?: RequestOptions) => () =>
    e.send(method, path, body, options);
  type Pending = ReturnType<typeof pending>;

  const newCard = (changes: Doc = {}) => ({ name: 'Visa', effectiveAnnualRate: 0.2921, ...changes });

  describe('forma por familia de error', () => {
    const entry = () => ({
      type: 'EXPENSE',
      amount: 0,
      date: '2026-11-10',
      categoryId: e.home.id,
      paymentMethod: 'CASH',
    });

    it.each<[string, () => Pending | Promise<Pending>, string[]]>([
      ['el cuerpo', () => pending('post', '/transactions', entry()), ['amount debe ser mayor que cero']],
      [
        'un campo no declarado',
        () => pending('post', '/cards', newCard({ sobrante: 1 })),
        ['property sobrante should not exist'],
      ],
      ['la query', () => pending('get', '/transactions?limit=0'), ['limit debe ser un entero entre 1 y 100']],
      ['un id de la ruta', () => pending('get', '/cards/abc'), ['id debe ser un id de tarjeta válido']],
      [
        'la cabecera X-Time-Zone',
        () => pending('get', '/reports/period', undefined, { headers: { 'X-Time-Zone': 'Marte/Base' } }),
        ['X-Time-Zone debe ser un nombre de zona horaria IANA válido, por ejemplo America/Bogota'],
      ],
      [
        'la cabecera Idempotency-Key',
        () => pending('post', '/cards', newCard(), { headers: { 'Idempotency-Key': 'abc' } }),
        ['Idempotency-Key debe ser un UUID (por ejemplo, el de crypto.randomUUID())'],
      ],
      [
        'un PATCH sin ningún campo',
        async () => pending('patch', `/cards/${await e.seedCard()}`, {}),
        ['Debes enviar al menos un campo para modificar'],
      ],
      [
        'from posterior a to',
        () => pending('get', '/reports/period?from=2026-11-10&to=2026-11-01'),
        ['from no puede ser posterior a to'],
      ],
      [
        'el login sin idToken',
        () => pending('post', '/auth/login', {}, { token: null }),
        ['idToken should not be empty', 'idToken must be a string'],
      ],
    ])('CA-ERR-01 responde 400 VALIDATION_ERROR ante un dato inválido: %s', async (_case, prepare, messages) => {
      const send = await prepare();
      const before = e.snapshot();

      const { status, body } = await send();

      expect(status).toBe(400);
      expect(body.message).toHaveLength(messages.length);
      expect(body.message).toEqual(expect.arrayContaining(messages));
      expect(e.snapshot()).toEqual(before);
      expect(body).toStrictEqual(errorBody(400, body.message, 'VALIDATION_ERROR', CHECK_DATA));
    });

    it.each<[string, () => RequestOptions]>([
      ['sin token', () => ({ token: null })],
      ['con un token manipulado', () => ({ token: `${e.token}x` })],
      ['con un token vencido', () => ({ token: e.expiredToken() })],
    ])('CA-ERR-02 una ruta protegida %s responde 401 INVALID_SESSION', async (_case, options) => {
      const { status, body } = await e.send('get', '/cards', undefined, options());

      expect(status).toBe(401);
      expect(body.message).toBe('Sesión inválida o vencida');
      expect(body).toStrictEqual(errorBody(401, body.message, 'INVALID_SESSION', SIGN_IN_AGAIN));
    });

    it('CA-ERR-02 el token de un usuario que ya no existe responde 401 INVALID_SESSION', async () => {
      const { status, body } = await e.send('get', '/users/me');

      expect(status).toBe(401);
      expect(body.message).toBe('Sesión inválida o vencida');
      expect(body).toStrictEqual(errorBody(401, body.message, 'INVALID_SESSION', SIGN_IN_AGAIN));
    });

    it.each<[string, () => void]>([
      [
        'Firebase rechaza el ID Token',
        () => e.verifyIdToken.mockRejectedValue(Object.assign(new Error('malo'), { code: 'auth/id-token-expired' })),
      ],
      ['el token no trae correo', () => e.verifyIdToken.mockResolvedValue({ uid: 'uid-1' })],
    ])('CA-ERR-03 si %s, el login responde 401 INVALID_GOOGLE_TOKEN', async (_case, prepare) => {
      prepare();

      const { status, body } = await e.send('post', '/auth/login', { idToken: 'x' }, { token: null });

      expect(status).toBe(401);
      expect(body.message).toBe('ID Token inválido o vencido');
      expect(body).toStrictEqual(
        errorBody(401, body.message, 'INVALID_GOOGLE_TOKEN', 'Intenta iniciar sesión de nuevo'),
      );
    });
  });

  describe('CA-ERR-04: catálogo de no encontrados y reglas de negocio', () => {
    interface Row {
      code: string;
      status: number;
      action?: string;
      /** Siembra lo necesario y devuelve las situaciones de la fila: cada petición con el `message` de hoy. */
      prepare(): Promise<Array<[Pending, string]>>;
    }

    /** Un recurso de otro usuario y uno inexistente: deben responder exactamente lo mismo. */
    const foreignAndMissing = (
      method: Method,
      path: (id: string) => string,
      foreignId: string,
      message: string,
      body?: unknown,
    ): Array<[Pending, string]> => [
      [pending(method, path(foreignId), body), message],
      [pending(method, path(MISSING), body), message],
    ];

    const purchase = (categoryId: string) => ({
      description: 'Televisor',
      categoryId,
      value: 1254700,
      installments: 12,
      firstPayment: '2026-12',
      date: '2026-11-10',
    });
    const loan = (changes: Doc = {}) => ({
      creditor: 'Juan Pérez',
      amount: 200000,
      date: '2026-11-20',
      ...changes,
    });
    const goal = { goalType: 'PERCENTAGE', targetValue: 20 };
    const ownedByOtherModule = (action: string) =>
      `Esta transacción la genera otro módulo (tarjetas o deudas) y no se puede ${action} desde aquí`;

    const notFound: Row[] = [
      {
        code: 'CATEGORY_NOT_FOUND',
        status: 404,
        action: REFRESH_LIST,
        prepare: async () => {
          const foreign = await e.seedCategory('Ajena', { userId: FOREIGN });
          const card = await e.seedCard();
          const message = 'Categoría no encontrada';
          return [
            ...foreignAndMissing('patch', (id) => `/categories/${id}`, foreign, message, { name: 'Nueva' }),
            ...foreignAndMissing('delete', (id) => `/categories/${id}`, foreign, message),
            [pending('post', `/cards/${card}/purchases`, purchase(foreign)), message],
            [pending('post', `/cards/${card}/purchases`, purchase(MISSING)), message],
          ];
        },
      },
      {
        code: 'TRANSACTION_NOT_FOUND',
        status: 404,
        action: REFRESH_LIST,
        prepare: async () => {
          const foreign = await e.seedTransaction({ userId: FOREIGN });
          const message = 'Transacción no encontrada';
          return [
            ...foreignAndMissing('patch', (id) => `/transactions/${id}`, foreign, message, { amount: 5000 }),
            ...foreignAndMissing('delete', (id) => `/transactions/${id}`, foreign, message),
          ];
        },
      },
      {
        code: 'GOAL_NOT_FOUND',
        status: 404,
        action: REFRESH_LIST,
        prepare: async () => {
          const foreign = await e.seed(e.goals, { ...goal, period: day('2026-11-01'), userId: FOREIGN });
          return foreignAndMissing('get', (id) => `/savings/goals/${id}`, foreign, 'Meta de ahorro no encontrada');
        },
      },
      {
        code: 'CARD_NOT_FOUND',
        status: 404,
        action: REFRESH_LIST,
        prepare: async () => {
          const foreign = await e.seedCard({ userId: FOREIGN });
          const message = 'Tarjeta no encontrada';
          return [
            ...foreignAndMissing('get', (id) => `/cards/${id}`, foreign, message),
            ...foreignAndMissing('get', (id) => `/cards/${id}/purchases`, foreign, message),
          ];
        },
      },
      {
        code: 'CHARGE_NOT_FOUND',
        status: 404,
        action: REFRESH_LIST,
        prepare: async () => {
          const own = await e.seedCard();
          const foreign = await e.seedCard({ userId: FOREIGN });
          const charge = await e.seed(e.charges, {
            cardId: foreign,
            description: 'Netflix',
            value: 38900,
            userId: FOREIGN,
          });
          return foreignAndMissing('get', (id) => `/cards/${own}/charges/${id}`, charge, 'Cargo fijo no encontrado');
        },
      },
      {
        code: 'PURCHASE_NOT_FOUND',
        status: 404,
        action: REFRESH_LIST,
        prepare: async () => {
          const own = await e.seedCard();
          const foreign = await e.seedCard({ userId: FOREIGN });
          const others = await e.seedPurchase(foreign, { userId: FOREIGN });
          return foreignAndMissing('get', (id) => `/cards/${own}/purchases/${id}`, others, 'Compra no encontrada');
        },
      },
      {
        code: 'CARD_PAYMENT_NOT_FOUND',
        status: 404,
        action: REFRESH_LIST,
        prepare: async () => {
          const own = await e.seedCard();
          const foreign = await e.seedCard({ userId: FOREIGN });
          const payment = await e.seedTransaction({
            userId: FOREIGN,
            categoryId: null,
            flowType: 'CARD_PAYMENT',
            cardId: foreign,
          });
          return foreignAndMissing('delete', (id) => `/cards/${own}/payments/${id}`, payment, 'Pago no encontrado');
        },
      },
      {
        code: 'DEBT_NOT_FOUND',
        status: 404,
        action: REFRESH_LIST,
        prepare: async () => {
          const foreign = await e.seedDebt({ userId: FOREIGN });
          const others = await e.seedLoan(foreign, { userId: FOREIGN });
          return foreignAndMissing('delete', (id) => `/debts/${id}/loans/${others}`, foreign, 'Deuda no encontrada');
        },
      },
      {
        code: 'LOAN_NOT_FOUND',
        status: 404,
        action: REFRESH_LIST,
        prepare: async () => {
          const own = await e.seedDebt();
          await e.seedLoan(own);
          const foreign = await e.seedDebt({ userId: FOREIGN });
          const others = await e.seedLoan(foreign, { userId: FOREIGN });
          return foreignAndMissing('delete', (id) => `/debts/${own}/loans/${id}`, others, 'Préstamo no encontrado');
        },
      },
      {
        code: 'DEBT_PAYMENT_NOT_FOUND',
        status: 404,
        action: REFRESH_LIST,
        prepare: async () => {
          const own = await e.seedDebt();
          await e.seedLoan(own);
          const foreign = await e.seedDebt({ userId: FOREIGN });
          await e.seedLoan(foreign, { userId: FOREIGN });
          const others = await e.seedTransaction({
            userId: FOREIGN,
            categoryId: null,
            flowType: 'DEBT_PAYMENT',
            debtId: foreign,
          });
          return foreignAndMissing('delete', (id) => `/debts/${own}/payments/${id}`, others, 'Abono no encontrado');
        },
      },
    ];

    const rules: Row[] = [
      {
        code: 'CATEGORY_IS_DEFAULT',
        status: 403,
        action: 'Crea una categoría propia si necesitas otra',
        prepare: async () => [
          [
            pending('patch', `/categories/${e.home.id}`, { name: 'Casa' }),
            'Las categorías generales no se pueden modificar',
          ],
          [pending('delete', `/categories/${e.home.id}`), 'Las categorías generales no se pueden eliminar'],
        ],
      },
      {
        code: 'CATEGORY_ALREADY_EXISTS',
        status: 409,
        action: 'Usa otro nombre o la categoría que ya existe',
        prepare: async () => {
          const own = await e.seedCategory('Mascotas');
          const message = 'Ya existe una categoría con ese nombre';
          return [
            [pending('post', '/categories', { name: 'Hogar', type: 'EXPENSE' }), message],
            [pending('patch', `/categories/${own}`, { name: 'Hogar' }), message],
          ];
        },
      },
      {
        code: 'GOAL_ALREADY_EXISTS',
        status: 409,
        action: 'Edita la meta de ese mes',
        prepare: async () => {
          await e.seed(e.goals, { ...goal, period: day('2026-11-01') });
          return [
            [
              pending('post', '/savings/goals', { ...goal, period: '2026-11' }),
              'Ya existe una meta de ahorro para ese mes',
            ],
          ];
        },
      },
      {
        code: 'GOAL_HAS_SAVINGS',
        status: 409,
        action: 'Deja el ahorro del mes en 0 antes de eliminarla',
        prepare: async () => {
          const id = await e.seed(e.goals, { ...goal, period: day('2026-11-01'), actualSavings: 1000 });
          return [
            [pending('delete', `/savings/goals/${id}`), 'No se puede eliminar una meta que ya tiene ahorro registrado'],
          ];
        },
      },
      {
        code: 'CARD_ALREADY_EXISTS',
        status: 409,
        action: 'Usa otro nombre',
        prepare: async () => {
          await e.seedCard();
          return [[pending('post', '/cards', newCard()), 'Ya existe una tarjeta con ese nombre']];
        },
      },
      {
        code: 'CARD_HAS_PURCHASES',
        status: 409,
        prepare: async () => {
          const card = await e.seedCard();
          await e.seedPurchase(card);
          return [
            [pending('delete', `/cards/${card}`), 'No se puede eliminar una tarjeta que ya tiene compras registradas'],
          ];
        },
      },
      {
        code: 'CARD_HAS_PAYMENTS',
        status: 409,
        action: 'Elimina primero sus pagos',
        prepare: async () => {
          const card = await e.seedCard();
          await e.seedTransaction({
            categoryId: null,
            flowType: 'CARD_PAYMENT',
            cardId: card,
          });
          return [
            [pending('delete', `/cards/${card}`), 'No se puede eliminar una tarjeta que ya tiene pagos registrados'],
          ];
        },
      },
      {
        code: 'TRANSACTION_OWNED_BY_OTHER_MODULE',
        status: 409,
        action: 'Gestiónalo desde la tarjeta o la deuda',
        prepare: async () => {
          const id = await e.seedLoan(await e.seedDebt());
          return [
            [pending('patch', `/transactions/${id}`, { amount: 5000 }), ownedByOtherModule('modificar')],
            [pending('delete', `/transactions/${id}`), ownedByOtherModule('eliminar')],
          ];
        },
      },
      {
        code: 'DEBT_INTEREST_MISMATCH',
        status: 409,
        action: 'Deja el interés en blanco para conservar el que ya tiene la deuda',
        prepare: async () => {
          await e.seedLoan(await e.seedDebt({ interestType: 'RATE', interestValue: 0.02 }));
          return [
            [
              pending('post', '/debts/loans', loan({ interestType: 'RATE', interestValue: 0.03 })),
              'Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo',
            ],
          ];
        },
      },
      {
        code: 'DEBT_CONCURRENT_REGISTRATION',
        status: 409,
        action: 'Vuelve a intentarlo',
        prepare: async () => {
          vi.spyOn(e.debts, 'create').mockRejectedValue(duplicateKeyError());
          return [
            [
              pending('post', '/debts/loans', loan()),
              'Ya se está registrando un préstamo de esa persona: vuelve a intentarlo',
            ],
          ];
        },
      },
      {
        code: 'DEBT_HAS_PAYMENTS',
        status: 409,
        action: 'Elimina primero sus abonos',
        prepare: async () => {
          const debt = await e.seedDebt();
          const id = await e.seedLoan(debt);
          const other = await e.seedLoan(debt, { amount: 200000 });
          await e.seedTransaction({ categoryId: null, flowType: 'DEBT_PAYMENT', debtId: debt });
          const message = 'No puedes eliminar un préstamo de una deuda con abonos';
          return [
            [pending('delete', `/debts/${debt}/loans/${id}`), message],
            [pending('delete', `/debts/${debt}/loans/${other}`), message],
          ];
        },
      },
      {
        code: 'DEBT_PAYMENT_EXCEEDS_BALANCE',
        status: 409,
        action: 'Abona como máximo el saldo pendiente',
        prepare: async () => {
          const debt = await e.seedDebt();
          await e.seedLoan(debt);
          return [
            [
              pending('post', `/debts/${debt}/payments`, { amount: 600000, date: '2026-11-15' }),
              'El abono supera el saldo de la deuda',
            ],
          ];
        },
      },
      {
        code: 'DEBT_SETTLED',
        status: 409,
        action: 'Esta deuda ya está saldada: no necesita más abonos',
        prepare: async () => {
          const debt = await e.seedDebt({ settled: true });
          await e.seedLoan(debt);
          await e.seedTransaction({
            amount: 500000,
            categoryId: null,
            flowType: 'DEBT_PAYMENT',
            debtId: debt,
          });
          return [
            [
              pending('post', `/debts/${debt}/payments`, { amount: 100, date: '2026-11-15' }),
              'La deuda ya está saldada',
            ],
          ];
        },
      },
      {
        code: 'DEBT_ALREADY_ACTIVE',
        status: 409,
        action: 'Ya tienes otra deuda activa con esa persona: salda o elimina primero esa deuda',
        prepare: async () => {
          const settled = await e.seedDebt({ settled: true });
          await e.seedLoan(settled);
          const payment = await e.seedTransaction({
            amount: 500000,
            categoryId: null,
            flowType: 'DEBT_PAYMENT',
            debtId: settled,
          });
          await e.seedLoan(await e.seedDebt({ creditor: 'juan pérez' }));
          return [
            [
              pending('delete', `/debts/${settled}/payments/${payment}`),
              'Ya tienes otra deuda activa con esa persona: no se puede reabrir esta',
            ],
          ];
        },
      },
      {
        code: 'DEBT_PAYMENT_BEFORE_LOAN',
        status: 409,
        action: 'Elige la fecha del préstamo más antiguo o una posterior',
        prepare: async () => {
          const debt = await e.seedDebt();
          await e.seedLoan(debt, { date: day('2026-11-10') });
          return [
            [
              pending('post', `/debts/${debt}/payments`, { amount: 100000, date: '2026-11-09' }),
              'La fecha del abono es anterior a la del préstamo más antiguo de la deuda',
            ],
          ];
        },
      },
      {
        code: 'IDEMPOTENCY_IN_PROGRESS',
        status: 409,
        action: 'Espera un momento antes de reintentar',
        prepare: async () => {
          const key = randomUUID();
          // La clave de una primera petición idéntica que todavía no termina.
          await e.idempotencyKeys.create({
            userId: new ObjectId(USER_ID),
            key,
            fingerprint: computeFingerprint('POST', '/cards', newCard()),
            status: 'IN_PROGRESS',
          });
          return [
            [
              pending('post', '/cards', newCard(), { headers: { 'Idempotency-Key': key } }),
              'La petición ya se está procesando: espera su resultado antes de reintentar',
            ],
          ];
        },
      },
      {
        code: 'IDEMPOTENCY_KEY_REUSED',
        status: 422,
        prepare: async () => {
          const options = { headers: { 'Idempotency-Key': randomUUID() } };
          await e.send('post', '/cards', newCard(), options).expect(201);
          return [
            [
              pending('post', '/cards', newCard({ name: 'Otra' }), options),
              'La clave Idempotency-Key ya se usó con otra petición: genera una clave nueva para una acción nueva',
            ],
          ];
        },
      },
    ];

    it.each([...notFound, ...rules])('CA-ERR-04 $code ($status)', async ({ code, status, action, prepare }) => {
      const situations = await prepare();
      const before = e.snapshot();

      const responses = [];
      for (const [send, message] of situations) responses.push({ response: await send(), message });

      for (const { response, message } of responses) {
        expect(response.status).toBe(status);
        expect(response.body.message).toBe(message);
      }
      expect(e.snapshot()).toEqual(before);
      for (const { response, message } of responses) {
        expect(response.body).toStrictEqual(errorBody(status, message, code, action));
      }
    });
  });

  describe('errores del framework', () => {
    it.each<[string, Method, string, RequestOptions]>([
      ['una ruta que no existe, sin sesión', 'get', '/nada', { token: null }],
      ['una ruta que no existe, con sesión', 'get', '/nada', {}],
      ['un método no registrado en una ruta que existe', 'delete', '/cards', {}],
    ])('CA-ERR-05 %s responde 404 ROUTE_NOT_FOUND', async (_case, method, path, options) => {
      const { status, body } = await e.send(method, path, undefined, options);

      expect(status).toBe(404);
      expect(body.message).toBe(`Cannot ${method.toUpperCase()} ${path}`);
      expect(body).toStrictEqual(errorBody(404, body.message, 'ROUTE_NOT_FOUND'));
    });

    /** El texto que da el analizador de JSON de esta versión de Node para el mismo cuerpo. */
    const parserError = (text: string): string => {
      try {
        JSON.parse(text);
        return '';
      } catch (error) {
        return (error as Error).message;
      }
    };

    it.each<[string, number, string, string, string]>([
      ['JSON mal formado', 400, 'application/json', '{"a":', parserError('{"a":')],
      [
        'un cuerpo de más de 100 KB',
        413,
        'application/json',
        JSON.stringify({ name: 'x'.repeat(110_000) }),
        'request entity too large',
      ],
      [
        'un juego de caracteres no admitido',
        415,
        'application/json; charset=latin9',
        '{}',
        'unsupported charset "LATIN9"',
      ],
    ])('CA-ERR-06 %s responde %i HTTP_ERROR', async (_case, expected, contentType, body, message) => {
      const before = e.snapshot();

      const response = await e.send('post', '/cards', body, { headers: { 'Content-Type': contentType } });

      expect(response.status).toBe(expected);
      expect(response.body.message).toBe(message);
      expect(e.snapshot()).toEqual(before);
      expect(response.body).toStrictEqual(errorBody(expected, message, 'HTTP_ERROR'));
    });
  });

  describe('fallos del servidor', () => {
    const SECRET = 'fallo secreto mongodb://usuario:clave@host';

    const spyOnLog = () => vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    /** Todo lo que se escribió en el log en nivel `error`, como texto. */
    const logText = (spy: ReturnType<typeof spyOnLog>) =>
      spy.mock.calls
        .flat()
        .map((value: unknown) => {
          if (value instanceof Error) return `${value.message}\n${value.stack}`;
          return typeof value === 'string' ? value : JSON.stringify(value);
        })
        .join('\n');

    const fail = () => {
      throw new TypeError(SECRET);
    };

    it.each<[string, () => unknown]>([
      [
        'la base al consultar',
        () => {
          vi.spyOn(e.cards, 'find').mockImplementation(fail);
          return e.send('get', '/cards');
        },
      ],
      [
        'la base al guardar',
        () => {
          vi.spyOn(e.cards, 'create').mockImplementation(fail);
          return e.send('post', '/cards', newCard());
        },
      ],
      [
        'Firebase en el login, con un error que no es del token',
        () => {
          e.verifyIdToken.mockRejectedValue(Object.assign(new Error(SECRET), { code: 'app/network-error' }));
          return e.send('post', '/auth/login', { idToken: 'x' }, { token: null });
        },
      ],
    ])('CA-ERR-07 si falla %s responde 500 sin detalles y lo registra', async (_case, send) => {
      const log = spyOnLog();

      const { status, body } = (await send()) as { status: number; body: Doc };

      expect(status).toBe(500);
      expect(logText(log)).toContain(SECRET);
      expect(body).toStrictEqual(errorBody(500, 'Internal server error', 'INTERNAL_ERROR', RETRY_LATER));
    });

    it.each([
      [501, 'Not Implemented', NotImplementedException],
      [502, 'Bad Gateway', BadGatewayException],
      [503, 'Service Unavailable', ServiceUnavailableException],
      [504, 'Gateway Timeout', GatewayTimeoutException],
    ])('CA-ERR-13 un %i responde con error «%s», sin detalles, y queda en el log', async (statusCode, name, Exception) => {
      const log = spyOnLog();
      vi.spyOn(e.cards, 'find').mockImplementation(() => {
        throw new Exception(SECRET);
      });

      const { status, body } = await e.send('get', '/cards');

      expect(status).toBe(statusCode);
      expect(logText(log)).toContain(SECRET);
      expect(body).toStrictEqual({
        statusCode,
        error: name,
        message: 'Internal server error',
        code: 'INTERNAL_ERROR',
        action: RETRY_LATER,
      });
    });

    it('CA-ERR-08 sin categoría de respaldo responde el 500 genérico, registra el motivo y no borra nada', async () => {
      const own = await e.seedCategory('Mascotas');
      e.categories.records = e.categories.records.filter((category) => !category.isFallback);
      const log = spyOnLog();

      const { status, body } = await e.send('delete', `/categories/${own}`);

      expect(status).toBe(500);
      expect(e.categories.docs.map((category) => String(category._id))).toContain(own);
      expect(body.message).toBe('Internal server error');
      expect(logText(log)).toContain('No existe la categoría general de respaldo de EXPENSE');
      expect(body).toStrictEqual(errorBody(500, body.message, 'INTERNAL_ERROR', RETRY_LATER));
    });
  });

  describe('lo que no cambia', () => {
    const returnedCard = {
      id: expect.any(String),
      name: 'Visa',
      effectiveAnnualRate: 0.2921,
      interestFreeSingleInstallment: false,
      // Contrato de doce claves (D6): los tres datos opcionales y las tres cifras calculadas; una tarjeta nueva no tiene compras ni cupo.
      creditLimit: null,
      cutoffDay: null,
      paymentDay: null,
      totalDebt: 0,
      availableCredit: null,
      nextPayment: null,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    };

    it('CA-ERR-09 las respuestas 200, 201 y 204 y la repetición idempotente son las de hoy', async () => {
      const options = { headers: { 'Idempotency-Key': randomUUID() } };

      const first = await e.send('post', '/cards', newCard(), options);
      const repeated = await e.send('post', '/cards', newCard(), options);
      const list = await e.send('get', '/cards');
      const deleted = await e.send('delete', `/cards/${first.body.id}`);

      expect(first.status).toBe(201);
      expect(first.body).toStrictEqual(returnedCard);
      expect(repeated.status).toBe(201);
      expect(repeated.body).toStrictEqual(first.body);
      expect(repeated.headers['idempotent-replayed']).toBe('true');
      expect(list.status).toBe(200);
      expect(list.body).toStrictEqual({ items: [first.body] });
      expect(deleted.status).toBe(204);
      expect(deleted.text).toBe('');
    });

    it('CA-ERR-09 una petición que falló sigue liberando su clave de idempotencia', async () => {
      const options = { headers: { 'Idempotency-Key': randomUUID() } };

      const bad = await e.send('post', '/cards', newCard({ effectiveAnnualRate: 2 }), options);
      const fixed = await e.send('post', '/cards', newCard(), options);

      expect(bad.status).toBe(400);
      expect(fixed.status).toBe(201);
      expect(fixed.body).toStrictEqual(returnedCard);
      expect(fixed.headers['idempotent-replayed']).toBeUndefined();
    });
  });
});
