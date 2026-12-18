import {
  expectError,
  OTHER_USER_ID,
  SETTINGS_KEYS,
  USER_ID,
  useContributionsEnvironment,
  uuid,
  WORKED_EXAMPLE,
} from '../../test/incomes/contributions-harness.js';

// Paquete 7.2.2 (RF-45): la configuración de aportes de cada usuario, de punta a punta con la sesión real, el
// ValidationPipe estricto y las colecciones en memoria sobre el esquema real.
describe('Aportes: configuración (integración)', () => {
  const e = useContributionsEnvironment();

  const DEFAULTS = {
    active: false,
    contributionBase: 0,
    healthPercentage: 0,
    pensionPercentage: 0,
    arlPercentage: 0,
    updatedAt: null,
  };
  const isIso = (value: unknown) => typeof value === 'string' && new Date(value).toISOString() === value;

  describe('consultar', () => {
    it('CA-RF45-01 sin configuración guardada responde los valores iniciales y no crea nada', async () => {
      const response = await e.getSettings();

      expect(response.status).toBe(200);
      expect(response.body).toEqual(DEFAULTS);
      expect(Object.keys(response.body).sort()).toEqual(SETTINGS_KEYS);
      expect(e.contributionSettings.docs).toHaveLength(0);
    });

    it('CA-RF45-01 consultar la configuración varias veces tampoco crea el documento', async () => {
      await e.getSettings();
      await e.getSettings();

      expect(e.contributionSettings.docs).toHaveLength(0);
    });

    it('CA-RF45-10 cualquier parámetro de consulta en GET /contributions/settings responde 400', async () => {
      expectError(await e.getSettings('?month=2026-12'), 400, 'VALIDATION_ERROR');
      expectError(await e.getSettings('?otro=1'), 400, 'VALIDATION_ERROR');
    });
  });

  describe('guardar', () => {
    it('CA-RF45-02 guarda la configuración del ejemplo y responde solo sus seis claves', async () => {
      const response = await e.putSettings(WORKED_EXAMPLE);

      expect(response.status).toBe(200);
      expect(Object.keys(response.body).sort()).toEqual(SETTINGS_KEYS);
      expect(response.body).toMatchObject(WORKED_EXAMPLE);
      expect(isIso(response.body.updatedAt)).toBe(true);
      for (const hidden of ['id', '_id', '__v', 'createdAt', 'userId']) expect(response.body).not.toHaveProperty(hidden);
    });

    it('CA-RF45-02 consultarla devuelve los mismos valores con las mismas seis claves y hay un solo documento del usuario', async () => {
      const saved = await e.save();

      const response = await e.getSettings();

      expect(response.status).toBe(200);
      expect(response.body).toEqual(saved);
      expect(Object.keys(response.body).sort()).toEqual(SETTINGS_KEYS);
      expect(e.contributionSettings.docs).toHaveLength(1);
      expect(String(e.contributionSettings.docs[0].userId)).toBe(USER_ID);
    });

    it('CA-RF45-03 guardar de nuevo reemplaza los cinco valores, conserva un solo documento y adelanta updatedAt', async () => {
      e.todayIs('2026-12-10');
      const first = await e.save();
      e.todayIs('2026-12-11');

      const response = await e.putSettings({
        active: true,
        contributionBase: 3000000,
        healthPercentage: 12.5,
        pensionPercentage: 0,
        arlPercentage: 1.044,
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        active: true,
        contributionBase: 3000000,
        healthPercentage: 12.5,
        pensionPercentage: 0,
        arlPercentage: 1.044,
      });
      expect((await e.getSettings()).body).toEqual(response.body);
      expect(e.contributionSettings.docs).toHaveLength(1);
      expect(new Date(response.body.updatedAt).getTime()).toBeGreaterThan(new Date(first.updatedAt).getTime());
    });

    it('CA-RF45-04 desactivar conserva la base y los porcentajes', async () => {
      await e.save();

      const response = await e.putSettings({ ...WORKED_EXAMPLE, active: false });

      expect(response.status).toBe(200);
      const read = (await e.getSettings()).body;
      expect(read).toMatchObject({ ...WORKED_EXAMPLE, active: false });
      expect(e.contributionSettings.docs).toHaveLength(1);
    });

    it('CA-RF45-04 volver a activar con los mismos valores devuelve la configuración activa', async () => {
      await e.save({ ...WORKED_EXAMPLE, active: false });

      await e.save({ ...WORKED_EXAMPLE, active: true });

      expect((await e.getSettings()).body).toMatchObject(WORKED_EXAMPLE);
    });

    it('CA-RF45-10 un parámetro de consulta en PUT responde 400 y no guarda nada', async () => {
      const response = await e.putSettings(WORKED_EXAMPLE, undefined, '?month=2026-12');

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(e.contributionSettings.docs).toHaveLength(0);
    });
  });

  describe('límites que se aceptan', () => {
    const valid = (changes: Record<string, unknown>) => ({ ...WORKED_EXAMPLE, ...changes });
    const accepted: [string, Record<string, unknown>][] = [
      ['base 0', valid({ contributionBase: 0 })],
      ['base 999999999999', valid({ contributionBase: 999999999999 })],
      ['base con 2 decimales', valid({ contributionBase: 2000000.55 })],
      ['los tres porcentajes en 0', valid({ healthPercentage: 0, pensionPercentage: 0, arlPercentage: 0 })],
      ['un porcentaje en 100 y los otros en 0', valid({ healthPercentage: 100, pensionPercentage: 0, arlPercentage: 0 })],
      ['ARL con 3 decimales (0.522)', valid({ arlPercentage: 0.522 })],
      ['ARL con 3 decimales (4.999)', valid({ arlPercentage: 4.999 })],
      ['la suma exacta de 100 (60, 39.5, 0.5)', valid({ healthPercentage: 60, pensionPercentage: 39.5, arlPercentage: 0.5 })],
      [
        'la suma 33.333 + 33.333 + 33.334',
        valid({ healthPercentage: 33.333, pensionPercentage: 33.333, arlPercentage: 33.334 }),
      ],
      ['la suma 0.1 + 0.2 + 99.7', valid({ healthPercentage: 0.1, pensionPercentage: 0.2, arlPercentage: 99.7 })],
      ['la suma 99.7 + 0.2 + 0.1 (orden inverso)', valid({ healthPercentage: 99.7, pensionPercentage: 0.2, arlPercentage: 0.1 })],
      ['inactiva con valores válidos', valid({ active: false })],
      // Suman exactamente 100 en decimal pero 100.00000000000001 en coma flotante: un `h + p + a > 100` ingenuo las rechaza.
      ['la suma 42.522 + 51.182 + 6.296 (100.00000000000001 en coma flotante)', valid({ healthPercentage: 42.522, pensionPercentage: 51.182, arlPercentage: 6.296 })],
      ['la suma 4.549 + 65.409 + 30.042 (100.00000000000001 en coma flotante)', valid({ healthPercentage: 4.549, pensionPercentage: 65.409, arlPercentage: 30.042 })],
      ['la suma 61.196 + 35.901 + 2.903 (100.00000000000001 en coma flotante)', valid({ healthPercentage: 61.196, pensionPercentage: 35.901, arlPercentage: 2.903 })],
      ['la suma 51.182 + 42.522 + 6.296 (permutación)', valid({ healthPercentage: 51.182, pensionPercentage: 42.522, arlPercentage: 6.296 })],
      // Con decimales permitidos pero inexactos en binario: `Number.isInteger(v * 100)` o `v * 1000` ingenuos los rechazan.
      ['base 0.07', valid({ contributionBase: 0.07 })],
      ['base 0.29', valid({ contributionBase: 0.29 })],
      ['base 0.55', valid({ contributionBase: 0.55 })],
      ['porcentaje 1.001', valid({ arlPercentage: 1.001 })],
      ['porcentaje 1.005', valid({ arlPercentage: 1.005 })],
      ['porcentaje 1.007', valid({ healthPercentage: 1.007 })],
    ];

    it.each(accepted)('CA-RF45-05 acepta %s', async (_name, body) => {
      const response = await e.putSettings(body);

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      for (const [field, value] of Object.entries(body)) {
        if (typeof value === 'number') expect(response.body[field], field).toBeCloseTo(value, 3);
        else expect(response.body[field], field).toBe(value);
      }
    });
  });

  describe('datos inválidos', () => {
    const without = (field: string) => {
      const { [field]: _removed, ...rest } = WORKED_EXAMPLE as Record<string, unknown>;
      return rest;
    };
    const valid = (changes: Record<string, unknown>) => ({ ...WORKED_EXAMPLE, ...changes });
    const PERCENTAGES = ['healthPercentage', 'pensionPercentage', 'arlPercentage'];

    const invalid: [string, unknown][] = [
      ['un cuerpo vacío', {}],
      ...Object.keys(WORKED_EXAMPLE).map((field): [string, unknown] => [`sin ${field}`, without(field)]),
      ['base −0,01', valid({ contributionBase: -0.01 })],
      ['base 1000000000000', valid({ contributionBase: 1000000000000 })],
      ['base 999999999999.01 (sobre el tope, con decimales)', valid({ contributionBase: 999999999999.01 })],
      ['base con 3 decimales (10.123)', valid({ contributionBase: 10.123 })],
      ['base como texto', valid({ contributionBase: '2000000' })],
      ['base null', valid({ contributionBase: null })],
      ['base 0.0000001 (1e-7)', valid({ contributionBase: 0.0000001 })],
      ['base −0.0000001 (−1e-7)', valid({ contributionBase: -0.0000001 })],
      ...PERCENTAGES.flatMap((field): [string, unknown][] => [
        [`${field} −0,01`, valid({ [field]: -0.01 })],
        [`${field} 100,01`, valid({ [field]: 100.01 })],
        [`${field} con 4 decimales (4.0001)`, valid({ [field]: 4.0001 })],
        [`${field} como texto`, valid({ [field]: '4' })],
        [`${field} null`, valid({ [field]: null })],
        [`${field} 0.0000001 (1e-7)`, valid({ [field]: 0.0000001 })],
        [`${field} −0.0000001 (−1e-7)`, valid({ [field]: -0.0000001 })],
      ]),
      ['los tres porcentajes suman más de 100 (60, 40, 0.001)', valid({ healthPercentage: 60, pensionPercentage: 40, arlPercentage: 0.001 })],
      ['inactiva con base −1', valid({ active: false, contributionBase: -1 })],
      ['inactiva con un porcentaje de 100,01', valid({ active: false, healthPercentage: 100.01 })],
      ['inactiva con los tres porcentajes sumando más de 100 (60, 40, 0.001)', valid({ active: false, healthPercentage: 60, pensionPercentage: 40, arlPercentage: 0.001 })],
      ['active como texto', valid({ active: 'true' })],
      ['active como número', valid({ active: 1 })],
      ['active null', valid({ active: null })],
      ['un campo extra userId', valid({ userId: OTHER_USER_ID })],
      ['un campo extra id', valid({ id: '665f1c2e9b1d4a0012ab34cd' })],
      ['un campo extra netOwnIncome', valid({ netOwnIncome: 1 })],
    ];

    it.each(invalid)('CA-RF45-06 responde 400 VALIDATION_ERROR (nunca 500) con %s y deja la configuración guardada como estaba', async (_name, body) => {
      e.todayIs('2026-12-10');
      const before = await e.save();
      e.todayIs('2026-12-11');

      const response = await e.putSettings(body);

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(Array.isArray(response.body.message)).toBe(true);
      expect((await e.getSettings()).body).toEqual(before);
      expect(e.contributionSettings.docs).toHaveLength(1);
    });

    it.each(invalid)('CA-RF45-06 con %s un usuario que nunca guardó sigue sin documento', async (_name, body) => {
      const response = await e.putSettings(body);

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(e.contributionSettings.docs).toHaveLength(0);
    });
  });

  describe('repetir y guardar a la vez', () => {
    it('CA-RF45-07 repetir el mismo PUT, con y sin Idempotency-Key, responde 200 con los mismos valores y un solo documento sin Idempotent-Replayed', async () => {
      const responses = [];
      for (const key of [undefined, undefined, uuid()]) {
        e.todayIs(`2026-12-1${responses.length}`);
        responses.push(await e.putSettings(WORKED_EXAMPLE, key ? { key } : undefined));
      }

      for (const response of responses) {
        expect(response.status).toBe(200);
        expect(response.body).toMatchObject(WORKED_EXAMPLE);
        expect(response.headers).not.toHaveProperty('idempotent-replayed');
      }
      expect(e.contributionSettings.docs).toHaveLength(1);
    });

    it('CA-RF45-07 dos PUT con la MISMA Idempotency-Key responden 200, ninguno trae Idempotent-Replayed y el segundo trae un updatedAt posterior', async () => {
      const key = uuid();
      e.todayIs('2026-12-10');
      const first = await e.putSettings(WORKED_EXAMPLE, { key });
      e.todayIs('2026-12-11');
      const second = await e.putSettings({ ...WORKED_EXAMPLE, healthPercentage: 5 }, { key });

      expect([first.status, second.status]).toEqual([200, 200]);
      expect(first.headers).not.toHaveProperty('idempotent-replayed');
      expect(second.headers).not.toHaveProperty('idempotent-replayed');
      expect(second.body.healthPercentage).toBe(5);
      expect(new Date(second.body.updatedAt).getTime()).toBeGreaterThan(new Date(first.body.updatedAt).getTime());
      expect(e.contributionSettings.docs).toHaveLength(1);
    });

    it('CA-RF45-07 cada PUT que reemplaza, incluso con valores idénticos, devuelve un updatedAt estrictamente posterior', async () => {
      e.todayIs('2026-12-10');
      const first = await e.putSettings(WORKED_EXAMPLE);
      e.todayIs('2026-12-11');
      const second = await e.putSettings(WORKED_EXAMPLE);
      e.todayIs('2026-12-12');
      const third = await e.putSettings(WORKED_EXAMPLE, { key: uuid() });

      const times = [first, second, third].map(({ body }) => new Date(body.updatedAt).getTime());
      expect(times[1]).toBeGreaterThan(times[0]);
      expect(times[2]).toBeGreaterThan(times[1]);
    });

    it('CA-RF45-08 varios PUT simultáneos con cuerpos distintos dejan un solo documento con los valores de uno de ellos, completos', async () => {
      const bodies = [1, 2, 3, 4, 5].map((n) => ({
        active: n % 2 === 0,
        contributionBase: 1000000 * n,
        healthPercentage: n,
        pensionPercentage: n + 1,
        arlPercentage: n / 10,
      }));

      const responses = await Promise.all(bodies.map((body) => e.putSettings(body)));

      expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200, 200]);
      expect(e.contributionSettings.docs).toHaveLength(1);
      const stored = (await e.getSettings()).body;
      const winner = bodies.find((body) => body.contributionBase === stored.contributionBase);
      expect(winner, JSON.stringify(stored)).toBeDefined();
      expect(stored).toMatchObject(winner!);
    });

    it('CA-RF45-08 varios PUT simultáneos con el mismo cuerpo también dejan un solo documento', async () => {
      const responses = await Promise.all([1, 2, 3, 4].map(() => e.putSettings(WORKED_EXAMPLE)));

      expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200]);
      expect(e.contributionSettings.docs).toHaveLength(1);
      expect((await e.getSettings()).body).toMatchObject(WORKED_EXAMPLE);
    });
  });

  describe('cada usuario tiene la suya', () => {
    it('CA-RF45-09 el segundo usuario recibe los valores iniciales, guarda la suya y la del primero no cambia', async () => {
      const first = await e.save();

      const seen = await e.getSettings('', { token: e.otherToken });
      expect(seen.body).toEqual(DEFAULTS);

      await e.save({ ...WORKED_EXAMPLE, contributionBase: 5000000, healthPercentage: 5 }, { token: e.otherToken });

      expect((await e.getSettings()).body).toEqual(first);
      expect((await e.getSettings('', { token: e.otherToken })).body).toMatchObject({ contributionBase: 5000000 });
      expect(e.contributionSettings.docs.map((doc) => String(doc.userId)).sort()).toEqual([OTHER_USER_ID, USER_ID].sort());
    });
  });

  describe('sin sesión', () => {
    it.each([
      ['GET /contributions/settings', () => e.send('get', '/contributions/settings', undefined, { token: null })],
      ['GET /contributions/settings con token inválido', () => e.getSettings('', { token: 'no-es-un-token' })],
      ['PUT /contributions/settings', () => e.send('put', '/contributions/settings', WORKED_EXAMPLE, { token: null })],
      ['PUT /contributions/settings con token inválido', () => e.putSettings(WORKED_EXAMPLE, { token: 'no-es-un-token' })],
      ['GET /contributions/summary', () => e.send('get', '/contributions/summary?month=2026-12', undefined, { token: null })],
      ['GET /contributions/summary con token inválido', () => e.summary('?month=2026-12', { token: 'no-es-un-token' })],
    ])('CA-RF45-27 %s responde 401 INVALID_SESSION y no crea nada', async (_name, call) => {
      expectError(await call(), 401, 'INVALID_SESSION');

      expect(e.contributionSettings.docs).toHaveLength(0);
      expect(e.transactions.docs).toHaveLength(0);
    });
  });

  describe('eliminar la cuenta (RF-04)', () => {
    it('CA-RF45-28 se borra la configuración del usuario y la del otro queda intacta', async () => {
      await e.save();
      await e.save({ ...WORKED_EXAMPLE, contributionBase: 5000000 }, { token: e.otherToken });
      const others = e.storedSettings().filter((doc) => String(doc.userId) === OTHER_USER_ID);

      const response = await e.deleteAccount();

      expect(response.status).toBe(204);
      expect(e.storedSettings()).toEqual(others);
      expect(e.contributionSettings.docs.map((doc) => String(doc.userId))).toEqual([OTHER_USER_ID]);
    });
  });
});
