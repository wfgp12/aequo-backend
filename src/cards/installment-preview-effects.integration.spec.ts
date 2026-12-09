import { randomUUID } from 'node:crypto';
import {
  type PurchasesEnvironment,
  REFERENCE_INSTALLMENT,
  near,
  installmentQuery,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

/** Todo lo guardado en cada colección, con marcas de tiempo, para comprobar que nada cambió ni siquiera `updatedAt`. */
const state = (e: PurchasesEnvironment) =>
  JSON.stringify({
    cards: e.cards.docs,
    charges: e.charges.docs,
    purchases: e.purchases.docs,
    transactions: e.transactions.docs,
    categories: e.categories.docs,
    idempotencyKeys: e.idempotencyKeys.docs,
  });

// Paquete 5.2.6 (RF-27): la vista previa no es una compra ni una transacción: no guarda nada y se puede repetir.
describe('GET /tarjetas/:cardId/cuota: sin efectos secundarios (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF27-49 no guarda nada: las colecciones quedan idénticas', async () => {
    const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });
    await e.seedCharge(visa);
    await e.createPurchase(visa, e.basePurchase(), { key: randomUUID() });
    await e.createCashAdvance(visa, e.baseCashAdvance(), { key: randomUUID() });
    expect(e.purchases.docs).toHaveLength(2);
    expect(e.transactions.docs).toHaveLength(1);
    expect(e.idempotencyKeys.docs.length).toBeGreaterThan(0);
    const before = state(e);

    for (const query of [
      installmentQuery(),
      installmentQuery({ value: 80000, installments: 1 }),
      installmentQuery({ value: '100.5', installments: 60, firstPayment: '2030-01-31' }),
    ]) {
      const { status } = await e.installmentPreview(visa, query);
      expect(status, query).toBe(200);
    }

    expect(state(e)).toBe(before);
  });

  it('CA-RF27-50 no exige Idempotency-Key ni X-Time-Zone y los ignora', async () => {
    const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });
    const query = installmentQuery();
    const withoutHeaders = await e.installmentPreview(visa, query);
    const withKey = await e.installmentPreview(visa, query, {
      key: randomUUID(),
    });
    const withInvalidZone = await e.installmentPreview(visa, query, {
      zone: 'Zona/Invalida',
    });
    // Con la clave obligatoria (el servidor la exige a los POST que crean datos) este GET sigue sin pedirla.
    vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');
    const mandatory = await e.installmentPreview(visa, query);

    expect(withoutHeaders.status).toBe(200);
    near(withoutHeaders.body.installment, REFERENCE_INSTALLMENT, 6);
    for (const response of [mandatory, withKey, withInvalidZone]) {
      expect(response.status).toBe(200);
      expect(response.body).toEqual(withoutHeaders.body);
    }
    for (const response of [
      withoutHeaders,
      mandatory,
      withKey,
      withInvalidZone,
    ]) {
      expect(response.headers['idempotent-replayed']).toBeUndefined();
    }
    expect(e.idempotencyKeys.docs).toHaveLength(0);
  });

  it('CA-RF27-51 repetir la consulta da la misma respuesta y no cambia nada', async () => {
    const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });
    await e.createPurchase(visa, e.basePurchase());
    const before = state(e);

    const first = await e.installmentPreview(visa, installmentQuery());
    const second = await e.installmentPreview(visa, installmentQuery());

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(state(e)).toBe(before);
  });

  it('CA-RF27-52 responde aunque la base rechace toda escritura', async () => {
    const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });
    for (const collection of [
      e.cards,
      e.charges,
      e.purchases,
      e.transactions,
      e.categories,
    ]) {
      collection.failWrites = true;
    }
    const reject = async () => {
      throw new Error('Fallo simulado de la base de datos');
    };
    e.idempotencyKeys.create = reject as never;
    e.idempotencyKeys.updateOne = reject as never;
    e.idempotencyKeys.deleteOne = reject as never;

    const { status, body } = await e.installmentPreview(visa, installmentQuery());

    expect(status).toBe(200);
    near(body.installment, 119802.13, 2);
    expect(body.lastPaymentMonth).toBe('2027-11');
  });
});
