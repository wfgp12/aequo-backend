import { TransactionType } from '../transactions/transaction.enums.js';
import type { CategoryIcon } from './category.schema.js';

export interface DefaultCategory {
  name: string;
  type: TransactionType;
  /** La general a la que se reasignan los movimientos de una categoría eliminada (una por tipo). */
  isFallback?: boolean;
  /** Clave estable para que el cliente traduzca el nombre (ADR-0019). También es su icono inicial. */
  systemKey: CategoryIcon;
}

/**
 * Categorías generales con las que arranca una base vacía, según el mockup de la interfaz. Es solo el punto de
 * partida: el administrador de la plataforma las define y pueden cambiar, por eso viven en la base y no en el código.
 */
export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  { name: 'Alimentación', type: TransactionType.EXPENSE, systemKey: 'FOOD' },
  { name: 'Transporte', type: TransactionType.EXPENSE, systemKey: 'TRANSPORT' },
  { name: 'Hogar', type: TransactionType.EXPENSE, systemKey: 'HOME' },
  { name: 'Salud', type: TransactionType.EXPENSE, systemKey: 'HEALTH' },
  { name: 'Salario', type: TransactionType.INCOME, systemKey: 'SALARY' },
  { name: 'Otros egresos', type: TransactionType.EXPENSE, isFallback: true, systemKey: 'OTHER_EXPENSES' },
  { name: 'Otros ingresos', type: TransactionType.INCOME, isFallback: true, systemKey: 'OTHER_INCOME' },
];
