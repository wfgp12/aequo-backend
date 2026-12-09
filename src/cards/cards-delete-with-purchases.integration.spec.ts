import {
  MESSAGES,
  OTHER_USER_ID,
  error404,
  error409,
  snapshot,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquete 5.2.3 (RF-33): una tarjeta con compras o avances no se elimina (extiende D4 de 5.1.2).
describe('DELETE /tarjetas/:id: tarjetas con compras (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF33-37 no se elimina una tarjeta con compras: 409 y no se borra nada', async () => {
    const visa = await e.seedCard({ name: 'Visa' });
    const charge = await e.seedCharge(visa);
    const purchase = await e.seedPurchase(visa);

    const { status, body } = await e.deleteCard(visa);

    expect(status).toBe(409);
    expect(body).toEqual(error409(MESSAGES.withPurchases));
    expect(e.cards.docs.map((doc) => String(doc._id))).toEqual([visa]);
    expect(e.charges.docs.map((doc) => String(doc._id))).toEqual([charge]);
    expect(e.purchases.docs.map((doc) => String(doc._id))).toEqual([purchase]);
  });

  it('CA-RF33-38 una tarjeta con solo un avance también da el 409 de compras, no el de pagos', async () => {
    const visa = await e.seedCard({ name: 'Visa' });
    const withPaymentAndPurchase = await e.seedCard({ name: 'Mastercard' });
    const cashAdvance = await e.createCashAdvance(visa, e.baseCashAdvance());
    await e.seedPayment(withPaymentAndPurchase);
    await e.seedPurchase(withPaymentAndPurchase);
    const purchasesBefore = snapshot(e.purchases);
    const transactionsBefore = snapshot(e.transactions);

    const onlyCashAdvance = await e.deleteCard(visa);
    const paymentAndPurchase = await e.deleteCard(withPaymentAndPurchase);

    expect(cashAdvance.status).toBe(201);
    for (const { status, body } of [onlyCashAdvance, paymentAndPurchase]) {
      expect(status).toBe(409);
      expect(body).toEqual(error409(MESSAGES.withPurchases));
    }
    expect(e.cards.docs).toHaveLength(2);
    expect(snapshot(e.purchases)).toEqual(purchasesBefore);
    expect(snapshot(e.transactions)).toEqual(transactionsBefore);
  });

  it('CA-RF33-39 las compras de otra tarjeta no bloquean y, sin sus compras, la tarjeta se elimina con sus cargos', async () => {
    const visa = await e.seedCard({ name: 'Visa' });
    const mastercard = await e.seedCard({ name: 'Mastercard' });
    await e.seedCharge(mastercard);
    const purchase = await e.seedPurchase(mastercard);

    const withoutPurchases = await e.deleteCard(visa);
    const blocked = await e.deletePurchase(mastercard, purchase);
    const nowItWorks = await e.deleteCard(mastercard);

    expect(withoutPurchases.status).toBe(204);
    expect(blocked.status).toBe(204);
    expect(nowItWorks.status).toBe(204);
    expect(e.cards.docs).toHaveLength(0);
    expect(e.charges.docs).toHaveLength(0);
    expect(e.purchases.docs).toHaveLength(0);
  });

  it('CA-RF33-40 eliminar la tarjeta ajena con compras da 404, nunca 409', async () => {
    const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    const purchase = await e.seedPurchase(ofB, {}, OTHER_USER_ID);

    const { status, body } = await e.deleteCard(ofB);

    expect(status).toBe(404);
    expect(body).toEqual(error404(MESSAGES.cardNotFound));
    expect(e.cards.docs).toHaveLength(1);
    expect(e.purchases.docs.map((doc) => String(doc._id))).toEqual([purchase]);
  });
});
