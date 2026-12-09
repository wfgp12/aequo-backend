import type { ProgressEnvironment } from './progress-harness.js';
import { USER_ID } from './progress-harness.js';

/**
 * Ayudas de las pruebas de `GET /savings/recommendations` (paquete 4.2.2). El arnés es el del progreso
 * (`useProgressEnvironment({ withErrors: true })`: aplicación real con guard de sesión, ValidationPipe estricto y formato
 * estándar de errores, y MongoDB en memoria); aquí solo se agrega la siembra del «mes base» con categorías. Vive en test/.
 */

/** Una recomendación como la devuelve la API. */
export interface HttpRecommendation {
  code: string;
  message: string;
  data: Record<string, any>;
}

/** Los códigos de la lista, en el orden en que llegan. */
export const codesOf = (body: { recommendations: HttpRecommendation[] }) =>
  body.recommendations.map((r) => r.code);

/** La recomendación con ese código (o `undefined`). */
export const recommendation = (
  body: { recommendations: HttpRecommendation[] },
  code: string,
) => body.recommendations.find((r) => r.code === code);

/**
 * El «mes base» de 4.2.2: el de 4.3.1 (2026-11, ingreso propio 3.000.000, egresos 2.700.000, ahorro del mes 300.000)
 * con el arriendo (1.200.000) en la categoría personal `Arriendo` y el mercado (600.000) en la categoría `Mercado`.
 * Octubre de 2026 queda sin movimientos. Devuelve los ids de las dos categorías.
 */
export function seedBaseMonthWithCategories(
  environment: ProgressEnvironment,
  userId = USER_ID,
) {
  const rent = environment.category('Arriendo', userId);
  const market = environment.category('Mercado', userId);
  environment.income('2026-11-01', 2_800_000, userId);
  environment.income('2026-11-15', 200_000, userId);
  environment.borrowedMoney('2026-11-08', 500_000, userId);
  environment.expenseIn(rent, '2026-11-03', 1_200_000, userId);
  environment.expenseIn(market, '2026-11-10', 600_000, userId);
  environment.cardPayment('2026-11-20', 700_000, userId);
  environment.debtPayment('2026-11-22', 200_000, userId);
  return { rent, market };
}

export const NO_GOAL_MESSAGE =
  'No definiste una meta de ahorro para este mes. Define una para saber cuánto puedes gastar sin afectar tu ahorro.';
