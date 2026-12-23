import { Inject, Injectable } from '@nestjs/common';
import { CardsService } from '../cards/cards.service.js';
import { DebtsService } from '../debts/debts.service.js';
import type { DebtSummaryResponseDto } from './dto/debt-summary-response.dto.js';

/**
 * Lo que el usuario debe en tarjetas y en préstamos (RF-48). No guarda nada: suma lo que ya calculan `CardsService`
 * (`totalDebt` de cada tarjeta) y `DebtsService` (`totalOwed`), así que no puede discrepar de `GET /cards` ni de
 * `GET /debts`. Si una de las dos lecturas falla, falla todo: no hay respuesta parcial.
 */
@Injectable()
export class DebtSummaryService {
  constructor(
    @Inject(CardsService) private readonly cards: CardsService,
    @Inject(DebtsService) private readonly debts: DebtsService,
  ) {}

  async get(userId: string, zone: string): Promise<DebtSummaryResponseDto> {
    const [cards, { totalOwed }] = await Promise.all([this.cards.list(userId, zone), this.debts.list(userId, zone)]);
    const cardsDebt = cards.reduce((sum, { totalDebt }) => sum + totalDebt, 0);
    return { cards: cardsDebt, loans: totalOwed, total: cardsDebt + totalOwed };
  }
}
