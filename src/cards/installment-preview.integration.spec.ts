import {
  PREVIEW_KEYS,
  REFERENCE_INSTALLMENT,
  near,
  installmentQuery,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquete 5.2.6 (RF-27): GET /tarjetas/:cardId/cuota, la vista previa de la cuota y del mes del último pago antes de
// guardar una compra o un avance. Aquí, lo que responde; los efectos y la consulta están en los otros dos archivos.
describe('GET /tarjetas/:cardId/cuota: la respuesta de la vista previa (integración)', () => {
  const e = usePurchasesEnvironment();

  describe('RF-27: cuota y mes del último pago', () => {
    it('CA-RF27-39 la compra de referencia de la hoja del promotor responde 200 con exactamente cuatro campos', async () => {
      const visa = await e.seedCard({
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: false,
      });

      const { status, body } = await e.installmentPreview(
        visa,
        'value=1254700&installments=12&firstPayment=2026-12',
      );

      expect(status).toBe(200);
      expect(Object.keys(body).sort()).toEqual(PREVIEW_KEYS);
      near(body.installment, 119802.13, 2);
      expect(body.lastPaymentMonth).toBe('2027-11');
      expect(body.appliedEffectiveAnnualRate).toBe(0.2921);
      expect(body.interestFreeSingleInstallment).toBe(false);
    });

    it('CA-RF27-40 la cuota llega con precisión completa, sin redondear', async () => {
      const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });

      const { status, body } = await e.installmentPreview(visa, installmentQuery());

      expect(status).toBe(200);
      near(body.installment, REFERENCE_INSTALLMENT, 6);
      expect(body.installment).not.toBe(119802.13);
      expect(body.installment).not.toBe(119802);
    });

    const months: Array<[string, number, string]> = [
      ['2026-12', 1, '2026-12'],
      ['2026-12', 60, '2031-11'],
      ['2026-11', 24, '2028-10'],
      ['2026-12-15', 12, '2027-11'],
      ['2026-01-31', 1, '2026-01'],
    ];

    it.each(months)(
      'CA-RF27-41 con firstPayment %s y %i cuotas el mes del último pago es %s',
      async (firstPayment, installments, lastPaymentMonth) => {
        const visa = await e.seedCard();

        const { status, body } = await e.installmentPreview(
          visa,
          installmentQuery({ firstPayment, installments }),
        );

        expect(status).toBe(200);
        expect(body.lastPaymentMonth).toBe(lastPaymentMonth);
      },
    );

    it('CA-RF27-42 una cuota sin la bandera cobra un mes de interés; con la bandera, no', async () => {
      const visa = await e.seedCard({
        name: 'Visa',
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: false,
      });
      const debit = await e.seedCard({
        name: 'Débito',
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: true,
      });

      const withInterest = await e.installmentPreview(
        visa,
        installmentQuery({ value: 80000, installments: 1 }),
      );
      const noInterest = await e.installmentPreview(
        debit,
        installmentQuery({ value: 80000, installments: 1 }),
      );
      const twoInstallments = await e.installmentPreview(
        debit,
        installmentQuery({ value: 80000, installments: 2 }),
      );

      expect(withInterest.status).toBe(200);
      near(withInterest.body.installment, 81726.8319, 4);
      expect(noInterest.status).toBe(200);
      near(noInterest.body.installment, 80000, 6);
      expect(noInterest.body.interestFreeSingleInstallment).toBe(true);
      // La bandera solo exime la cuota única: a 2 cuotas se aplica el interés.
      expect(twoInstallments.status).toBe(200);
      near(twoInstallments.body.installment, 41299.7335, 4);
    });

    it('CA-RF27-43 con tasa cero la cuota es el valor entre las cuotas', async () => {
      const visa = await e.seedCard({ effectiveAnnualRate: 0 });

      const twelvePayments = await e.installmentPreview(
        visa,
        installmentQuery({ value: 120000, installments: 12 }),
      );
      const oneInstallment = await e.installmentPreview(
        visa,
        installmentQuery({ value: '100.5', installments: 1 }),
      );

      expect(twelvePayments.status).toBe(200);
      expect(twelvePayments.body.installment).toBe(10000);
      expect(twelvePayments.body.appliedEffectiveAnnualRate).toBe(0);
      expect(oneInstallment.status).toBe(200);
      expect(oneInstallment.body.installment).toBe(100.5);
      expect(oneInstallment.body.appliedEffectiveAnnualRate).toBe(0);
    });

    it('CA-RF27-44 valores decimales, muy pequeños y muy grandes', async () => {
      const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });

      const smallOne = await e.installmentPreview(
        visa,
        installmentQuery({ value: '0.01', installments: 3 }),
      );
      const large = await e.installmentPreview(
        visa,
        installmentQuery({ value: 999999999, installments: 60 }),
      );

      expect(smallOne.status).toBe(200);
      near(smallOne.body.installment, 0.003478, 6);
      expect(large.status).toBe(200);
      near(large.body.installment, 29882762.5028, 4);
      for (const { body } of [smallOne, large]) {
        expect(Number.isFinite(body.installment)).toBe(true);
        expect(body.installment).toBeGreaterThan(0);
      }
    });
  });

  describe('RF-27 y RF-25: la tasa y la bandera de la tarjeta', () => {
    it('CA-RF27-45 la respuesta trae la tasa y la bandera que la tarjeta tiene hoy', async () => {
      const visa = await e.seedCard({
        effectiveAnnualRate: 0.31,
        interestFreeSingleInstallment: true,
      });

      const { status, body } = await e.installmentPreview(visa, installmentQuery());

      expect(status).toBe(200);
      expect(body.appliedEffectiveAnnualRate).toBe(0.31);
      expect(body.interestFreeSingleInstallment).toBe(true);
    });

    it('CA-RF27-46 usa la tasa actual de la tarjeta, sin caché, y no toca las compras anteriores', async () => {
      const visa = await e.seedCard({ effectiveAnnualRate: 0.2921 });
      const created = await e.createPurchase(visa, e.basePurchase());
      const before = await e.installmentPreview(visa, installmentQuery());
      expect(before.status).toBe(200);
      near(before.body.installment, 119802.13, 2);

      const change = await e.editCard(visa, { effectiveAnnualRate: 0.31 });
      const after = await e.installmentPreview(visa, installmentQuery());
      const purchase = await e.getPurchase(visa, created.body.id);

      expect(change.status).toBe(200);
      expect(after.status).toBe(200);
      near(after.body.installment, 120662.1703, 4);
      expect(after.body.appliedEffectiveAnnualRate).toBe(0.31);
      expect(purchase.body.appliedEffectiveAnnualRate).toBe(0.2921);
      near(purchase.body.installment, 119802.13, 2);
    });

    const cards: Array<[string, number, boolean]> = [
      ['Visa', 0.2921, false],
      ['Débito', 0.2921, true],
      ['Cero', 0, false],
    ];

    it('CA-RF27-47 la vista previa coincide con lo que guarda la compra', async () => {
      for (const [name, effectiveAnnualRate, interestFreeSingleInstallment] of cards) {
        const card = await e.seedCard({
          name,
          effectiveAnnualRate,
          interestFreeSingleInstallment,
        });
        const cases = [
          { value: 1254700, installments: 12 },
          { value: 80000, installments: 1 },
        ];

        for (const { value, installments } of cases) {
          const label = `${name} ${value} a ${installments}`;
          const preview = await e.installmentPreview(
            card,
            installmentQuery({ value, installments }),
          );
          const saved = await e.createPurchase(
            card,
            e.basePurchase({ value, installments }),
          );

          expect(preview.status, label).toBe(200);
          expect(saved.status, label).toBe(201);
          expect(preview.body, label).toEqual({
            installment: saved.body.installment,
            lastPaymentMonth: saved.body.lastPaymentMonth,
            appliedEffectiveAnnualRate: saved.body.appliedEffectiveAnnualRate,
            interestFreeSingleInstallment: saved.body.interestFreeSingleInstallment,
          });
        }
      }
    });

    it('CA-RF27-48 sirve también para el resumen de un avance', async () => {
      const visa = await e.seedCard({
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: false,
      });

      const preview = await e.installmentPreview(
        visa,
        installmentQuery({ value: 500000, installments: 6, firstPayment: '2026-12' }),
      );
      const cashAdvance = await e.createCashAdvance(visa, e.baseCashAdvance());

      expect(preview.status).toBe(200);
      expect(cashAdvance.status).toBe(201);
      near(preview.body.installment, 89741.0851, 4);
      expect(preview.body.lastPaymentMonth).toBe('2027-05');
      expect(preview.body).toEqual({
        installment: cashAdvance.body.installment,
        lastPaymentMonth: cashAdvance.body.lastPaymentMonth,
        appliedEffectiveAnnualRate: cashAdvance.body.appliedEffectiveAnnualRate,
        interestFreeSingleInstallment: cashAdvance.body.interestFreeSingleInstallment,
      });
    });
  });
});
