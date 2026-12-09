import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { toDate } from '../cards/dates.js';
import { withCode } from '../common/error-catalog.js';
import { dayInZone } from '../common/time-zone.js';
import { FlowType, PaymentMethod, TransactionType } from '../transactions/transaction.enums.js';
import { Transaction, type TransactionDocument } from '../transactions/transaction.schema.js';
import { calculateDebtBalance, type DebtEntry } from './debt-balance.js';
import { InterestType } from './debt.enums.js';
import { CREDITOR_COLLATION, Debt, type DebtDocument } from './debt.schema.js';
import type {
  DebtListResponseDto,
  DebtResponseDto,
  ListedDebtResponseDto,
  LoanRegisteredResponseDto,
  LoanResponseDto,
} from './dto/debt-response.dto.js';
import type {
  PaymentListResponseDto,
  PaymentRegisteredResponseDto,
  PaymentResponseDto,
} from './dto/payment-response.dto.js';
import { DEFAULT_LOAN_DESCRIPTION, type RegisterLoanDto } from './dto/register-loan.dto.js';
import { DEFAULT_PAYMENT_DESCRIPTION, type RegisterPaymentDto } from './dto/register-payment.dto.js';

const MESSAGES = {
  debtNotFound: 'Deuda no encontrada',
  loanNotFound: 'Préstamo no encontrado',
  interestMismatch: 'Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo',
  concurrentRegistration: 'Ya se está registrando un préstamo de esa persona: vuelve a intentarlo',
  hasPayments: 'No puedes eliminar un préstamo de una deuda con abonos',
  paymentNotFound: 'Abono no encontrado',
  paymentExceedsBalance: 'El abono supera el saldo de la deuda',
  debtSettled: 'La deuda ya está saldada',
  debtAlreadyActive: 'Ya tienes otra deuda activa con esa persona: no se puede reabrir esta',
};

/** Cuántas unidades de decisión caben en un peso: el saldo se compara en millonésimas de peso (6.2.4, D1). */
const UNITS_PER_PESO = 1e6;
/** Medio peso: lo que la pantalla muestra como $0 al redondear al peso (6.2.1, D1), en esas unidades. */
const BALANCE_TOLERANCE = 0.5 * UNITS_PER_PESO;
/**
 * Saldo en millonésimas de peso, solo para decidir: absorbe el ruido de la coma flotante (garantizado hasta mil millones
 * de pesos). Lo que devuelve la API sigue sin redondear (RNF-11).
 */
const forDeciding = (balance: number) => Math.round(balance * UNITS_PER_PESO);
/** Saldo que se da por pagado: menor que medio peso (un saldo de −0,5 a 0,5 sin incluir 0,5, tras un abono válido). */
const isPaidOff = (balance: number) => forDeciding(balance) < BALANCE_TOLERANCE;
/**
 * Abono que se pasa del saldo: lo deja por debajo de −0,5. El −0,5 exacto se acepta y salda (6.2.4, regla A): así una
 * deuda con saldo `x,5` se cierra con pesos enteros.
 */
const exceedsBalance = (balance: number) => forDeciding(balance) < -BALANCE_TOLERANCE;

/**
 * Tope de reinicios de un préstamo que pierde la creación de la deuda frente a otro o la encuentra saldada o eliminada
 * en su turno: cada uno exige que otra petición avance.
 */
const MAX_LOAN_ATTEMPTS = 5;

/** La fila de una deuda se identifica por su id canónico: la ruta admite el id en mayúsculas. */
const queueKeyOf = (debtId: string) => new Types.ObjectId(debtId).toString();

const isDuplicateKey = (error: unknown) => (error as { code?: number })?.code === 11000;

function toDebtResponse(debt: DebtDocument): DebtResponseDto {
  return {
    id: debt.id,
    creditor: debt.creditor,
    interestType: debt.interestType,
    interestValue: debt.interestValue,
    settled: debt.settled,
    createdAt: debt.createdAt.toISOString(),
  };
}

