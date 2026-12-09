import {
  OTHER_USER_ID,
  USER_ID,
  near,
  snapshot,
  messageMentionsField,
  withoutTimestamps,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquete 5.2.3 (RF-28, RF-33): editar y eliminar avances, la transacción de dinero recibido que los acompaña y el
// enlace entre ambos (`transactionId`).
describe('Avances en efectivo: enlace con su transacción, edición y eliminación (integración)', () => {
  const e = usePurchasesEnvironment();

  /** El documento guardado de una compra o avance, por su id. */
  const saved = (id: string) =>
    e.purchases.docs.find((doc) => String(doc._id) === id);

  it('CA-RF28-26 el avance guarda el id de su transacción y la compra no tiene ese campo', async () => {
    const visa = await e.seedCard();
    const purchase = await e.createPurchase(visa, e.basePurchase());
    const cashAdvance = await e.createCashAdvance(visa, e.baseCashAdvance());

    const ofCashAdvance = saved(cashAdvance.body.id);
    const ofPurchase = saved(purchase.body.id);

    expect(e.transactions.docs).toHaveLength(1);
    expect(String(ofCashAdvance?.transactionId)).toBe(
      String(e.transactions.docs[0]._id),
    );
    expect(e.transactions.docs[0].flowType).toBe('BORROWED_MONEY');
    expect(ofPurchase?.transactionId).toBeUndefined();
  });

  describe('editar', () => {
    it('CA-RF28-20 editar el avance actualiza su transacción de dinero recibido y no toca la de otro avance', async () => {
      const visa = await e.seedCard();
      const firstOne = await e.createCashAdvance(visa, e.baseCashAdvance());
      await e.createCashAdvance(
        visa,
        e.baseCashAdvance({ value: 300000, date: '2026-11-12' }),
      );
      const firstTransaction = String(
        saved(firstOne.body.id)?.transactionId,
      );
      const otherBefore = e.transactions.docs
        .filter((doc) => String(doc._id) !== firstTransaction)
        .map(withoutTimestamps);

      const { status, body } = await e.editPurchase(visa, firstOne.body.id, {
        value: 600000,
        date: '2026-11-20',
        description: 'Avance del 20',
      });

      expect(status).toBe(200);
      expect(body).toMatchObject({
        id: firstOne.body.id,
        type: 'CASH_ADVANCE',
        value: 600000,
        date: '2026-11-20',
        description: 'Avance del 20',
      });
      near(body.installment, 107689.3021, 4);
      expect(e.transactions.docs).toHaveLength(2);
      const theirs = e.transactions.docs.find(
        (doc) => String(doc._id) === firstTransaction,
      );
      expect(theirs).toMatchObject({
        amount: 600000,
        description: 'Avance del 20',
        flowType: 'BORROWED_MONEY',
      });
      expect(theirs?.date.toISOString()).toBe('2026-11-20T00:00:00.000Z');
      expect(String(theirs?.cardId)).toBe(visa);
      const otherAfter = e.transactions.docs
        .filter((doc) => String(doc._id) !== firstTransaction)
        .map(withoutTimestamps);
      expect(otherAfter).toEqual(otherBefore);
    });

    it('CA-RF28-21 editar solo las cuotas o el primer pago no toca la transacción', async () => {
      const visa = await e.seedCard();
      const cashAdvance = await e.createCashAdvance(visa, e.baseCashAdvance());
      const before = snapshot(e.transactions);

      const { status, body } = await e.editPurchase(visa, cashAdvance.body.id, {
        installments: 12,
        firstPayment: '2027-02',
      });

      expect(status).toBe(200);
      expect(body.installments).toBe(12);
      expect(body.firstPayment).toBe('2027-02');
      expect(body.lastPaymentMonth).toBe('2028-01');
      near(body.installment, 47741.3458, 4);
      expect(snapshot(e.transactions)).toEqual(before);
    });

    it('CA-RF28-21 la categoría no se edita en un avance: 400 y nada cambia', async () => {
      const visa = await e.seedCard();
      const cashAdvance = await e.createCashAdvance(visa, e.baseCashAdvance());
      const purchasesBefore = snapshot(e.purchases);
      const transactionsBefore = snapshot(e.transactions);

      const { status, body } = await e.editPurchase(visa, cashAdvance.body.id, {
        categoryId: e.home.id,
      });

      expect(status).toBe(400);
      expect(messageMentionsField(body, 'categoryId')).toBe(true);
      expect(snapshot(e.purchases)).toEqual(purchasesBefore);
      expect(snapshot(e.transactions)).toEqual(transactionsBefore);
    });
  });

  describe('eliminar', () => {
    it('CA-RF28-22 eliminar el avance elimina su transacción, y solo la suya', async () => {
      const visa = await e.seedCard();
      // Dos avances idénticos: solo el enlace distingue a cada transacción.
      const firstOne = await e.createCashAdvance(visa, e.baseCashAdvance());
      const secondOne = await e.createCashAdvance(visa, e.baseCashAdvance());
      const regular = await e.seedTransaction();
      const payment = await e.seedPayment(visa);
      const secondTransaction = String(
        saved(secondOne.body.id)?.transactionId,
      );

      const response = await e.deletePurchase(visa, firstOne.body.id);

      expect(response.status).toBe(204);
      expect(e.purchases.docs.map((doc) => String(doc._id))).toEqual([
        secondOne.body.id,
      ]);
      expect(e.transactions.docs.map((doc) => String(doc._id)).sort()).toEqual(
        [secondTransaction, regular, payment].sort(),
      );

      const last = await e.deletePurchase(visa, secondOne.body.id);
      const period = await e.period('month=2026-11');

      expect(last.status).toBe(204);
      expect(period.body.borrowedMoney).toBe(0);
      expect(
        e.transactions.docs.filter(
          (doc) => doc.flowType === 'BORROWED_MONEY',
        ),
      ).toHaveLength(0);
    });
  });

  describe('no queda nada a medias', () => {
    const scenarios: Array<
      [string, 'transactions' | 'purchases', 'edit' | 'delete']
    > = [
      ['editar con la transacción fallando', 'transactions', 'edit'],
      ['editar con la compra fallando', 'purchases', 'edit'],
      ['eliminar con la transacción fallando', 'transactions', 'delete'],
      ['eliminar con la compra fallando', 'purchases', 'delete'],
    ];

    it.each(scenarios)(
      'CA-RF28-23 %s: 500 y el avance y su transacción quedan como estaban',
      async (_name, fails, action) => {
        const visa = await e.seedCard();
        const cashAdvance = await e.createCashAdvance(visa, e.baseCashAdvance());
        const purchasesBefore = snapshot(e.purchases);
        const transactionsBefore = snapshot(e.transactions);
        e[fails].failWrites = true;

        const { status } =
          action === 'edit'
            ? await e.editPurchase(visa, cashAdvance.body.id, { value: 600000 })
            : await e.deletePurchase(visa, cashAdvance.body.id);

        expect(status).toBe(500);
        expect(snapshot(e.purchases)).toEqual(purchasesBefore);
        expect(snapshot(e.transactions)).toEqual(transactionsBefore);
      },
    );
  });

  it('CA-RF28-24 al eliminar la cuenta no queda ninguna compra, avance ni transacción del usuario y las de otro usuario siguen', async () => {
    const visa = await e.seedCard({ name: 'Visa' });
    const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    await e.createPurchase(visa, e.basePurchase());
    await e.createCashAdvance(visa, e.baseCashAdvance());
    const optionsOfB = { token: e.otherToken };
    const purchaseOfB = await e.createPurchase(ofB, e.basePurchase(), optionsOfB);
    const cashAdvanceOfB = await e.createCashAdvance(ofB, e.baseCashAdvance(), optionsOfB);

    const response = await e.deleteAccount();

    expect(response.status).toBe(204);
    const ofUserA = (doc: Record<string, any>) =>
      String(doc.userId) === USER_ID;
    expect(e.purchases.docs.filter(ofUserA)).toHaveLength(0);
    expect(e.transactions.docs.filter(ofUserA)).toHaveLength(0);
    expect(e.purchases.docs.map((doc) => String(doc._id)).sort()).toEqual(
      [purchaseOfB.body.id, cashAdvanceOfB.body.id].sort(),
    );
    expect(e.transactions.docs).toHaveLength(1);
    expect(String(e.transactions.docs[0].userId)).toBe(OTHER_USER_ID);
  });
});
