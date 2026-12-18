import request from 'supertest';
import { duplicateKeyError } from '../../test/common/in-memory-collection.js';
import {
  expectError,
  USER_ID,
  useContributionsEnvironment,
  WORKED_EXAMPLE,
} from '../../test/incomes/contributions-harness.js';

// Paquete 7.2.2 (RF-45), refuerzo por mutantes: los textos de los errores de validación (lo que el usuario lee en
// cada 400) y el reintento del guardado cuando otra petición ya creó la configuración (clave duplicada).
describe('Aportes: refuerzo (integración)', () => {
  const e = useContributionsEnvironment();

  const messagesOf = (body: { message: unknown }) => {
    expect(Array.isArray(body.message)).toBe(true);
    return body.message as string[];
  };

  describe('los textos de los 400 dicen qué falló', () => {
    it('CA-RF45-06 ningún mensaje de un 400 está vacío', async () => {
      const response = await e.putSettings({});

      expectError(response, 400, 'VALIDATION_ERROR');
      const messages = messagesOf(response.body);
      expect(messages.length).toBeGreaterThan(0);
      for (const message of messages) expect(message.trim()).not.toBe('');
    });

    it('CA-RF45-06 una base con más de 2 decimales dice que el máximo es 2 decimales y nombra el campo', async () => {
      const response = await e.putSettings({ ...WORKED_EXAMPLE, contributionBase: 10.123 });

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(messagesOf(response.body).some((message) => /contributionBase/.test(message) && /\b2\b/.test(message) && /decimal/.test(message))).toBe(true);
    });

    it.each(['healthPercentage', 'pensionPercentage', 'arlPercentage'])(
      'CA-RF45-06 %s con más de 3 decimales dice que el máximo es 3 decimales y nombra el campo',
      async (field) => {
        const response = await e.putSettings({ ...WORKED_EXAMPLE, [field]: 4.0001 });

        expectError(response, 400, 'VALIDATION_ERROR');
        expect(messagesOf(response.body).some((message) => message.includes(field) && /\b3\b/.test(message) && /decimal/.test(message))).toBe(true);
      },
    );

    it('CA-RF45-06 un número diminuto (1e-7) también dice que excede los decimales permitidos', async () => {
      const response = await e.putSettings({ ...WORKED_EXAMPLE, contributionBase: 0.0000001 });

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(messagesOf(response.body).some((message) => /contributionBase/.test(message) && /decimal/.test(message))).toBe(true);
    });

    it('CA-RF45-06 tres porcentajes que suman más de 100 dicen que la suma no puede superar 100 y nombran los tres', async () => {
      const response = await e.putSettings({ ...WORKED_EXAMPLE, healthPercentage: 60, pensionPercentage: 40, arlPercentage: 0.001 });

      expectError(response, 400, 'VALIDATION_ERROR');
      const messages = messagesOf(response.body);
      expect(
        messages.some(
          (message) =>
            /sum/i.test(message) &&
            /100/.test(message) &&
            ['healthPercentage', 'pensionPercentage', 'arlPercentage'].every((field) => message.includes(field)),
        ),
        JSON.stringify(messages),
      ).toBe(true);
    });
  });

  describe('un porcentaje que no es un número se reclama una sola vez, sin quejarse también de la suma', () => {
    const FIELDS = ['healthPercentage', 'pensionPercentage', 'arlPercentage'];
    const cases = FIELDS.flatMap((field) => [
      [field, 'faltante', undefined],
      [field, 'null', null],
      [field, 'texto', '4'],
    ]) as [string, string, unknown][];

    it.each(cases)('CA-RF45-06 %s %s: el mensaje habla de ese campo y no de la suma', async (field, _kind, value) => {
      const response = await e.putSettings({ ...WORKED_EXAMPLE, [field]: value });

      expectError(response, 400, 'VALIDATION_ERROR');
      const messages = messagesOf(response.body);
      expect(messages.some((message) => message.startsWith(field))).toBe(true);
      expect(messages.filter((message) => /sum/i.test(message))).toEqual([]);
    });

    it('CA-RF45-06 un porcentaje infinito (1e999 en el JSON) se reclama como número inválido y no como una suma de más de 100', async () => {
      const response = await request(e.app.getHttpServer())
        .put('/contributions/settings')
        .set('Authorization', `Bearer ${e.token}`)
        .set('Content-Type', 'application/json')
        .send('{"active":true,"contributionBase":2000000,"healthPercentage":1e999,"pensionPercentage":4,"arlPercentage":0.522}');

      expectError(response, 400, 'VALIDATION_ERROR');
      const messages = messagesOf(response.body);
      expect(messages.some((message) => message.startsWith('healthPercentage'))).toBe(true);
      expect(messages.filter((message) => /sum/i.test(message))).toEqual([]);
      expect(e.contributionSettings.docs).toHaveLength(0);
    });
  });

  describe('guardar cuando otra petición ya creó la configuración (clave duplicada)', () => {
    const body = { ...WORKED_EXAMPLE, contributionBase: 3000000 };

    it('CA-RF45-08 si el índice único frena el alta, reintenta una vez como actualización y responde 200 con un solo documento', async () => {
      let first = true;
      let writes = 0;
      e.contributionSettings.onOperation = async (operation) => {
        if (operation !== 'update') return;
        writes++;
        if (!first) return;
        first = false;
        // Otra petición del mismo usuario ganó la carrera y creó el documento.
        await e.contributionSettings.create({ userId: USER_ID, active: false, contributionBase: 1 });
        throw duplicateKeyError();
      };

      const response = await e.putSettings(body);

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expect(response.body).toMatchObject(body);
      expect(writes).toBe(2);
      expect(e.contributionSettings.docs).toHaveLength(1);
      expect(e.contributionSettings.docs[0]).toMatchObject(body);
      expect(String(e.contributionSettings.docs[0].userId)).toBe(USER_ID);
    });

    it('CA-RF45-08 si el reintento también choca con una clave duplicada, reintenta una sola vez y responde 500', async () => {
      let writes = 0;
      e.contributionSettings.onOperation = (operation) => {
        if (operation !== 'update') return;
        writes++;
        throw duplicateKeyError();
      };

      const response = await e.putSettings(body);

      expectError(response, 500, 'INTERNAL_ERROR');
      expect(writes).toBe(2);
      expect(e.contributionSettings.docs).toHaveLength(0);
    });

    it('CA-RF45-08 cualquier otra falla de la escritura no se reintenta: responde 500 y no guarda nada', async () => {
      let writes = 0;
      e.contributionSettings.onOperation = (operation) => {
        if (operation !== 'update') return;
        writes++;
        throw new Error('Fallo simulado de la base de datos');
      };

      const response = await e.putSettings(body);

      expectError(response, 500, 'INTERNAL_ERROR');
      expect(writes).toBe(1);
      expect(e.contributionSettings.docs).toHaveLength(0);
    });

    it('CA-RF45-08 una falla que no es de clave duplicada la primera vez no se reintenta aunque el segundo intento habría funcionado', async () => {
      let writes = 0;
      e.contributionSettings.onOperation = (operation) => {
        if (operation !== 'update') return;
        writes++;
        if (writes === 1) throw new Error('Fallo simulado de la base de datos');
      };

      const response = await e.putSettings(body);

      expectError(response, 500, 'INTERNAL_ERROR');
      expect(writes).toBe(1);
      expect(e.contributionSettings.docs).toHaveLength(0);
    });
  });
});