function toLoanResponse(loan: TransactionDocument): LoanResponseDto {
  return {
    id: loan.id,
    amount: loan.amount,
    date: loan.date.toISOString().slice(0, 10),
    description: loan.description,
    createdAt: loan.createdAt.toISOString(),
  };
}

/** Un abono tiene las mismas propiedades que un préstamo. */
const toPaymentResponse: (payment: TransactionDocument) => PaymentResponseDto = toLoanResponse;

/** Separa los préstamos de los abonos entre los movimientos de una deuda. */
function split(entries: TransactionDocument[]) {
  const ofType = (type: FlowType) => entries.filter((entry) => entry.flowType === type);
  return { loans: ofType(FlowType.BORROWED_MONEY), payments: ofType(FlowType.DEBT_PAYMENT) };
}

/** Prestado, intereses, abonado y saldo de la deuda al día `today` con esos movimientos. */
function figuresOf(
  { interestType, interestValue }: DebtDocument,
  loans: DebtEntry[],
  payments: DebtEntry[],
  today: string,
) {
  return calculateDebtBalance({ interestType, interestValue, loans, payments }, today);
}

/** La deuda con sus préstamos y sus cifras al día `today`, tomando de `entries` solo los suyos. */
function toListedDebt(debt: DebtDocument, entries: TransactionDocument[], today: string): ListedDebtResponseDto {
  const { loans, payments } = split(entries.filter((entry) => String(entry.debtId) === debt.id));
  return {
    ...toDebtResponse(debt),
    ...figuresOf(debt, loans, payments, today),
    loans: loans.map(toLoanResponse),
  };
}

/** Una deuda tiene un solo interés: si el préstamo indica alguno, debe ser el mismo (lo omitido es sin interés y 0). */
function requireSameInterest(debt: DebtDocument, { interestType, interestValue }: RegisterLoanDto): void {
  if (interestType === undefined && interestValue === undefined) return;
  const same =
    debt.interestType === (interestType ?? InterestType.NO_INTEREST) && debt.interestValue === (interestValue ?? 0);
  if (!same) throw withCode('DEBT_INTEREST_MISMATCH', new ConflictException(MESSAGES.interestMismatch));
}

/**
 * Deudas, préstamos recibidos y abonos (RF-34 a RF-38). Un préstamo **es** una transacción de ingreso `BORROWED_MONEY`
 * con `debtId` (ADR-014): no es ingreso propio y la deuda no guarda montos. La atomicidad entre la deuda y su
 * transacción es por compensación, como en los avances: si falla la segunda escritura se deshace la primera, salvo
 * que la deuda nueva ya tenga el préstamo de otra petición. Un abono también es una transacción (`DEBT_PAYMENT`) y la
 * deuda solo guarda `settled`: se marca al abonar y se reabre al eliminar el abono, con la misma compensación.
 * ponytail: las escrituras sobre una misma deuda van en una fila en memoria, que solo protege con un único proceso; un
 * corte entre las dos escrituras o varias instancias piden transacciones de MongoDB. Los abonos pasan por la
 * misma fila.
 */
