import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { withCode } from '../common/error-catalog.js';
import type { CategoriesService } from '../categories/categories.service.js';
import { TransactionType } from '../transactions/transaction.enums.js';

/** El error E11000 de MongoDB: un índice único ya tiene esa clave. */
export const isDuplicateKey = (error: unknown) => (error as { code?: number } | null)?.code === 11000;

// El texto (`message`) de los 404 y 409 no es parte del contrato: se fijan `code` y `action`, así que no se mutan.
export const budgetNotFound = () =>
  withCode(
    'BUDGET_NOT_FOUND',
    // Stryker disable next-line StringLiteral
    new NotFoundException('Presupuesto no encontrado'),
  );

export const obligationNotFound = () =>
  withCode(
    'OBLIGATION_NOT_FOUND',
    // Stryker disable next-line StringLiteral
    new NotFoundException('Obligación no encontrada'),
  );

export const alreadyPaid = () =>
  withCode(
    'OBLIGATION_ALREADY_PAID',
    // Stryker disable next-line StringLiteral
    new ConflictException('La obligación ya está pagada'),
  );

export const expenseInUse = () =>
  withCode(
    'OBLIGATION_EXPENSE_IN_USE',
    // Stryker disable next-line StringLiteral
    new ConflictException('Ese egreso ya paga otra obligación'),
  );

/** La categoría de un presupuesto u obligación: general o del usuario (404 si no) y de egresos (400 si es de ingresos). */
export async function findExpenseCategory(categories: CategoriesService, userId: string, id: string) {
  const category = await categories.findAvailable(userId, id);
  if (!category)
    throw withCode(
      'CATEGORY_NOT_FOUND',
      // Stryker disable next-line StringLiteral: el texto del 404 no es parte del contrato.
      new NotFoundException('Categoría no encontrada'),
    );
  if (category.type !== TransactionType.EXPENSE) {
    throw new BadRequestException(['categoryId debe ser una categoría de egresos: se presupuesta y se paga un gasto']);
  }
  return category;
}
