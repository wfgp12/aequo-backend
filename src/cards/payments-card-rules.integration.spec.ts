import {
  MESSAGES,
  OTHER_USER_ID,
  USER_ID,
  near,
  error409,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import {
  stateOf,
  savedPayments,
  seedScenarioWithRealCashAdvance,
} from '../../test/cards/payments-scenario.js';

// Paquete 5.3.2 (RF-32): el pago entre las demás transacciones y las demás reglas de la tarjeta y de la cuenta.
describe('Pagos de tarjeta: transacciones, eliminar la tarjeta y la cuenta (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF32-44 el pago aparece en GET /transacciones y solo se gestiona desde la tarjeta', async () => {
    const visa = await e.seedCard();
    const payment = await e.createPayment(visa, e.basePayment());
    expect(payment.status).toBe(201);

    const listing = await e.listTransactions();
    const editedOne = await e.editTransaction(payment.body.id, { amount: 1 });
    const deletedOne = await e.deleteTransaction(payment.body.id);

    expect(listing.status).toBe(200);
    const item = listing.body.items.find(
      (t: { id: string }) => t.id === payment.body.id,
    );
    expect(item).toBeDefined();
    expect(item.type).toBe('EXPENSE');
    expect(item.amount).toBe(300000);
    expect(item.date).toBe('2026-12-05');
    expect(item.flowType).toBe('CARD_PAYMENT');
    expect(item.paymentMethod).toBe('TRANSFER');
    expect(item.categoryId).toBeNull();
    expect(item.category).toBeNull();
    expect(editedOne.status).toBe(409);
    expect(deletedOne.status).toBe(409);
    expect(savedPayments(e)).toHaveLength(1);
    expect(savedPayments(e)[0].amount).toBe(300000);
  });

  it('CA-RF32-45 una tarjeta con pagos no se elimina hasta eliminarlos desde la tarjeta', async () => {
    const debit = await e.seedCard({ name: 'Débito' });
    const payment = await e.createPayment(debit, e.basePayment());
    expect(payment.status).toBe(201);

    const blocked = await e.deleteCard(debit);

    expect(blocked.status).toBe(409);
    expect(blocked.body).toEqual(error409(MESSAGES.withPayments));
    expect(e.cards.docs).toHaveLength(1);
    expect(savedPayments(e)).toHaveLength(1);

    expect((await e.deletePayment(debit, payment.body.id)).status).toBe(204);
    const deleted = await e.deleteCard(debit);

    expect(deleted.status).toBe(204);
    expect(e.cards.docs).toHaveLength(0);
  });

  it('CA-RF32-45 con un pago y una compra, el mensaje de las compras tiene prioridad', async () => {
    const visa = await e.seedCard();
    await e.seedPurchase(visa);
    const payment = await e.createPayment(visa, e.basePayment());
    expect(payment.status).toBe(201);

    const { status, body } = await e.deleteCard(visa);

    expect(status).toBe(409);
    expect(body).toEqual(error409(MESSAGES.withPurchases));
    expect(e.cards.docs).toHaveLength(1);
    expect(savedPayments(e)).toHaveLength(1);
  });

  it('CA-RF32-46 al eliminar la cuenta no queda ningún pago del usuario y los del otro siguen', async () => {
    const visa = await e.seedCard();
    const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    expect((await e.createPayment(visa, e.basePayment())).status).toBe(201);
    const paymentOfB = await e.createPayment(ofB, e.basePayment(), {
      token: e.otherToken,
    });
    expect(paymentOfB.status).toBe(201);

    const response = await e.deleteAccount();

    expect(response.status).toBe(204);
    expect(
      e.transactions.docs.filter(
        (doc) => String(doc.userId) === USER_ID,
      ),
    ).toHaveLength(0);
    expect(e.transactions.docs.map((doc) => String(doc._id))).toEqual([
      paymentOfB.body.id,
    ]);
    expect(String(e.transactions.docs[0].userId)).toBe(OTHER_USER_ID);
  });

  it('CA-RF32-47 eliminar compras, avances o cargos no toca los pagos', async () => {
    const { visa, purchases, charges, cashAdvanceId } =
      await seedScenarioWithRealCashAdvance(e);
    // Solo quedan A y el cargo «Netflix»: se retiran los otros dos cargos antes de empezar para fijar el estimado.
    await e.deleteCharge(visa, charges.insurance);
    await e.deleteCharge(visa, charges.gym);
    const payment = await e.createPayment(visa, e.basePayment());
    expect(payment.status).toBe(201);
    const paymentBefore = stateOf({ docs: savedPayments(e) });

    const withoutC = await e.deletePurchase(visa, purchases.C);
    const withoutCashAdvance = await e.deletePurchase(visa, cashAdvanceId);
    const withoutCharge = await e.deleteCharge(visa, charges.netflix);

    expect([withoutC.status, withoutCashAdvance.status, withoutCharge.status]).toEqual([
      204, 204, 204,
    ]);
    expect(stateOf({ docs: savedPayments(e) })).toBe(paymentBefore);
    const list = await e.listPayments(visa);
    expect(list.body.items.map((p: { id: string }) => p.id)).toEqual([
      payment.body.id,
    ]);
    const projection = await e.projection(visa, 'month=2026-12');
    expect(projection.body.paid).toBe(300000);
    near(projection.body.total, 119802.1331718775, 6);
    near(projection.body.difference, 180197.86682812, 6);
  });
});
