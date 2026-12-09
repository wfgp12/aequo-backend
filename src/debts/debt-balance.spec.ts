import { calculateDebtBalance } from './debt-balance.js';

// Paquete 6.1.3 (RF-36, RF-38): intereses y saldo de una deuda. Los casos son los de la tabla de
// criterios/06-deudas.md, con su mismo nombre (S1, T1…). Nada se redondea (RNF-11).

type Kind = 'NO_INTEREST' | 'RATE' | 'FIXED_AMOUNT';
/** `[amount, date YYYY-MM-DD]`. */
type Entry = [number, string];

interface Case {
  name: string;
  type: Kind;
  value: number;
  loans: Entry[];
  payments: Entry[];
  today: string;
  /** `[borrowed, interest, paid, balance]`. */
  expected: [number, number, number, number];
}

const testCase = (
  name: string,
  [type, value]: [Kind, number],
  loans: Entry[],
  payments: Entry[],
  today: string,
  ...expected: Case['expected']
): Case => ({ name, type, value, loans, payments, today, expected });

const NONE: [Kind, number] = ['NO_INTEREST', 0];
const FIXED: [Kind, number] = ['FIXED_AMOUNT', 150000];
const RATE: [Kind, number] = ['RATE', 0.02];
const MILLION: Entry[] = [[1000000, '2026-01-10']];
const onDate = (date: string, amount = 1000000): Entry[] => [[amount, date]];

const NO_INTEREST_CASES = [
  testCase('S1', NONE, onDate('2026-01-10', 500000), [], '2026-11-27', 500000, 0, 0, 500000),
  testCase(
    'S2',
    NONE,
    [
      [500000, '2026-01-10'],
      [200000, '2026-02-25'],
    ],
    [[150000, '2026-03-10']],
    '2026-11-27',
    700000,
    0,
    150000,
    550000,
  ),
];

const FIXED_CASES = [
  testCase('F1', FIXED, onDate('2026-11-27'), [], '2026-11-27', 1000000, 150000, 0, 1150000),
  testCase(
    'F2',
    FIXED,
    [...MILLION, [500000, '2026-02-25']],
    [[400000, '2026-03-10']],
    '2026-11-27',
    1500000,
    150000,
    400000,
    1250000,
  ),
  testCase(
    'F3',
    ['FIXED_AMOUNT', 150000.5],
    onDate('2026-01-10', 1254700.55),
    [],
    '2026-11-27',
    1254700.55,
    150000.5,
    0,
    1404701.05,
  ),
];

const FULL_MONTHS = [
  testCase('T1', RATE, MILLION, [], '2026-01-10', 1000000, 0, 0, 1000000),
  testCase('T2', RATE, MILLION, [], '2026-02-09', 1000000, 0, 0, 1000000),
  testCase('T3', RATE, MILLION, [], '2026-02-10', 1000000, 20000, 0, 1020000),
  testCase('T4', RATE, MILLION, [], '2026-04-10', 1000000, 60000, 0, 1060000),
  testCase('T5', RATE, MILLION, [], '2027-01-10', 1000000, 240000, 0, 1240000),
  testCase('T6', RATE, onDate('2026-01-15', 1254700), [], '2027-01-15', 1254700, 301128, 0, 1555828),
  testCase('T7', ['RATE', 0.015], onDate('2026-01-15', 333333), [], '2026-04-15', 333333, 14999.985, 0, 348332.985),
];

