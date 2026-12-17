import mongoose from 'mongoose';
import { FlowType, PaymentMethod, TRANSACTION_PAYMENT_METHODS, TransactionType } from './transaction.enums.js';
import { TransactionSchema } from './transaction.schema.js';

// Criterio del 2.1.1: el esquema soporta el registro de ingresos y egresos con sus atributos requeridos.
describe('Esquema de Transacción', () => {
  const TransactionModel = mongoose.model('TransactionOnlyForTests', TransactionSchema);
  const newId = () => new mongoose.Types.ObjectId();
  const validData = (changes: Record<string, unknown> = {}) => ({
    userId: newId(),
    type: 'EXPENSE',
    amount: 15000,
    date: new Date('2026-10-20T12:00:00Z'),
    categoryId: newId(),
    paymentMethod: 'CASH',
    ...changes,
  });
  const fieldsWithErrors = (data: Record<string, unknown>) =>
    Object.keys(new TransactionModel(data).validateSync()?.errors ?? {});

  it('guarda los atributos de una transacción y nada más', () => {
    const fields = Object.keys(TransactionSchema.paths).filter(
      (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
    );

    expect(fields.sort()).toEqual([
      'amount',
      'cardId',
      'categoryId',
      'date',
      'debtId',
      'description',
      'flowType',
      'paymentMethod',
      'recurringIncomeId',
      'recurringMonth',
      'type',
      'userId',
    ]);
  });

  describe('ingresos y egresos', () => {
    it.each(Object.values(TransactionType))('acepta una transacción de tipo %s', (type) => {
      expect(fieldsWithErrors(validData({ type }))).toEqual([]);
    });

    it('rechaza un tipo que no sea INCOME ni EXPENSE', () => {
      expect(fieldsWithErrors(validData({ type: 'OTRO' }))).toEqual(['type']);
    });
  });

  describe('atributos obligatorios', () => {
    it.each(['userId', 'type', 'amount', 'date', 'paymentMethod'])('%s es obligatorio', (field) => {
      const data: Record<string, unknown> = validData();
      delete data[field];

      expect(fieldsWithErrors(data)).toContain(field);
    });

    it('la descripción es opcional y vale cadena vacía por defecto; se recortan los espacios', () => {
      expect(new TransactionModel(validData()).description).toBe('');
      expect(new TransactionModel(validData({ description: '  Mercado  ' })).description).toBe('Mercado');
    });
  });

  describe('monto', () => {
    it.each([1, 0.5, 1254700])('acepta un monto positivo (%s)', (amount) => {
      expect(fieldsWithErrors(validData({ amount }))).toEqual([]);
    });

    it.each([0, -1, -15000])('rechaza un monto que no es mayor que cero (%s)', (amount) => {
      expect(fieldsWithErrors(validData({ amount }))).toEqual(['amount']);
    });
  });

  describe('método de pago', () => {
    it.each(TRANSACTION_PAYMENT_METHODS)('acepta %s', (paymentMethod) => {
      expect(fieldsWithErrors(validData({ paymentMethod }))).toEqual([]);
    });

    it('rechaza CREDIT_CARD: una compra con tarjeta se guarda como compra, no como transacción', () => {
      expect(fieldsWithErrors(validData({ paymentMethod: PaymentMethod.CREDIT_CARD }))).toEqual(['paymentMethod']);
    });

    it('rechaza un método que no existe', () => {
      expect(fieldsWithErrors(validData({ paymentMethod: 'CHEQUE' }))).toEqual(['paymentMethod']);
    });

    it('el enum PaymentMethod tiene las cuatro opciones del RF-07', () => {
      expect(Object.values(PaymentMethod).sort()).toEqual(['CASH', 'CREDIT_CARD', 'DEBIT', 'TRANSFER']);
    });
  });

  describe('clasificación de flujo (ADR-014)', () => {
    it('vale REGULAR por defecto', () => {
      expect(new TransactionModel(validData()).flowType).toBe(FlowType.REGULAR);
    });

    it.each(Object.values(FlowType))('acepta %s', (flowType) => {
      expect(fieldsWithErrors(validData({ flowType }))).toEqual([]);
    });

    it('el enum FlowType tiene los cuatro valores del ADR-014', () => {
      expect(Object.values(FlowType).sort()).toEqual(['BORROWED_MONEY', 'CARD_PAYMENT', 'DEBT_PAYMENT', 'REGULAR']);
    });

    it('rechaza una clasificación que no existe', () => {
      expect(fieldsWithErrors(validData({ flowType: 'OTRA' }))).toEqual(['flowType']);
    });
  });

  describe('referencias (ADR-001)', () => {
    it('la categoría, la tarjeta y la deuda son opcionales y valen null por defecto', () => {
      const transaction = new TransactionModel(validData({ categoryId: undefined }));

      expect(transaction.categoryId).toBeNull();
      expect(transaction.cardId).toBeNull();
      expect(transaction.debtId).toBeNull();
      expect(transaction.validateSync()).toBeUndefined();
    });

    it('acepta referencias a tarjeta y a deuda (pagos de tarjeta, abonos, préstamos y avances)', () => {
      const data = validData({ cardId: newId(), debtId: newId() });

      expect(fieldsWithErrors(data)).toEqual([]);
    });

    it.each(['userId', 'categoryId', 'cardId', 'debtId'])('%s solo acepta un ObjectId', (field) => {
      expect(fieldsWithErrors(validData({ [field]: 'no-es-un-id' }))).toEqual([field]);
    });
  });

  describe('mes generado por un ingreso recurrente (RF-44)', () => {
    it('recurringIncomeId y recurringMonth son opcionales: una transacción normal no los necesita', () => {
      const transaction = new TransactionModel(validData());

      expect(transaction.validateSync()).toBeUndefined();
      expect(transaction.get('recurringIncomeId')).toBeFalsy();
      expect(transaction.get('recurringMonth')).toBeFalsy();
    });

    it('acepta el ingreso recurrente (ObjectId) y el mes (YYYY-MM) que la generaron', () => {
      expect(fieldsWithErrors(validData({ recurringIncomeId: newId(), recurringMonth: '2026-12' }))).toEqual([]);
    });

    it('recurringIncomeId solo acepta un ObjectId', () => {
      expect(fieldsWithErrors(validData({ recurringIncomeId: 'no-es-un-id', recurringMonth: '2026-12' }))).toEqual([
        'recurringIncomeId',
      ]);
    });

    it('tiene un índice único y parcial por ingreso recurrente y mes, solo para los documentos que tienen recurringIncomeId', () => {
      const index = TransactionSchema.indexes().find(
        ([fields]) => JSON.stringify(fields) === JSON.stringify({ recurringIncomeId: 1, recurringMonth: 1 }),
      );

      expect(index, 'falta el índice {recurringIncomeId, recurringMonth}').toBeDefined();
      expect(index![1].unique).toBe(true);
      expect(Object.keys(index![1].partialFilterExpression ?? {})).toEqual(['recurringIncomeId']);
    });
  });

  it('tiene un índice por usuario y fecha para listar y calcular periodos', () => {
    expect(TransactionSchema.indexes()).toContainEqual([{ userId: 1, date: -1 }, expect.anything()]);
  });

  it('usa la colección transactions y registra las fechas de creación y modificación', () => {
    expect(TransactionSchema.get('collection')).toBe('transactions');
    expect(TransactionSchema.get('timestamps')).toBe(true);
  });
});
