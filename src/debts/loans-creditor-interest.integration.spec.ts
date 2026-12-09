import {
  MESSAGES,
  OTHER_USER_ID,
  USER_ID,
  error409,
  duplicateKeyError,
  messageStartsWithField,
  useDebtsEnvironment,
} from '../../test/debts/debts-harness.js';
import { cross } from '../../test/debts/cross-requests.js';

// Paquete 6.1.2 (RF-35 y RF-36): sumar montos a una deuda existente y el interés del préstamo.
describe('POST /debts/loans: sumar a una deuda e interés (integración)', () => {
  const e = useDebtsEnvironment();

  const debtOf = (id: string) => e.debts.docs.find((debt) => String(debt._id) === id);

  /** Una deuda activa de A con «Juan Pérez» y un préstamo; devuelve su id. */
  const debtWithLoan = async (data: Record<string, unknown> = {}) => {
    const debtId = await e.seedDebt(data);
    await e.seedLoan(debtId);
    return debtId;
  };

  describe('RF-35: agregar montos a un préstamo existente', () => {
    it('CA-RF35-01 otro préstamo de la misma persona se suma a su deuda', async () => {
      const first = await e.register(e.baseLoan());

      const second = await e.register(e.baseLoan({ amount: 200000 }));

      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body.debtCreated).toBe(false);
      expect(second.body.debt.id).toBe(first.body.debt.id);
      expect(e.debts.docs).toHaveLength(1);
      expect(e.transactions.docs.map((t) => [t.amount, String(t.debtId)])).toEqual([
        [500000, first.body.debt.id],
        [200000, first.body.debt.id],
      ]);
    });

    it('CA-RF35-02 compara sin mayúsculas ni espacios de los extremos, y distingue las tildes', async () => {
      const debtId = await debtWithLoan();

      const uppercase = await e.register(e.baseLoan({ creditor: '  JUAN PÉREZ  ' }));
      const withoutAccent = await e.register(e.baseLoan({ creditor: 'Juan Perez' }));

      expect(uppercase.status).toBe(201);
      expect(uppercase.body.debtCreated).toBe(false);
      expect(uppercase.body.debt).toMatchObject({ id: debtId, creditor: 'Juan Pérez' });
      expect(withoutAccent.status).toBe(201);
      expect(withoutAccent.body.debtCreated).toBe(true);
      expect(withoutAccent.body.debt.id).not.toBe(debtId);
      expect(e.debts.docs.map((debt) => debt.creditor)).toEqual(['Juan Pérez', 'Juan Perez']);
    });

    it('CA-RF35-03 la deuda de otro usuario no cuenta: cada uno tiene la suya', async () => {
      const other = await e.seedDebt({}, OTHER_USER_ID);
      await e.seedLoan(other, {}, OTHER_USER_ID);
      const before = JSON.stringify([debtOf(other), e.transactions.docs[0]]);

      const { status, body } = await e.register(e.baseLoan());

      expect(status).toBe(201);
      expect(body.debtCreated).toBe(true);
      expect(body.debt.id).not.toBe(other);
      expect(String(debtOf(body.debt.id)?.userId)).toBe(USER_ID);
      expect(e.transactions.docs.filter((t) => String(t.debtId) === other)).toHaveLength(1);
      expect(JSON.stringify([debtOf(other), e.transactions.docs[0]])).toBe(before);
    });

    it('CA-RF35-04 una deuda saldada no recibe montos nuevos: se crea otra y los siguientes van a la nueva', async () => {
      const settled = await debtWithLoan({ settled: true });

      const first = await e.register(e.baseLoan());
      const second = await e.register(e.baseLoan({ amount: 200000 }));

      expect(first.status).toBe(201);
      expect(first.body.debtCreated).toBe(true);
      expect(first.body.debt.settled).toBe(false);
      expect(first.body.debt.id).not.toBe(settled);
      expect(second.body.debtCreated).toBe(false);
      expect(second.body.debt.id).toBe(first.body.debt.id);
      expect(debtOf(settled)?.settled).toBe(true);
      expect(e.transactions.docs.filter((t) => String(t.debtId) === settled)).toHaveLength(1);
    });

    // Cambio aprobado el 2026-12-07 (opción A): el préstamo que choca con la clave duplicada se suma a la deuda creada.
    const NO_INTEREST = { interestType: 'NO_INTEREST', interestValue: 0 };
    const RATE_002 = { interestType: 'RATE', interestValue: 0.02 };
    it.each([
      ['el mismo acreedor', {}, {}, NO_INTEREST],
      ['el acreedor en minúsculas y con espacios', {}, { creditor: '  juan pérez  ' }, NO_INTEREST],
      ['el interés sin indicar en una deuda de tasa', RATE_002, {}, RATE_002],
    ])(
      'CA-RF35-05 si otra petición creó la deuda a la vez (clave duplicada), con %s el préstamo se suma a ella y ambos responden 201',
      async (_label, ofCreator, ofClashing, interest) => {
        // El primero ya buscó la deuda activa (no hay) y va a crearla cuando el segundo la crea entera.
        const [clashing, creator] = await cross(
          e,
          { collection: e.debts, operation: 'create' },
          () => e.register(e.baseLoan(ofClashing)),
          () => e.register(e.baseLoan({ amount: 200000, ...ofCreator })),
        );

        expect([creator.status, clashing.status]).toEqual([201, 201]);
        expect(creator.body.debtCreated).toBe(true);
        expect(clashing.body.debtCreated).toBe(false);
        expect(clashing.body.debt).toMatchObject({ id: creator.body.debt.id, creditor: 'Juan Pérez', ...interest });
        expect(e.debts.docs).toHaveLength(1);
        expect(e.debts.docs[0]).toMatchObject({ creditor: 'Juan Pérez', settled: false, ...interest });
        expect(e.transactions.docs.map((t) => [t.amount, String(t.debtId)]).sort()).toEqual(
          [
            [200000, creator.body.debt.id],
            [500000, creator.body.debt.id],
          ].sort(),
        );
        // La respuesta del préstamo no trae cifras: el total se comprueba en el listado.
        const { body } = await e.list();
        expect(body.items).toHaveLength(1);
        expect(body.items[0]).toMatchObject({ id: creator.body.debt.id, borrowed: 700000 });
        expect(body.items[0].loans).toHaveLength(2);
      },
    );

    it('CA-RF35-05 al sumarse a la deuda creada a la vez con otro interés, responde el 409 de interés y no guarda su préstamo', async () => {
      const [clashing, creator] = await cross(
        e,
        { collection: e.debts, operation: 'create' },
        () => e.register(e.baseLoan({ interestType: 'RATE', interestValue: 0.03 })),
        () => e.register(e.baseLoan({ amount: 200000, interestType: 'RATE', interestValue: 0.02 })),
      );

      expect(creator.status).toBe(201);
      expect(creator.body.debtCreated).toBe(true);
      expect(clashing.status).toBe(409);
      expect(clashing.body).toEqual(error409(MESSAGES.interestMismatch));
      expect(e.debts.docs).toHaveLength(1);
      expect(e.debts.docs[0]).toMatchObject({ interestType: 'RATE', interestValue: 0.02 });
      expect(e.transactions.docs.map((t) => t.amount)).toEqual([200000]);
    });

    it('CA-RF35-05 si el choque se repite siempre y la deuda nunca aparece, termina con 409 y no guarda nada', async () => {
      vi.spyOn(e.debts, 'create').mockRejectedValue(duplicateKeyError());

      const { status, body } = await e.register(e.baseLoan());

      expect(status).toBe(409);
      expect(body).toEqual(error409(MESSAGES.concurrentRegistration));
      expect(e.debts.docs).toHaveLength(0);
      expect(e.transactions.docs).toHaveLength(0);
    });

    it('CA-RF35-05 otro error al crear la deuda (código distinto de 11000) responde 500 y no deja préstamo', async () => {
      vi.spyOn(e.debts, 'create').mockRejectedValue(
        Object.assign(new Error('Document failed validation'), { code: 121 }),
      );

      const { status } = await e.register(e.baseLoan());

      expect(status).toBe(500);
      expect(e.debts.docs).toHaveLength(0);
      expect(e.transactions.docs).toHaveLength(0);
    });
  });

  describe('RF-36: interés del préstamo', () => {
    it.each([
      ['NO_INTEREST', 0],
      ['RATE', 0.02],
      ['RATE', 0.0001],
      ['RATE', 1],
      ['FIXED_AMOUNT', 150000.5],
      ['FIXED_AMOUNT', 999999999999],
    ])('CA-RF36-10 registra con %s y %s, conservando el valor exacto', async (interestType, interestValue) => {
      const { status, body } = await e.register(e.baseLoan({ interestType, interestValue }));

      expect(status).toBe(201);
      expect(body.debt).toMatchObject({ interestType, interestValue });
      expect(e.debts.docs[0]).toMatchObject({ interestType, interestValue });
      expect(body.loan.amount).toBe(500000);
    });

    it('CA-RF36-11 sin indicar interés la deuda queda sin intereses y en 0', async () => {
      const { status, body } = await e.register(e.baseLoan());

      expect(status).toBe(201);
      expect(body.debt).toMatchObject({ interestType: 'NO_INTEREST', interestValue: 0 });
      expect(e.debts.docs[0]).toMatchObject({ interestType: 'NO_INTEREST', interestValue: 0 });
    });

    const INVALID: Array<[string, Record<string, unknown>]> = [
      ['un tipo desconocido', { interestType: 'LOAN' }],
      ['el tipo null', { interestType: null }],
      ['el valor null', { interestType: 'RATE', interestValue: null }],
      ['el valor null sin tipo', { interestValue: null }],
      ['el valor en texto', { interestType: 'RATE', interestValue: '0.02' }],
      ['RATE sin valor', { interestType: 'RATE' }],
      ['RATE en 0', { interestType: 'RATE', interestValue: 0 }],
      ['RATE negativa', { interestType: 'RATE', interestValue: -0.02 }],
      ['RATE mayor que 1', { interestType: 'RATE', interestValue: 2 }],
      ['FIXED_AMOUNT sin valor', { interestType: 'FIXED_AMOUNT' }],
      ['FIXED_AMOUNT en 0', { interestType: 'FIXED_AMOUNT', interestValue: 0 }],
      ['FIXED_AMOUNT negativo', { interestType: 'FIXED_AMOUNT', interestValue: -1 }],
      ['FIXED_AMOUNT con 3 decimales', { interestType: 'FIXED_AMOUNT', interestValue: 10.001 }],
      ['FIXED_AMOUNT sobre el máximo', { interestType: 'FIXED_AMOUNT', interestValue: 1000000000000 }],
      ['NO_INTEREST con valor', { interestType: 'NO_INTEREST', interestValue: 150000 }],
      ['un valor sin tipo', { interestValue: 0.02 }],
    ];
    const interestMessage = (body: { message?: unknown }) =>
      messageStartsWithField(body, 'interestType') || messageStartsWithField(body, 'interestValue');

    it.each(INVALID)('CA-RF36-12 %s, en una persona nueva, responde 400 y no guarda nada', async (_label, interest) => {
      const { status, body } = await e.register(e.baseLoan(interest));

      expect(status).toBe(400);
      expect(interestMessage(body)).toBe(true);
      expect(e.debts.docs).toHaveLength(0);
      expect(e.transactions.docs).toHaveLength(0);
    });

    it.each(INVALID)('CA-RF36-12 %s, con una deuda activa, responde 400 y no guarda nada', async (_label, interest) => {
      await debtWithLoan({ interestType: 'RATE', interestValue: 0.02 });
      const before = e.snapshot();

      const { status, body } = await e.register(e.baseLoan(interest));

      expect(status).toBe(400);
      expect(interestMessage(body)).toBe(true);
      expect(e.snapshot()).toEqual(before);
    });

    it.each([
      ['sin indicar interés', { interestType: 'RATE', interestValue: 0.02 }, {}],
      ['con la misma tasa', { interestType: 'RATE', interestValue: 0.02 }, { interestType: 'RATE', interestValue: 0.02 }],
      ['sin indicarlo en una de monto fijo', { interestType: 'FIXED_AMOUNT', interestValue: 150000 }, {}],
      [
        'con el mismo monto fijo',
        { interestType: 'FIXED_AMOUNT', interestValue: 150000 },
        { interestType: 'FIXED_AMOUNT', interestValue: 150000 },
      ],
      ['con valor 0 en una sin intereses', { interestType: 'NO_INTEREST', interestValue: 0 }, { interestValue: 0 }],
    ])('CA-RF36-13 al sumar %s se conserva el interés de la deuda', async (_label, saved, sent) => {
      const debtId = await debtWithLoan(saved);

      const { status, body } = await e.register(e.baseLoan(sent));

      expect(status).toBe(201);
      expect(body.debtCreated).toBe(false);
      expect(body.debt).toMatchObject({ id: debtId, ...saved });
      expect(debtOf(debtId)).toMatchObject(saved);
      expect(e.transactions.docs).toHaveLength(2);
    });

    const RATE = { interestType: 'RATE', interestValue: 0.02 };
    it.each([
      ['otra tasa', RATE, { interestType: 'RATE', interestValue: 0.03 }],
      ['un monto fijo en una de tasa', RATE, { interestType: 'FIXED_AMOUNT', interestValue: 150000 }],
      ['NO_INTEREST en una de tasa', RATE, { interestType: 'NO_INTEREST' }],
      ['solo valor 0 en una de tasa', RATE, { interestValue: 0 }],
      [
        'otro monto fijo',
        { interestType: 'FIXED_AMOUNT', interestValue: 150000 },
        { interestType: 'FIXED_AMOUNT', interestValue: 200000 },
      ],
      ['una tasa en una sin intereses', { interestType: 'NO_INTEREST', interestValue: 0 }, RATE],
    ])('CA-RF36-14 al sumar con %s responde 409 y no guarda nada', async (_label, saved, sent) => {
      await debtWithLoan(saved);
      const before = e.snapshot();

      const { status, body } = await e.register(e.baseLoan(sent));

      expect(status).toBe(409);
      expect(body).toEqual(error409(MESSAGES.interestMismatch));
      expect(e.snapshot()).toEqual(before);
    });
  });
});