const MONTH_END = [
  testCase('C1 víspera', RATE, onDate('2026-01-31'), [], '2026-02-27', 1000000, 0, 0, 1000000),
  testCase('C1 último día', RATE, onDate('2026-01-31'), [], '2026-02-28', 1000000, 20000, 0, 1020000),
  testCase('C2 30 de marzo', RATE, onDate('2026-01-31'), [], '2026-03-30', 1000000, 20000, 0, 1020000),
  testCase('C2 31 de marzo', RATE, onDate('2026-01-31'), [], '2026-03-31', 1000000, 40000, 0, 1040000),
  testCase('C2 30 de abril', RATE, onDate('2026-01-31'), [], '2026-04-30', 1000000, 60000, 0, 1060000),
  testCase('C3 bisiesto, víspera', RATE, onDate('2028-01-31'), [], '2028-02-28', 1000000, 0, 0, 1000000),
  testCase('C3 bisiesto, 29 de febrero', RATE, onDate('2028-01-31'), [], '2028-02-29', 1000000, 20000, 0, 1020000),
  testCase('C4 víspera', RATE, onDate('2026-02-28'), [], '2026-03-27', 1000000, 0, 0, 1000000),
  testCase('C4 28 de marzo', RATE, onDate('2026-02-28'), [], '2026-03-28', 1000000, 20000, 0, 1020000),
  testCase('C5 cambio de año', RATE, onDate('2026-11-30'), [], '2027-02-28', 1000000, 60000, 0, 1060000),
  testCase('C6 desde un 29 de febrero', RATE, onDate('2028-02-29'), [], '2029-02-28', 1000000, 240000, 0, 1240000),
];

const TWO_DATES: Entry[] = [...MILLION, [500000, '2026-02-25']];
const TWO_IN_JANUARY: Entry[] = [...MILLION, [500000, '2026-01-25']];

const EACH_FROM_ITS_DATE = [testCase('M1', RATE, TWO_DATES, [], '2026-04-10', 1500000, 70000, 0, 1570000)];

const WITH_PAYMENTS = [
  testCase('A1', RATE, MILLION, onDate('2026-02-10', 520000), '2026-03-10', 1000000, 30000, 520000, 510000),
  testCase('A2', RATE, MILLION, onDate('2026-02-10', 520000), '2026-08-10', 1000000, 80000, 520000, 560000),
  testCase('A3', RATE, MILLION, onDate('2026-02-10', 10000), '2026-03-10', 1000000, 40000, 10000, 1030000),
  testCase('A4', RATE, MILLION, onDate('2026-01-25', 500000), '2026-02-10', 1000000, 10000, 500000, 510000),
  testCase('A5', RATE, MILLION, onDate('2026-01-25'), '2026-07-10', 1000000, 0, 1000000, 0),
  testCase('A6', RATE, MILLION, onDate('2026-02-10', 1020000), '2026-07-10', 1000000, 20000, 1020000, 0),
  testCase('A7', RATE, TWO_IN_JANUARY, onDate('2026-01-28', 500000), '2026-03-10', 1500000, 30000, 500000, 1030000),
  testCase('A8', RATE, TWO_DATES, onDate('2026-04-10', 1230000), '2026-05-10', 1500000, 76800, 1230000, 346800),
];

const OVERPAID = [
  testCase('E1', NONE, onDate('2026-01-10', 500000), onDate('2026-02-10', 600000), '2026-11-27', 500000, 0, 600000, -100000),
  testCase('E2', RATE, MILLION, onDate('2026-02-10', 1100000), '2026-06-10', 1000000, 20000, 1100000, -80000),
  testCase(
    'E3',
    RATE,
    [...MILLION, [200000, '2026-03-05']],
    onDate('2026-02-10', 1100000),
    '2026-04-05',
    1200000,
    22400,
    1100000,
    122400,
  ),
];

const FUTURE_DATES = [
  testCase('V1', RATE, onDate('2026-12-15'), [], '2026-11-27', 1000000, 0, 0, 1000000),
  testCase('V2', RATE, MILLION, onDate('2026-12-01', 100000), '2026-11-27', 1000000, 200000, 100000, 1100000),
];

const ALL = [
  ...NO_INTEREST_CASES,
  ...FIXED_CASES,
  ...FULL_MONTHS,
  ...MONTH_END,
  ...EACH_FROM_ITS_DATE,
  ...WITH_PAYMENTS,
  ...OVERPAID,
  ...FUTURE_DATES,
];

