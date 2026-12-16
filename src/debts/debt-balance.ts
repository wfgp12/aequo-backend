import { InterestType } from './debt.enums.js';

/** Un préstamo recibido o un abono. El día que cuenta es el de `date` en UTC. */
export interface DebtEntry {
  amount: number;
  date: Date;
}

export interface DebtToCalculate {
  interestType: `${InterestType}`;
  /** En `RATE`, la tasa mensual simple como fracción; en `FIXED_AMOUNT`, el interés total en pesos. */
  interestValue: number;
  loans: DebtEntry[];
  payments: DebtEntry[];
}

/** Cifras de una deuda, sin redondear (RNF-11). `balance` negativo es dinero abonado de más. */
export interface DebtBalance {
  borrowed: number;
  interest: number;
  paid: number;
  balance: number;
}

/** Estado de una deuda con tasa mientras se recorre su historia día por día. */
interface Account {
  /** Capital pendiente de cada préstamo recibido, del más antiguo al más reciente. */
  tranches: { capital: number }[];
  interestDue: number;
  /** Abonado de más: reduce los préstamos que lleguen después. */
  credit: number;
  /** Todo el interés generado, esté pagado o no. */
  interest: number;
}

/** Orden dentro de un mismo día: el interés del mes que se cumple se suma antes de aplicar el abono. */
enum Turn {
  LOAN,
  INTEREST,
  PAYMENT,
}

interface Step {
  /** `YYYY-MM-DD`. */
  day: string;
  turn: Turn;
  apply: () => void;
}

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
export const isPaidOff = (balance: number) => forDeciding(balance) < BALANCE_TOLERANCE;
/**
 * Abono que se pasa del saldo: lo deja por debajo de −0,5. El −0,5 exacto se acepta y salda (6.2.4, regla A): así una
 * deuda con saldo `x,5` se cierra con pesos enteros.
 */
export const exceedsBalance = (balance: number) => forDeciding(balance) < -BALANCE_TOLERANCE;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

const sum = (entries: DebtEntry[]) => entries.reduce((total, { amount }) => total + amount, 0);

/**
 * Día en que se cumplen `months` desde `date`: el mismo día del mes o, si ese mes no lo tiene, su último día.
 * Se cuenta siempre desde `date`, así un mes corto no corre el día de los siguientes.
 */
function dayWhenDue(date: Date, months: number): string {
  const due = new Date(date);
  // El día 0 del mes siguiente es el último del mes buscado.
  due.setUTCMonth(date.getUTCMonth() + months + 1, 0);
  due.setUTCDate(Math.min(date.getUTCDate(), due.getUTCDate()));
  return dayOf(due);
}

/** Paga primero los intereses, luego el capital más antiguo; lo que sobre queda a favor. */
function applyPayment(account: Account, amount: number): void {
  const toInterest = Math.min(amount, account.interestDue);
  account.interestDue -= toInterest;
  let remainder = amount - toInterest;
  for (const tranche of account.tranches) {
    const toCapital = Math.min(remainder, tranche.capital);
    tranche.capital -= toCapital;
    remainder -= toCapital;
  }
  account.credit += remainder;
}

/** El préstamo llega (descontando lo que haya a favor) y genera interés cada mes que cumple hasta `today`. */
function loanSteps(account: Account, loan: DebtEntry, rate: number, today: string): Step[] {
  const tranche = { capital: 0 };
  const receive = () => {
    const covered = Math.min(account.credit, loan.amount);
    account.credit -= covered;
    tranche.capital = loan.amount - covered;
    account.tranches.push(tranche);
  };
  const chargeMonth = () => {
    const interest = tranche.capital * rate;
    account.interestDue += interest;
    account.interest += interest;
  };

  const steps: Step[] = [{ day: dayOf(loan.date), turn: Turn.LOAN, apply: receive }];
  for (let months = 1; dayWhenDue(loan.date, months) <= today; months++) {
    steps.push({ day: dayWhenDue(loan.date, months), turn: Turn.INTEREST, apply: chargeMonth });
  }
  return steps;
}

/**
 * Tasa mensual simple por meses cumplidos sobre el capital pendiente. Se recorren en orden de fecha los préstamos,
 * los meses cumplidos y los abonos; los de fecha futura también cuentan, pero no hay interés después de `today`.
 */
function interestByRate({ interestValue, loans, payments }: DebtToCalculate, today: string): number {
  const account: Account = { tranches: [], interestDue: 0, credit: 0, interest: 0 };
  const steps = [
    ...loans.flatMap((loan) => loanSteps(account, loan, interestValue, today)),
    ...payments.map(({ amount, date }) => ({
      day: dayOf(date),
      turn: Turn.PAYMENT,
      apply: () => applyPayment(account, amount),
    })),
  ];
  steps.sort((a, b) => a.day.localeCompare(b.day) || a.turn - b.turn);
  for (const step of steps) step.apply();
  return account.interest;
}

function calculateInterest(debt: DebtToCalculate, today: string): number {
  if (debt.interestType === InterestType.RATE) return interestByRate(debt, today);
  // El monto fijo se debe completo desde que existe la deuda.
  return debt.interestType === InterestType.FIXED_AMOUNT ? debt.interestValue : 0;
}

/**
 * Prestado, intereses, abonado y saldo de una deuda al día `today` (`YYYY-MM-DD`) (RF-36, RF-38). Función pura que sale
 * solo de los movimientos: no mira `settled` y el orden en que llegan no importa.
 */
export function calculateDebtBalance(debt: DebtToCalculate, today: string): DebtBalance {
  const borrowed = sum(debt.loans);
  const paid = sum(debt.payments);
  const interest = calculateInterest(debt, today);
  return { borrowed, interest, paid, balance: borrowed + interest - paid };
}
