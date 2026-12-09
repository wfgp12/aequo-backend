import { randomUUID } from 'node:crypto';
import {
  DEBT_KEYS,
  LOAN_KEYS,
  OTHER_USER_ID,
  USER_ID,
  day,
  messageStartsWithField,
  messageMentionsField,
  useDebtsEnvironment,
} from '../../test/debts/debts-harness.js';

// Paquete 6.1.2 (RF-34): registrar préstamos recibidos. Integración: guard de sesión real y MongoDB simulado.
describe('POST /debts/loans: registrar un préstamo recibido (integración)', () => {
  const e = useDebtsEnvironment();

  const nothingSaved = () => {
    expect(e.debts.docs).toHaveLength(0);
    expect(e.transactions.docs).toHaveLength(0);
  };

  it('CA-RF34-14 el primer préstamo de una persona crea la deuda y responde con la forma acordada', async () => {
    const { status, body } = await e.register(e.baseLoan());

    expect(status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(['debt', 'debtCreated', 'loan']);
    expect(body.debtCreated).toBe(true);
    expect(Object.keys(body.debt).sort()).toEqual(DEBT_KEYS);
    expect(body.debt).toMatchObject({
      creditor: 'Juan Pérez',
      interestType: 'NO_INTEREST',
      interestValue: 0,
      settled: false,
    });
    expect(Object.keys(body.loan).sort()).toEqual(LOAN_KEYS);
    expect(body.loan).toMatchObject({ amount: 500000, date: '2026-11-10', description: 'Préstamo recibido' });
    expect(e.debts.docs).toHaveLength(1);
    expect(String(e.debts.docs[0]._id)).toBe(body.debt.id);
    expect(String(e.debts.docs[0].userId)).toBe(USER_ID);
  });

  it('CA-RF34-15 se guarda como un ingreso de dinero recibido asociado a la deuda', async () => {
    const { status, body } = await e.register(e.baseLoan());

    expect(status).toBe(201);
    expect(e.transactions.docs).toHaveLength(1);
    const transaction = e.transactions.docs[0];
    expect(String(transaction._id)).toBe(body.loan.id);
    expect(String(transaction.userId)).toBe(USER_ID);
    expect(transaction.type).toBe('INCOME');
    expect(transaction.flowType).toBe('BORROWED_MONEY');
    expect(transaction.amount).toBe(500000);
    expect(transaction.date.toISOString()).toBe('2026-11-10T00:00:00.000Z');
    expect(transaction.paymentMethod).toBe('CASH');
    expect(transaction.categoryId).toBeNull();
    expect(transaction.cardId).toBeNull();
    expect(String(transaction.debtId)).toBe(body.debt.id);
  });

  it('CA-RF34-16 aumenta el dinero disponible sin aumentar el ingreso propio del mes', async () => {
    await e.seedTransaction({ type: 'INCOME', amount: 3000000 });
    await e.seedTransaction({ amount: 3500000 });
    const before = await e.period('month=2026-11');
    const categoriesBefore = await e.categoriesReport('month=2026-11');
    expect(before.body.availableMoney).toBe(-500000);
    expect(before.body.borrowedMoney).toBe(0);

    const record = await e.register(e.baseLoan({ amount: 1000000 }));
    const after = await e.period('month=2026-11');
    const categoriesAfter = await e.categoriesReport('month=2026-11');
    const withoutEntries = await e.period('month=2026-09');

    expect(record.status).toBe(201);
    expect(after.body.availableMoney).toBe(500000);
    expect(after.body.borrowedMoney).toBe(1000000);
    expect(after.body.income).toBe(3000000);
    expect(after.body.expenses).toBe(3500000);
    expect(after.body.balance).toBe(-500000);
    expect(withoutEntries.body.availableMoney).toBe(0);
    expect(categoriesAfter.body).toEqual(categoriesBefore.body);
  });

  it('CA-RF34-16 el dinero disponible es balance más dinero recibido, también con avances, pagos y abonos', async () => {
    await e.seedTransaction({ type: 'INCOME', amount: 2000000 });
    await e.seedTransaction({ amount: 100000, flowType: 'CARD_PAYMENT' });
    await e.seedTransaction({ amount: 200000, flowType: 'DEBT_PAYMENT' });
    // Un avance en efectivo: dinero recibido sin deuda.
    await e.seedTransaction({ type: 'INCOME', amount: 300000, flowType: 'BORROWED_MONEY' });

    const { body } = await e.period('month=2026-11');

    expect(body.balance).toBe(1700000);
    expect(body.borrowedMoney).toBe(300000);
    expect(body.availableMoney).toBe(2000000);
  });

  it('CA-RF34-17 no cuenta para el ahorro: ni el ingreso propio ni la meta ni el disponible cambian', async () => {
    await e.seedTransaction({ type: 'INCOME', amount: 3000000 });
    await e.seedGoal({ period: day('2026-11-01'), goalType: 'PERCENTAGE', targetValue: 20 });
    const before = await e.progress('month=2026-11');

    const record = await e.register(e.baseLoan());
    const after = await e.progress('month=2026-11');

    expect(record.status).toBe(201);
    expect(after.status).toBe(200);
    expect(after.body).toMatchObject({ ownIncome: 3000000, monthSavings: 3000000, available: 2400000 });
    expect(after.body.goal.goalAmount).toBe(600000);
    expect(after.body).toEqual(before.body);
  });

  it.each([0.01, 1254700.55, 999999999999])('CA-RF34-18 acepta el monto %s y lo conserva exacto', async (amount) => {
    const { status, body } = await e.register(e.baseLoan({ amount }));

    expect(status).toBe(201);
    expect(body.loan.amount).toBe(amount);
    expect(e.transactions.docs[0].amount).toBe(amount);
  });

  it.each([
    ['ausente', undefined],
    ['null', null],
    ['cero', 0],
    ['negativo', -1],
    ['con 3 decimales', 10.001],
    ['sobre el máximo', 1000000000000],
    ['en texto', '500000'],
  ])('CA-RF34-18 un monto %s responde 400 y no guarda nada', async (_label, amount) => {
    const { status, body } = await e.register(e.baseLoan({ amount }));

    expect(status).toBe(400);
    expect(messageStartsWithField(body, 'amount')).toBe(true);
    nothingSaved();
  });

  it.each(['2020-01-31', '2028-02-29', '2030-12-31'])(
    'CA-RF34-19 acepta la fecha %s y la guarda a medianoche UTC',
    async (date) => {
      const { status, body } = await e.register(e.baseLoan({ date }));

      expect(status).toBe(201);
      expect(body.loan.date).toBe(date);
      expect(e.transactions.docs[0].date.toISOString()).toBe(`${date}T00:00:00.000Z`);
    },
  );

  it.each([
    ['ausente', undefined],
    ['null', null],
    ['que no existe', '2026-02-30'],
    ['en otro formato', '10-11-2026'],
    ['con hora', '2026-11-10T15:00:00Z'],
  ])('CA-RF34-19 una fecha %s responde 400 y no guarda nada', async (_label, date) => {
    const { status, body } = await e.register(e.baseLoan({ date }));

    expect(status).toBe(400);
    expect(messageStartsWithField(body, 'date')).toBe(true);
    nothingSaved();
  });

  it.each([
    ['ausente', undefined],
    ['null', null],
    ['vacío', ''],
    ['solo espacios', '   '],
    ['numérico', 123],
    ['de 51 caracteres', 'x'.repeat(51)],
  ])('CA-RF34-20 un acreedor %s responde 400 y no guarda nada', async (_label, creditor) => {
    const { status, body } = await e.register(e.baseLoan({ creditor }));

    expect(status).toBe(400);
    expect(messageStartsWithField(body, 'creditor')).toBe(true);
    nothingSaved();
  });

  it.each([
    ['de 50 caracteres', 'x'.repeat(50), 'x'.repeat(50)],
    ['de 50 caracteres entre espacios', `  ${'x'.repeat(50)}  `, 'x'.repeat(50)],
    ['con espacios en los extremos', '  Juan Pérez  ', 'Juan Pérez'],
  ])('CA-RF34-20 un acreedor %s se acepta y se recorta', async (_label, creditor, saved) => {
    const { status, body } = await e.register(e.baseLoan({ creditor }));

    expect(status).toBe(201);
    expect(body.debt.creditor).toBe(saved);
    expect(e.debts.docs[0].creditor).toBe(saved);
  });

  it.each([
    ['con espacios en los extremos', '  Para el arriendo  ', 'Para el arriendo'],
    ['de 200 caracteres', 'x'.repeat(200), 'x'.repeat(200)],
  ])('CA-RF34-21 una descripción %s se acepta y se recorta', async (_label, description, saved) => {
    const { status, body } = await e.register(e.baseLoan({ description }));

    expect(status).toBe(201);
    expect(body.loan.description).toBe(saved);
    expect(e.transactions.docs[0].description).toBe(saved);
  });

  it.each([
    ['null', null],
    ['vacía', ''],
    ['de solo espacios', '   '],
    ['numérica', 123],
    ['de 201 caracteres', 'x'.repeat(201)],
  ])('CA-RF34-21 una descripción %s responde 400 y no guarda nada', async (_label, description) => {
    const { status, body } = await e.register(e.baseLoan({ description }));

    expect(status).toBe(400);
    expect(messageStartsWithField(body, 'description')).toBe(true);
    nothingSaved();
  });

  it.each([
    ['paymentMethod', 'CASH'],
    ['type', 'INCOME'],
    ['flowType', 'BORROWED_MONEY'],
    ['categoryId', '665f1c2e9b1d4a0012ab34aa'],
    ['debtId', '665f1c2e9b1d4a0012ab34aa'],
    ['userId', '665f1c2e9b1d4a0012ab34ff'],
    ['settled', false],
  ])('CA-RF34-22 enviar %s responde 400 y no guarda nada', async (field, value) => {
    const { status, body } = await e.register(e.baseLoan({ [field]: value }));

    expect(status).toBe(400);
    expect(messageMentionsField(body, field)).toBe(true);
    nothingSaved();
  });

  it('CA-RF34-22 sin sesión o con una inválida responde 401 y no guarda nada', async () => {
    const withoutSession = await e.register(e.baseLoan(), { token: null });
    const invalid = await e.register(e.baseLoan(), { token: 'token-que-no-es-valido' });

    expect(withoutSession.status).toBe(401);
    expect(invalid.status).toBe(401);
    nothingSaved();
  });

  it('CA-RF34-26 el préstamo se ve en /transactions pero no se edita ni se elimina desde allí', async () => {
    const record = await e.register(e.baseLoan());
    expect(record.status).toBe(201);
    const id: string = record.body.loan.id;
    const before = e.snapshot();

    const listing = await e.listTransactions();
    const edit = await e.editTransaction(id, { amount: 1 });
    const deleted = await e.deleteTransaction(id);

    expect(listing.body.items).toHaveLength(1);
    expect(listing.body.items[0]).toMatchObject({ id, flowType: 'BORROWED_MONEY' });
    expect(edit.status).toBe(409);
    expect(deleted.status).toBe(409);
    expect(e.snapshot()).toEqual(before);
  });

  it('CA-RF34-31 repetir con la misma clave devuelve la misma respuesta y no duplica; otro cuerpo da 422', async () => {
    const key = randomUUID();

    const first = await e.register(e.baseLoan(), { key });
    const repeated = await e.register(e.baseLoan(), { key });
    const otherBody = await e.register(e.baseLoan({ amount: 600000 }), { key });

    expect(first.status).toBe(201);
    expect(repeated.status).toBe(201);
    expect(repeated.body).toEqual(first.body);
    expect(repeated.headers['idempotent-replayed']).toBe('true');
    expect(otherBody.status).toBe(422);
    expect(e.debts.docs).toHaveLength(1);
    expect(e.transactions.docs).toHaveLength(1);
  });

  it('CA-RF34-31 con la clave obligatoria, sin el header responde 400 y no guarda nada', async () => {
    vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');

    const { status } = await e.register(e.baseLoan());

    expect(status).toBe(400);
    nothingSaved();
  });

  it('CA-RF34-32 si falla la transacción de una persona nueva, responde 500 y no queda la deuda', async () => {
    e.transactions.failWrites = true;

    const { status } = await e.register(e.baseLoan());

    expect(status).toBe(500);
    nothingSaved();
  });

  it('CA-RF34-32 si falla con una deuda ya existente, responde 500 y la deuda y sus préstamos siguen intactos', async () => {
    const debtId = await e.seedDebt({ interestType: 'RATE', interestValue: 0.02 });
    await e.seedLoan(debtId);
    const before = e.snapshot();
    e.transactions.failWrites = true;

    const { status } = await e.register(e.baseLoan({ amount: 200000 }));

    expect(status).toBe(500);
    expect(e.snapshot()).toEqual(before);
  });

  it('CA-RF34-32 con otras deudas guardadas, deshacer la de la persona nueva no toca ninguna de las demás', async () => {
    // Se siembran antes: la deuda de B con el mismo acreedor y otra de A, cada una con su préstamo.
    const ofB = await e.seedDebt({ creditor: 'Juan Pérez' }, OTHER_USER_ID);
    await e.seedLoan(ofB, {}, OTHER_USER_ID);
    const ofA = await e.seedDebt({ creditor: 'Ana Gómez' });
    await e.seedLoan(ofA);
    const before = e.snapshot();
    e.transactions.failWrites = true;

    const { status } = await e.register(e.baseLoan());

    expect(status).toBe(500);
    expect(e.snapshot()).toEqual(before);
  });
});