const entries = (list: Entry[], time = '00:00:00.000') =>
  list.map(([amount, date]) => ({ amount, date: new Date(`${date}T${time}Z`) }));

const calculate = ({ type, value, loans, payments, today }: Case) =>
  calculateDebtBalance(
    { interestType: type, interestValue: value, loans: entries(loans), payments: entries(payments) },
    today,
  );

/** Con `toBeCloseTo` ni la coma flotante ni un `-0` dan falsos fallos. */
function check(result: ReturnType<typeof calculateDebtBalance>, [borrowed, interest, paid, balance]: number[]) {
  expect(result.borrowed, 'borrowed').toBeCloseTo(borrowed, 6);
  expect(result.interest, 'interest').toBeCloseTo(interest, 6);
  expect(result.paid, 'paid').toBeCloseTo(paid, 6);
  expect(result.balance, 'balance').toBeCloseTo(balance, 6);
}

const verify = (title: string, cases: Case[]) =>
  it.each(cases)(`${title}: $name`, (c) => check(calculate(c), c.expected));

describe('calculateDebtBalance', () => {
  verify('CA-RF36-15 sin intereses no hay interés, pase el tiempo que pase', NO_INTEREST_CASES);
  verify('CA-RF36-16 el monto fijo se cobra una sola vez y completo', FIXED_CASES);
  verify('CA-RF36-17 tasa mensual simple por meses cumplidos, sin redondear', FULL_MONTHS);
  verify('CA-RF36-18 fin de mes, bisiestos y cambio de año', MONTH_END);
  verify('CA-RF36-19 cada préstamo corre desde su fecha', EACH_FROM_ITS_DATE);
  verify('CA-RF36-20 el abono paga intereses y luego el capital más antiguo', WITH_PAYMENTS);
  verify('CA-RF38-02 lo abonado de más deja saldo a favor y reduce un préstamo posterior', OVERPAID);
  verify('CA-RF38-03 lo registrado con fecha futura cuenta; el interés llega hasta hoy', FUTURE_DATES);

  it.each(ALL)('CA-RF38-01 el saldo es prestado más intereses menos abonado: $name', (c) => {
    const sum = (list: Entry[]) => list.reduce((total, [amount]) => total + amount, 0);

    const { borrowed, interest, paid, balance } = calculate(c);

    expect(borrowed).toBeCloseTo(sum(c.loans), 6);
    expect(paid).toBeCloseTo(sum(c.payments), 6);
    expect(balance).toBeCloseTo(borrowed + interest - paid, 6);
  });

  // A7 y A8 tienen dos préstamos: el orden de llegada no puede decidir cuál se paga primero.
  it.each([
    ...WITH_PAYMENTS.filter((c) => c.loans.length > 1),
    testCase(
      'A1 más otro abono posterior',
      RATE,
      MILLION,
      [
        [520000, '2026-02-10'],
        [510000, '2026-03-10'],
      ],
      '2026-04-10',
      1000000,
      30000,
      1030000,
      0,
    ),
  ])('CA-RF38-01 el orden en que llegan préstamos y abonos no cambia nada: $name', (c) => {
    const reversed = { ...c, loans: [...c.loans].reverse(), payments: [...c.payments].reverse() };

    check(calculate(reversed), c.expected);
  });

  it('CA-RF38-01 el día de cada fecha es el de UTC, tenga la hora que tenga', () => {
    // A1 con horas: préstamo a última hora del 10 de enero y abono a primera hora del 10 de febrero.
    const debt = {
      interestType: 'RATE' as const,
      interestValue: 0.02,
      loans: entries(MILLION, '23:59:59.999'),
      payments: entries(onDate('2026-02-10', 520000), '00:00:00.001'),
    };

    check(calculateDebtBalance(debt, '2026-03-10'), [1000000, 30000, 520000, 510000]);
  });
});