@Injectable()
export class DebtsService {
  /** Última tarea en la fila de cada deuda (por id). */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    @InjectModel(Debt.name) private readonly debts: Model<Debt>,
    @InjectModel(Transaction.name) private readonly transactions: Model<Transaction>,
  ) {}

  /** Suma el préstamo a la deuda activa de ese acreedor o, si no hay, la crea (una saldada no recibe montos). */
  async registerLoan(userId: string, dto: RegisterLoanDto): Promise<LoanRegisteredResponseDto> {
    const user = new Types.ObjectId(userId);
    for (let attempt = 0; attempt < MAX_LOAN_ATTEMPTS; attempt++) {
      const registered = await this.attemptLoan(user, dto);
      if (registered) return registered;
    }
    throw withCode('DEBT_CONCURRENT_REGISTRATION', new ConflictException(MESSAGES.concurrentRegistration));
  }

  /**
   * Un intento de registrar el préstamo; `null` si debe repetirse la búsqueda desde cero (la deuda se saldó o la
   * eliminaron mientras esperaba su turno, o otro préstamo abrió antes la deuda nueva).
   */
  private async attemptLoan(user: Types.ObjectId, dto: RegisterLoanDto): Promise<LoanRegisteredResponseDto | null> {
    const existing = await this.debts
      .findOne({ userId: user, creditor: dto.creditor, settled: false })
      .collation(CREDITOR_COLLATION);
    // La deuda nueva no hace fila: de dos creaciones simultáneas el índice único deja una; la otra busca esa deuda y se
    // suma a ella (CA-RF35-05).
    if (!existing) {
      const created = await this.createDebt(user, dto);
      return created ? this.saveLoan(created, dto, true) : null;
    }
    // La deuda se vuelve a leer en el turno: el interés se compara con ella tal como está entonces (6.2.4, D3).
    return this.inQueue(existing.id, async () => {
      const debt = await this.debts.findOne({ _id: existing._id, userId: user });
      if (!debt || debt.settled) return null;
      requireSameInterest(debt, dto);
      return this.saveLoan(debt, dto, false);
    });
  }

  /** Guarda la transacción del préstamo; si falla y la deuda se acababa de crear, intenta deshacerla. */
  private async saveLoan(
    debt: DebtDocument,
    dto: RegisterLoanDto,
    debtCreated: boolean,
  ): Promise<LoanRegisteredResponseDto> {
    try {
      const loan = await this.transactions.create({
        userId: debt.userId,
        type: TransactionType.INCOME,
        amount: dto.amount,
        date: toDate(dto.date),
        paymentMethod: PaymentMethod.CASH,
        description: dto.description ?? DEFAULT_LOAN_DESCRIPTION,
        flowType: FlowType.BORROWED_MONEY,
        debtId: debt._id,
      });
      return { debtCreated, debt: toDebtResponse(debt), loan: toLoanResponse(loan) };
    } catch (error) {
      if (debtCreated) await this.undoNewDebt(debt);
      throw error;
    }
  }

  /**
   * Borra la deuda solo si quedó sin préstamos: otra petición pudo encontrarla y guardar el suyo. Va en la fila de la
   * deuda, así espera a las que ya están guardando, y las que lleguen después ven que no existe y empiezan de nuevo.
   */
  private undoNewDebt({ id, _id, userId }: DebtDocument): Promise<void> {
    return this.inQueue(id, async () => {
      if (!(await this.transactions.exists({ userId, debtId: _id }))) await this.debts.deleteOne({ _id });
    });
  }

  /**
   * Todas las deudas del usuario (por acreedor; a igual nombre, la más nueva primero) con sus préstamos y sus cifras a
   * hoy en la zona dada. El total adeudado suma solo saldos positivos: lo que está a favor no tapa otras deudas.
   */
  async list(userId: string, timeZone: string): Promise<DebtListResponseDto> {
    const user = new Types.ObjectId(userId);
    const debts = await this.debts
      .find({ userId: user })
      .sort({ creditor: 1, createdAt: -1, _id: -1 })
      .collation(CREDITOR_COLLATION);
    const entries = await this.transactions
      .find({
        userId: user,
        debtId: { $in: debts.map((debt) => debt._id) },
        flowType: { $in: [FlowType.BORROWED_MONEY, FlowType.DEBT_PAYMENT] },
      })
      .sort({ date: -1, createdAt: -1, _id: -1 });
    const today = dayInZone(new Date(), timeZone);
    const items = debts.map((debt) => toListedDebt(debt, entries, today));
    return { totalOwed: items.reduce((total, { balance }) => total + Math.max(balance, 0), 0), items };
  }

  /** Deshace un préstamo mal registrado. Si era el único, se va también la deuda. Con abonos no se elimina ninguno (409). */
  deleteLoan(userId: string, debtId: string, loanId: string): Promise<void> {
    return this.inQueue(queueKeyOf(debtId), () => this.deleteLoanInTurn(userId, debtId, loanId));
  }

  private async deleteLoanInTurn(userId: string, debtId: string, loanId: string): Promise<void> {
    const debt = await this.ownDebt(userId, debtId);
    const ofDebt = { userId: debt.userId, debtId: debt._id };
    const loans = { ...ofDebt, flowType: FlowType.BORROWED_MONEY };
    const loan = await this.transactions.findOne({ _id: new Types.ObjectId(loanId), ...loans });
    if (!loan) throw withCode('LOAN_NOT_FOUND', new NotFoundException(MESSAGES.loanNotFound));

    await this.requireNoPayments(ofDebt);
    const isOnly = (await this.transactions.countDocuments(loans)) === 1;

    await this.transactions.deleteOne({ _id: loan._id });
    if (!isOnly) return;
    try {
      await this.debts.deleteOne({ _id: debt._id });
    } catch (error) {
      // Se recrea con el mismo _id: la deuda no puede quedar sin su préstamo.
      await this.transactions.create(loan.toObject());
      throw error;
    }
  }

  /**
   * Registra un abono a la deuda: una transacción `EXPENSE` `DEBT_PAYMENT`. Con el saldo de 6.1.3 (a hoy en la zona dada)
   * rechaza abonar a una deuda ya pagada o pasarse del saldo, y marca la deuda `settled` si el abono la deja pagada.
   */
  registerPayment(
    userId: string,
    debtId: string,
    dto: RegisterPaymentDto,
    timeZone: string,
  ): Promise<PaymentRegisteredResponseDto> {
    return this.inQueue(queueKeyOf(debtId), () => this.registerPaymentInTurn(userId, debtId, dto, timeZone));
  }

  private async registerPaymentInTurn(
    userId: string,
    debtId: string,
    dto: RegisterPaymentDto,
    timeZone: string,
  ): Promise<PaymentRegisteredResponseDto> {
    const debt = await this.ownDebt(userId, debtId);
    const { loans, payments } = split(await this.entriesOf(debt));
    const today = dayInZone(new Date(), timeZone);
    if (debt.settled || isPaidOff(figuresOf(debt, loans, payments, today).balance))
      throw withCode('DEBT_SETTLED', new ConflictException(MESSAGES.debtSettled));

    const figures = figuresOf(debt, loans, [...payments, { amount: dto.amount, date: toDate(dto.date) }], today);
    if (exceedsBalance(figures.balance))
      throw withCode('DEBT_PAYMENT_EXCEEDS_BALANCE', new ConflictException(MESSAGES.paymentExceedsBalance));

    const payment = await this.transactions.create({
      userId: debt.userId,
      type: TransactionType.EXPENSE,
      amount: dto.amount,
      date: toDate(dto.date),
      paymentMethod: PaymentMethod.CASH,
      description: dto.description ?? DEFAULT_PAYMENT_DESCRIPTION,
      flowType: FlowType.DEBT_PAYMENT,
      debtId: debt._id,
    });
    const settled = isPaidOff(figures.balance);
    if (settled) await this.markSettled(debt, payment);
    return { payment: toPaymentResponse(payment), debt: { ...toDebtResponse(debt), settled, ...figures } };
  }

  /** Marca la deuda saldada; si falla, deshace el abono para que el estado y la respuesta coincidan. */
  private async markSettled(debt: DebtDocument, payment: TransactionDocument): Promise<void> {
    try {
      await this.debts.updateOne({ _id: debt._id }, { settled: true });
    } catch (error) {
      await this.transactions.deleteOne({ _id: payment._id });
      throw error;
    }
  }

  /** Los abonos de una deuda propia, del más reciente al más antiguo. */
  async listPayments(userId: string, debtId: string): Promise<PaymentListResponseDto> {
    const debt = await this.ownDebt(userId, debtId);
    const payments = await this.transactions
      .find({ userId: debt.userId, debtId: debt._id, flowType: FlowType.DEBT_PAYMENT })
      .sort({ date: -1, createdAt: -1, _id: -1 });
    return { items: payments.map(toPaymentResponse) };
  }

  /** Deshace un abono mal registrado. Si había saldado la deuda y el saldo vuelve a ser de medio peso o más, la reabre. */
  deletePayment(userId: string, debtId: string, paymentId: string, timeZone: string): Promise<void> {
    return this.inQueue(queueKeyOf(debtId), () => this.deletePaymentInTurn(userId, debtId, paymentId, timeZone));
  }

  private async deletePaymentInTurn(
    userId: string,
    debtId: string,
    paymentId: string,
    timeZone: string,
  ): Promise<void> {
    const debt = await this.ownDebt(userId, debtId);
    const payment = await this.transactions.findOne({
      _id: new Types.ObjectId(paymentId),
      userId: debt.userId,
      debtId: debt._id,
      flowType: FlowType.DEBT_PAYMENT,
    });
    if (!payment) throw withCode('DEBT_PAYMENT_NOT_FOUND', new NotFoundException(MESSAGES.paymentNotFound));

    const reopens = debt.settled && !isPaidOff(await this.balanceWithoutPayment(debt, payment, timeZone));
    // La deuda se reabre primero: si ya hay otra activa con esa persona, el índice único lo impide y no se borra nada.
    if (reopens) await this.reopen(debt);
    try {
      await this.transactions.deleteOne({ _id: payment._id });
    } catch (error) {
      if (reopens) await this.debts.updateOne({ _id: debt._id }, { settled: true });
      throw error;
    }
  }

  private async balanceWithoutPayment(
    debt: DebtDocument,
    payment: TransactionDocument,
    timeZone: string,
  ): Promise<number> {
    const { loans, payments } = split(await this.entriesOf(debt));
    const remaining = payments.filter(({ id }) => id !== payment.id);
    return figuresOf(debt, loans, remaining, dayInZone(new Date(), timeZone)).balance;
  }

  private async reopen(debt: DebtDocument): Promise<void> {
    try {
      await this.debts.updateOne({ _id: debt._id }, { settled: false });
    } catch (error) {
      if (isDuplicateKey(error))
        throw withCode('DEBT_ALREADY_ACTIVE', new ConflictException(MESSAGES.debtAlreadyActive));
      throw error;
    }
  }

  /** La deuda si es del usuario; si no existe o es de otro, 404 sin distinguirlo. */
  private async ownDebt(userId: string, debtId: string): Promise<DebtDocument> {
    const debt = await this.debts.findOne({
      _id: new Types.ObjectId(debtId),
      userId: new Types.ObjectId(userId),
    });
    if (!debt) throw withCode('DEBT_NOT_FOUND', new NotFoundException(MESSAGES.debtNotFound));
    return debt;
  }

  /** Los préstamos y los abonos de la deuda. */
  private async entriesOf(debt: DebtDocument): Promise<TransactionDocument[]> {
    return await this.transactions.find({
      userId: debt.userId,
      debtId: debt._id,
      flowType: { $in: [FlowType.BORROWED_MONEY, FlowType.DEBT_PAYMENT] },
    });
  }

  /** Ejecuta la tarea cuando terminen las anteriores de esa deuda (fallen o no) y libera la fila al vaciarse. */
  private inQueue<T>(debtId: string, task: () => Promise<T>): Promise<T> {
    const turn = (this.queues.get(debtId) ?? Promise.resolve()).then(task);
    const end: Promise<void> = turn
      .catch(() => undefined)
      .then(() => {
        if (this.queues.get(debtId) === end) this.queues.delete(debtId);
      });
    this.queues.set(debtId, end);
    return turn;
  }

  private async requireNoPayments(ofDebt: { userId: Types.ObjectId; debtId: Types.ObjectId }): Promise<void> {
    const payment = await this.transactions.exists({ ...ofDebt, flowType: FlowType.DEBT_PAYMENT });
    if (payment) throw withCode('DEBT_HAS_PAYMENTS', new ConflictException(MESSAGES.hasPayments));
  }

  /** El índice único de la deuda activa frena las carreras: su error de clave duplicada (11000) devuelve `null`. */
  private async createDebt(
    userId: Types.ObjectId,
    { creditor, interestType, interestValue }: RegisterLoanDto,
  ): Promise<DebtDocument | null> {
    try {
      return await this.debts.create({ userId, creditor, interestType, interestValue });
    } catch (error) {
      if (isDuplicateKey(error)) return null;
      throw error;
    }
  }
}
