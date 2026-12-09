import mongoose from 'mongoose';
import { TransactionSchema } from '../transactions/transaction.schema.js';

// Paquete 6.1.1 (RF-34, ADR-014): lo prestado y lo abonado salen de las transacciones asociadas a la deuda.
// Archivo aparte porque no depende del esquema de Deuda: protege algo que ya existe.
describe('Transacciones asociadas a una deuda', () => {
  const TransactionModel = mongoose.model(
    'DebtTransactionTestOnly',
    TransactionSchema,
  );

  it('CA-RF34-11 un préstamo y un abono sin categoría se asocian a la misma deuda con debtId', () => {
    const debtId = new mongoose.Types.ObjectId();
    const common = {
      userId: new mongoose.Types.ObjectId(),
      date: '2026-11-26T00:00:00.000Z',
      paymentMethod: 'CASH',
      debtId,
    };
    const loan = new TransactionModel({
      ...common,
      type: 'INCOME',
      flowType: 'BORROWED_MONEY',
      amount: 500000,
    });
    const payment = new TransactionModel({
      ...common,
      type: 'EXPENSE',
      flowType: 'DEBT_PAYMENT',
      amount: 100000,
    });
    const field = TransactionSchema.path('debtId');

    for (const transaction of [loan, payment]) {
      expect(transaction.validateSync()).toBeUndefined();
      expect(String(transaction.debtId)).toBe(String(debtId));
      expect(transaction.categoryId).toBeNull();
    }
    expect(field.instance).toBe('ObjectId');
    expect(field.options.ref).toBe('Debt');
  });
});
