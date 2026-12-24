const REFRESH_THE_LIST = 'Actualiza la lista: puede que ya se haya eliminado';

/**
 * Catálogo único de errores: cada `code` con la `action` que se le sugiere al usuario (`undefined` si no hay). El `code`
 * es estable: el cliente decide por él, no por el texto.
 */
export const ERROR_ACTIONS = {
  VALIDATION_ERROR: 'Revisa los datos marcados',
  INVALID_SESSION: 'Vuelve a iniciar sesión',
  INVALID_GOOGLE_TOKEN: 'Intenta iniciar sesión de nuevo',
  ROUTE_NOT_FOUND: undefined,
  HTTP_ERROR: undefined,
  INTERNAL_ERROR: 'Inténtalo de nuevo en unos minutos',
  CATEGORY_NOT_FOUND: REFRESH_THE_LIST,
  TRANSACTION_NOT_FOUND: REFRESH_THE_LIST,
  GOAL_NOT_FOUND: REFRESH_THE_LIST,
  CARD_NOT_FOUND: REFRESH_THE_LIST,
  CHARGE_NOT_FOUND: REFRESH_THE_LIST,
  PURCHASE_NOT_FOUND: REFRESH_THE_LIST,
  CARD_PAYMENT_NOT_FOUND: REFRESH_THE_LIST,
  DEBT_NOT_FOUND: REFRESH_THE_LIST,
  LOAN_NOT_FOUND: REFRESH_THE_LIST,
  DEBT_PAYMENT_NOT_FOUND: REFRESH_THE_LIST,
  BUDGET_NOT_FOUND: REFRESH_THE_LIST,
  OBLIGATION_NOT_FOUND: REFRESH_THE_LIST,
  RECURRING_INCOME_NOT_FOUND: REFRESH_THE_LIST,
  CATEGORY_IS_DEFAULT: 'Crea una categoría propia si necesitas otra',
  CATEGORY_ALREADY_EXISTS: 'Usa otro nombre o la categoría que ya existe',
  GOAL_ALREADY_EXISTS: 'Edita la meta de ese mes',
  GOAL_HAS_SAVINGS: 'Deja el ahorro del mes en 0 antes de eliminarla',
  CARD_ALREADY_EXISTS: 'Usa otro nombre',
  CARD_HAS_PURCHASES: undefined,
  CARD_HAS_PAYMENTS: 'Elimina primero sus pagos',
  TRANSACTION_OWNED_BY_OTHER_MODULE: 'Gestiónalo desde la tarjeta o la deuda',
  DEBT_INTEREST_MISMATCH: 'Deja el interés en blanco para conservar el que ya tiene la deuda',
  DEBT_CONCURRENT_REGISTRATION: 'Vuelve a intentarlo',
  DEBT_HAS_PAYMENTS: 'Elimina primero sus abonos',
  DEBT_PAYMENT_EXCEEDS_BALANCE: 'Abona como máximo el saldo pendiente',
  DEBT_SETTLED: 'Esta deuda ya está saldada: no necesita más abonos',
  DEBT_ALREADY_ACTIVE: 'Ya tienes otra deuda activa con esa persona: salda o elimina primero esa deuda',
  DEBT_PAYMENT_BEFORE_LOAN: 'Elige la fecha del préstamo más antiguo o una posterior',
  OBLIGATION_ALREADY_PAID: 'Deshaz el pago antes de registrar otro',
  OBLIGATION_EXPENSE_IN_USE: 'Elige otro egreso o registra uno nuevo',
  IDEMPOTENCY_IN_PROGRESS: 'Espera un momento antes de reintentar',
  IDEMPOTENCY_KEY_REUSED: undefined,
} satisfies Record<string, string | undefined>;

export type ErrorCode = keyof typeof ERROR_ACTIONS;

/**
 * El código va aparte de la excepción, que no cambia: solo `ErrorsModule` lo publica. Por eso no se usa `errorCode`
 * de Nest, que sí la modifica.
 */
const codes = new WeakMap<object, ErrorCode>();

/** Asocia el código a la excepción y la devuelve: `throw withCode('X', new NotFoundException(...))`. */
export function withCode<E extends object>(code: ErrorCode, exception: E): E {
  codes.set(exception, code);
  return exception;
}

export const errorCodeOf = (exception: unknown) => codes.get(exception as object);
