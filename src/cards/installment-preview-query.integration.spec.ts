import { JwtService } from '@nestjs/jwt';
import {
  MESSAGES,
  OTHER_USER_ID,
  TEST_JWT_SECRET,
  USER_ID,
  near,
  installmentQuery,
  error404,
  snapshot,
  messageStartsWithField,
  messageMentionsField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

const ERROR_401 = {
  statusCode: 401,
  message: 'Sesión inválida o vencida',
  error: 'Unauthorized',
};

const sessions: Array<[string, () => string | null]> = [
  ['sin el header Authorization', () => null],
  [
    'con un token que no emitió este backend',
    () => 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-falsa',
  ],
  [
    'con un token vencido',
    () =>
      new JwtService({
        secret: TEST_JWT_SECRET,
        signOptions: { algorithm: 'HS256' },
      }).sign({ sub: USER_ID }, { expiresIn: -10 }),
  ],
];

/** Lo que cada tipo de 400 debe cumplir: el formato de error de Nest y nada calculado. */
const isError400 = (response: { status: number; body: any }) => {
  expect(response.status).toBe(400);
  expect(response.body.statusCode).toBe(400);
  expect(response.body.error).toBe('Bad Request');
  expect(Array.isArray(response.body.message)).toBe(true);
  expect(response.body).not.toHaveProperty('installment');
};

// Paquete 5.2.6 (RF-27): los parámetros de la consulta, la tarjeta de la ruta y la sesión.
describe('GET /tarjetas/:cardId/cuota: parámetros, tarjeta y sesión (integración)', () => {
  const e = usePurchasesEnvironment();

  describe('Parámetros de la consulta', () => {
    const mandatoryFields = ['value', 'installments', 'firstPayment'];

    it.each(mandatoryFields)(
      'CA-RF27-53 sin %s responde 400 con un texto que empieza por el parámetro',
      async (parameter) => {
        const visa = await e.seedCard();

        const response = await e.installmentPreview(
          visa,
          installmentQuery({ [parameter]: undefined }),
        );

        isError400(response);
        expect(messageStartsWithField(response.body, parameter)).toBe(true);
      },
    );

    it('CA-RF27-53 sin ningún parámetro responde 400 con un texto por cada uno', async () => {
      const visa = await e.seedCard();

      const response = await e.installmentPreview(visa);

      isError400(response);
      for (const parameter of mandatoryFields)
        expect(messageStartsWithField(response.body, parameter)).toBe(true);
    });

    const invalidValues = [
      '0',
      '0.0',
      '-1',
      '+5',
      'abc',
      '',
      '1e3',
      '0x10',
      '1,5',
      'Infinity',
      'NaN',
      '9'.repeat(400),
    ];

    it.each(invalidValues)(
      'CA-RF27-54 rechaza valor=%s con 400 y un texto que empieza por valor',
      async (value) => {
        const visa = await e.seedCard();

        const response = await e.installmentPreview(
          visa,
          installmentQuery({ value }),
        );

        isError400(response);
        expect(messageStartsWithField(response.body, 'value')).toBe(true);
      },
    );

    it.each(['1254700', '100.5', '0.01'])(
      'CA-RF27-54 acepta valor=%s',
      async (value) => {
        const visa = await e.seedCard();

        const { status, body } = await e.installmentPreview(
          visa,
          installmentQuery({ value }),
        );

        expect(status).toBe(200);
        expect(Number.isFinite(body.installment)).toBe(true);
        expect(body.installment).toBeGreaterThan(0);
      },
    );

    const invalidInstallments = [
      '0',
      '-1',
      '12.5',
      '61',
      'abc',
      '12a',
      '',
      '1e1',
      'NaN',
    ];

    it.each(invalidInstallments)(
      'CA-RF27-55 rechaza cuotas=%s con 400 y un texto que empieza por cuotas',
      async (installments) => {
        const visa = await e.seedCard();

        const response = await e.installmentPreview(
          visa,
          installmentQuery({ installments }),
        );

        isError400(response);
        expect(messageStartsWithField(response.body, 'installments')).toBe(true);
      },
    );

    it.each(['1', '60'])('CA-RF27-55 acepta cuotas=%s', async (installments) => {
      const visa = await e.seedCard();

      const { status, body } = await e.installmentPreview(
        visa,
        installmentQuery({ installments }),
      );

      expect(status).toBe(200);
      expect(body.installment).toBeGreaterThan(0);
    });

    const invalidFirstPayments = [
      'pronto',
      '2026-13',
      '2026-02-30',
      '2026-12-01T00:00:00.000Z',
      '202612',
      '',
    ];

    it.each(invalidFirstPayments)(
      'CA-RF27-56 rechaza firstPayment=%s con 400 y un texto que empieza por firstPayment',
      async (firstPayment) => {
        const visa = await e.seedCard();

        const response = await e.installmentPreview(
          visa,
          installmentQuery({ firstPayment }),
        );

        isError400(response);
        expect(messageStartsWithField(response.body, 'firstPayment')).toBe(true);
      },
    );

    const validFirstPayments: Array<[string, string]> = [
      ['2026-12', '2027-11'],
      ['2026-12-15', '2027-11'],
      ['2026-01-31', '2026-12'],
      ['2026-02-28', '2027-01'],
      ['2020-01', '2020-12'],
    ];

    it.each(validFirstPayments)(
      'CA-RF27-57 acepta firstPayment=%s con 12 cuotas y da el último pago %s',
      async (firstPayment, lastPaymentMonth) => {
        const visa = await e.seedCard();

        const { status, body } = await e.installmentPreview(
          visa,
          installmentQuery({ firstPayment, installments: 12 }),
        );

        expect(status).toBe(200);
        expect(body.lastPaymentMonth).toBe(lastPaymentMonth);
      },
    );

    it.each(mandatoryFields)(
      'CA-RF27-58 el parámetro %s repetido responde 400 con un texto que empieza por su nombre',
      async (parameter) => {
        const visa = await e.seedCard();
        const repeatedOne: Record<string, string> = {
          value: 'value=2000',
          installments: 'installments=6',
          firstPayment: 'firstPayment=2027-01',
        };

        const response = await e.installmentPreview(
          visa,
          `${installmentQuery({ value: 1000 })}&${repeatedOne[parameter]}`,
        );

        isError400(response);
        expect(messageStartsWithField(response.body, parameter)).toBe(true);
      },
    );

    const undeclared: Array<[string, string]> = [
      ['date', '2026-11-10'],
      ['type', 'PURCHASE'],
      ['effectiveAnnualRate', '0.5'],
      ['appliedEffectiveAnnualRate', '0.5'],
      ['interestFreeSingleInstallment', 'true'],
      ['userId', OTHER_USER_ID],
      ['description', 'Televisor'],
      ['categoryId', '665f1c2e9b1d4a0012ab34ee'],
      ['foo', '1'],
    ];

    it.each(undeclared)(
      'CA-RF27-59 el parámetro no declarado %s responde 400: el cliente no elige la tasa',
      async (parameter, value) => {
        const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });

        const response = await e.installmentPreview(
          visa,
          `${installmentQuery()}&${parameter}=${encodeURIComponent(value)}`,
        );

        isError400(response);
        expect(messageMentionsField(response.body, parameter)).toBe(true);
      },
    );

    it('CA-RF27-60 con varios parámetros inválidos responde un texto por cada uno', async () => {
      const visa = await e.seedCard();

      const response = await e.installmentPreview(
        visa,
        'value=0&installments=61&firstPayment=pronto',
      );

      isError400(response);
      for (const parameter of mandatoryFields)
        expect(messageStartsWithField(response.body, parameter)).toBe(true);
    });
  });

  describe('La tarjeta y la sesión', () => {
    it('CA-RF27-61 tarjeta de otro usuario o inexistente: 404; cardId mal formado: 400', async () => {
      const ofB = await e.seedCard(
        { name: 'Visa', effectiveAnnualRate: 0.5, interestFreeSingleInstallment: true },
        OTHER_USER_ID,
      );
      const nonexistent = '665f1c2e9b1d4a0012ab34ee';

      const foreign = await e.installmentPreview(ofB, installmentQuery());
      const doesNotExist = await e.installmentPreview(nonexistent, installmentQuery());
      const malformed = await e.installmentPreview(
        'no-es-un-id',
        installmentQuery(),
      );

      // El mismo mensaje y sin ningún dato de la tarjeta ajena (cuota, tasa ni bandera).
      for (const response of [foreign, doesNotExist]) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual(error404(MESSAGES.cardNotFound));
      }
      isError400(malformed);
      expect(messageStartsWithField(malformed.body, 'cardId')).toBe(true);
    });

    it('CA-RF27-62 primero se valida la consulta y después la tarjeta', async () => {
      const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);

      const invalid = await e.installmentPreview(
        ofB,
        installmentQuery({ value: 0 }),
      );
      const valid = await e.installmentPreview(ofB, installmentQuery());

      isError400(invalid);
      expect(messageStartsWithField(invalid.body, 'value')).toBe(true);
      expect(valid.status).toBe(404);
      expect(valid.body).toEqual(error404(MESSAGES.cardNotFound));
    });

    it('CA-RF27-63 la tarjeta de otro usuario no afecta la cuota del usuario', async () => {
      const ofA = await e.seedCard(
        { name: 'Visa', effectiveAnnualRate: 0.2921 },
        USER_ID,
      );
      const ofB = await e.seedCard(
        { name: 'Visa', effectiveAnnualRate: 0.5 },
        OTHER_USER_ID,
      );
      // Cuota con tasa 0,5: V · i / (1 − (1 + i)^(−n)), con i = 1,5^(1/12) − 1.
      const i = 1.5 ** (1 / 12) - 1;
      const installmentWithHalf = (1254700 * i) / (1 - (1 + i) ** -12);

      const ofAResponse = await e.installmentPreview(ofA, installmentQuery());
      const ofBResponse = await e.installmentPreview(ofB, installmentQuery(), {
        token: e.otherToken,
      });

      expect(ofAResponse.status).toBe(200);
      near(ofAResponse.body.installment, 119802.13, 2);
      expect(ofAResponse.body.appliedEffectiveAnnualRate).toBe(0.2921);
      expect(ofBResponse.status).toBe(200);
      near(ofBResponse.body.installment, installmentWithHalf, 4);
      expect(ofBResponse.body.appliedEffectiveAnnualRate).toBe(0.5);
    });

    it.each(sessions)(
      'CA-RF27-64 la ruta responde 401 %s y no cambia nada',
      async (_case, getToken) => {
        const visa = await e.seedCard();
        const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
        const before = snapshot(e.cards);
        const token = getToken();

        const queries: Array<[string, string]> = [
          [visa, installmentQuery()],
          [ofB, installmentQuery()],
          [visa, installmentQuery({ value: 0 })],
        ];
        for (const [cardId, query] of queries) {
          const response = await e.installmentPreview(cardId, query, {
            token,
          });
          expect(response.status).toBe(401);
          expect(response.body).toEqual(ERROR_401);
        }
        expect(snapshot(e.cards)).toEqual(before);
        expect(e.purchases.docs).toHaveLength(0);
      },
    );
  });
});
