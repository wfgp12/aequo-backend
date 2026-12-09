import {
  REFERENCE_INSTALLMENT,
  near,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquete 5.2.3 (RF-27, RF-25): la cuota y el mes del último pago que devuelve cada compra, y el cambio de tasa.
describe('Compras con tarjeta: cuota, mes del último pago y cambio de tasa (integración)', () => {
  const e = usePurchasesEnvironment();

  describe('RF-27: cuota y mes del último pago en la respuesta', () => {
    it('CA-RF27-34 la compra devuelve su cuota con precisión completa, sin redondear', async () => {
      const visa = await e.seedCard({
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: false,
      });
      const created = await e.createPurchase(visa, e.basePurchase());

      const { status, body } = await e.getPurchase(visa, created.body.id);

      expect(status).toBe(200);
      near(body.installment, REFERENCE_INSTALLMENT, 6);
      expect(body.installment).not.toBe(119802.13);
      expect(body.installment).not.toBe(119802);
    });

    it('CA-RF27-35 una cuota sin interés solo con la bandera de la tarjeta copiada', async () => {
      const debit = await e.seedCard({
        name: 'Débito',
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: true,
      });
      const visa = await e.seedCard({
        name: 'Visa',
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: false,
      });
      const purchase = (installments: number) => e.basePurchase({ value: 80000, installments });

      const noInterest = await e.createPurchase(debit, purchase(1));
      const withInterest = await e.createPurchase(visa, purchase(1));
      const twoInstallments = await e.createPurchase(debit, purchase(2));

      near(noInterest.body.installment, 80000, 6);
      near(withInterest.body.installment, 81726.8319, 4);
      // La bandera solo exime la cuota única: a 2 cuotas se aplica el interés (80.000 a 2 cuotas con 29,21 % E.A.).
      near(twoInstallments.body.installment, 41299.7335, 4);
      expect(twoInstallments.body.installment).toBeGreaterThan(40000);
    });

    it('CA-RF27-36 con tasa cero la cuota es el valor entre las cuotas', async () => {
      const visa = await e.seedCard({ effectiveAnnualRate: 0 });

      const { status, body } = await e.createPurchase(
        visa,
        e.basePurchase({ value: 120000, installments: 12 }),
      );

      expect(status).toBe(201);
      expect(body.installment).toBe(10000);
      expect(body.appliedEffectiveAnnualRate).toBe(0);
    });

    it('CA-RF27-37 el mes del último pago cruza años y es el mismo mes con una cuota', async () => {
      const visa = await e.seedCard();
      const cases: Array<[string, number, string]> = [
        ['2026-12', 12, '2027-11'],
        ['2026-11', 24, '2028-10'],
        ['2026-01-31', 1, '2026-01'],
      ];

      for (const [firstPayment, installments, lastPaymentMonth] of cases) {
        const { status, body } = await e.createPurchase(
          visa,
          e.basePurchase({ firstPayment, installments }),
        );

        expect(status).toBe(201);
        expect(body.lastPaymentMonth).toBe(lastPaymentMonth);
      }
    });

    it('CA-RF27-38 cada compra del listado trae su cuota calculada con su propia tasa', async () => {
      const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });
      const first = await e.createPurchase(visa, e.basePurchase());
      await e.editCard(visa, { effectiveAnnualRate: 0.31 });
      const second = await e.createPurchase(visa, e.basePurchase());

      const { status, body } = await e.listPurchases(visa);

      expect(status).toBe(200);
      const purchaseOf = (id: string) =>
        body.items.find((c: { id: string }) => c.id === id);
      near(purchaseOf(first.body.id).installment, 119802.13, 2);
      expect(purchaseOf(first.body.id).appliedEffectiveAnnualRate).toBe(0.2921);
      near(purchaseOf(second.body.id).installment, 120662.1703, 4);
      expect(purchaseOf(second.body.id).appliedEffectiveAnnualRate).toBe(0.31);
    });
  });

  describe('RF-25: el cambio de tasa y de bandera de la tarjeta no recalcula compras anteriores', () => {
    it('CA-RF25-07 cambiar la tasa de la tarjeta no altera la cuota de las compras anteriores', async () => {
      const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });
      const first = await e.createPurchase(visa, e.basePurchase());

      const change = await e.editCard(visa, { effectiveAnnualRate: 0.31 });
      const second = await e.createPurchase(visa, e.basePurchase());
      const queried = await e.getPurchase(visa, first.body.id);

      expect(change.status).toBe(200);
      expect(queried.body.appliedEffectiveAnnualRate).toBe(0.2921);
      near(queried.body.installment, 119802.13, 2);
      expect(second.body.appliedEffectiveAnnualRate).toBe(0.31);
      near(second.body.installment, 120662.17, 2);
      expect(
        e.purchases.docs.find((doc) => String(doc._id) === first.body.id)
          ?.appliedEffectiveAnnualRate,
      ).toBe(0.2921);
    });

    it('CA-RF25-08 cambiar la bandera de la tarjeta tampoco recalcula las compras anteriores', async () => {
      const visa = await e.seedCard({
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: true,
      });
      const purchase = () => e.basePurchase({ value: 80000, installments: 1 });
      const first = await e.createPurchase(visa, purchase());

      const change = await e.editCard(visa, {
        interestFreeSingleInstallment: false,
      });
      const second = await e.createPurchase(visa, purchase());
      const queried = await e.getPurchase(visa, first.body.id);

      expect(change.status).toBe(200);
      expect(queried.body.interestFreeSingleInstallment).toBe(true);
      expect(queried.body.installment).toBe(80000);
      expect(second.body.interestFreeSingleInstallment).toBe(false);
      near(second.body.installment, 81726.8319, 4);
    });

    it('CA-RF25-09 editar una compra no vuelve a copiar la tasa de la tarjeta', async () => {
      const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });
      const created = await e.createPurchase(visa, e.basePurchase());
      await e.editCard(visa, { effectiveAnnualRate: 0.31 });

      const { status, body } = await e.editPurchase(visa, created.body.id, {
        installments: 6,
      });

      expect(status).toBe(200);
      expect(body.appliedEffectiveAnnualRate).toBe(0.2921);
      near(body.installment, 225196.2789, 4);
    });
  });
});
