import { Logger } from '@nestjs/common';
import { type Model, Types } from 'mongoose';
import type { FixedObligation } from './fixed-obligation.schema.js';

/** Una obligación pendiente: sin pagar y sin ningún egreso asociado. */
export const PENDING = { paid: false, transactionId: null, purchaseId: null };

/** El egreso que paga una obligación: una transacción en dinero o una compra con tarjeta, nunca las dos. */
export type Expense =
  { transactionId: Types.ObjectId } | { purchaseId: Types.ObjectId };

const logger = new Logger('ExpenseRelease');

/** Se registra el fallo y se sigue: es un paso de limpieza que no debe cambiar la respuesta de la operación. */
const logAndSwallow = (step: string, expense: Expense) => (error: unknown) =>
  logger.error(
    `No se pudo ${step} (egreso ${JSON.stringify(expense)})`,
    error instanceof Error ? error.stack : error,
  );

/**
 * Corre `action` (eliminar el egreso o dejar de ser egreso) sin que ninguna obligación quede pagada con un egreso que
 * ya no sirve (D17, D21). Primero la devuelve a pendiente: si `action` falla, la restaura y el error sube; y si el
 * proceso muere entre las dos, queda una obligación pendiente con su egreso vivo, nunca al revés. Al terminar la
 * devuelve otra vez a pendiente por si, entretanto, otra petición la pagó con ese mismo egreso (esa petición lo
 * comprueba después de marcarla; esta cubre el cruce contrario). Sin transacción de MongoDB, la atomicidad es esta.
 */
export async function runReleasingExpense(
  obligations: Model<FixedObligation>,
  userId: string,
  expense: Expense,
  action: () => Promise<unknown>,
): Promise<void> {
  const filter = { userId: new Types.ObjectId(userId), ...expense };
  const released = await obligations.findOneAndUpdate(filter, {
    $set: PENDING,
  });
  try {
    await action();
  } catch (error) {
    // Si ni siquiera se puede restaurar, la obligación queda pendiente con su egreso vivo: sigue siendo coherente.
    if (released) {
      await obligations
        .updateOne(
          { _id: released._id, paid: false },
          { $set: { paid: true, ...expense } },
        )
        .catch(
          logAndSwallow(`restaurar la obligación ${released.id}`, expense),
        );
    }
    throw error;
  }
  await obligations
    .updateMany(filter, { $set: PENDING })
    .catch(logAndSwallow('devolver a pendiente la obligación', expense));
}
