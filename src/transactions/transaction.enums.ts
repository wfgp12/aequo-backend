// Enumeraciones cerradas de la transacción: se validan en el esquema de Mongoose, no son texto libre.

/** Lo fija el botón con el que el usuario inicia el registro ("Registrar ingreso" / "Registrar egreso"). */
export const TransactionType = {
  INCOME: 'INCOME',
  EXPENSE: 'EXPENSE',
} as const;
export type TransactionType = (typeof TransactionType)[keyof typeof TransactionType];

/** Métodos de pago disponibles para el usuario (RF-07). */
export const PaymentMethod = {
  CASH: 'CASH',
  DEBIT: 'DEBIT',
  TRANSFER: 'TRANSFER',
  CREDIT_CARD: 'CREDIT_CARD',
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

/**
 * Métodos que puede tener una Transacción. Una compra con tarjeta de crédito NO se guarda como transacción:
 * se registra en `creditpurchases` (ADR-014), y el dinero sale del bolsillo cuando se paga la tarjeta
 * (una transacción CARD_PAYMENT con el método con que se pagó).
 */
export const TRANSACTION_PAYMENT_METHODS: PaymentMethod[] = [
  PaymentMethod.CASH,
  PaymentMethod.DEBIT,
  PaymentMethod.TRANSFER,
];

/** Cómo cuenta la transacción en el balance y los reportes (regla de flujo de caja, ADR-014). */
export const FlowType = {
  /** Ingreso o egreso propio del mes. */
  REGULAR: 'REGULAR',
  /** Préstamo recibido o avance en efectivo: suma al dinero disponible pero no es ingreso propio. */
  BORROWED_MONEY: 'BORROWED_MONEY',
  /** Abono a una deuda: sale del bolsillo pero no es consumo. */
  DEBT_PAYMENT: 'DEBT_PAYMENT',
  /** Pago de una tarjeta: sale del bolsillo y no cuenta por categoría para no contar dos veces la compra. */
  CARD_PAYMENT: 'CARD_PAYMENT',
} as const;
export type FlowType = (typeof FlowType)[keyof typeof FlowType];
