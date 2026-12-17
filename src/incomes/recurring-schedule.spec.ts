import { dueMonths, effectiveDate, firstMonth } from './recurring-schedule.js';

// Paquete 7.2.1 (RF-44): la lógica pura del calendario de un ingreso recurrente. Los meses son `YYYY-MM` y los días
// `YYYY-MM-DD`; «hoy» ya viene en la zona horaria del usuario.
describe('Calendario de ingresos recurrentes', () => {
  describe('effectiveDate: el día efectivo de un mes', () => {
    it.each([
      ['2026-12', 15, '2026-12-15'],
      ['2026-12', 1, '2026-12-01'],
      ['2026-12', 31, '2026-12-31'],
      ['2027-01', 31, '2027-01-31'],
      ['2027-02', 28, '2027-02-28'],
      ['2027-02', 29, '2027-02-28'],
      ['2027-02', 30, '2027-02-28'],
      ['2027-02', 31, '2027-02-28'],
      ['2027-03', 31, '2027-03-31'],
      ['2027-04', 31, '2027-04-30'],
      ['2027-04', 30, '2027-04-30'],
      ['2027-04', 29, '2027-04-29'],
      ['2028-02', 29, '2028-02-29'],
      ['2028-02', 30, '2028-02-29'],
      ['2028-02', 31, '2028-02-29'],
      ['2100-02', 29, '2100-02-28'],
      ['2000-02', 29, '2000-02-29'],
    ])('CA-RF44-16 el mes %s con día %i cae el %s', (month, dayOfMonth, expected) => {
      expect(effectiveDate(month, dayOfMonth)).toBe(expected);
    });
  });

  describe('firstMonth: el mes de inicio (D45)', () => {
    it.each([
      ['antes de su día', '2026-12-10', 15, '2026-12'],
      ['el mismo día', '2026-12-15', 15, '2026-12'],
      ['después de su día', '2026-12-16', 15, '2027-01'],
      ['el primer día del mes con día 1', '2026-12-01', 1, '2026-12'],
      ['el segundo día del mes con día 1', '2026-12-02', 1, '2027-01'],
      ['el último día del mes con día 31', '2026-12-31', 31, '2026-12'],
      ['con día 31 el 28 de febrero (su día efectivo es hoy)', '2027-02-28', 31, '2027-02'],
      ['con día 31 el 27 de febrero', '2027-02-27', 31, '2027-02'],
      ['con día 31 el 30 de abril (su día efectivo es hoy)', '2027-04-30', 31, '2027-04'],
      ['con día 30 el 29 de febrero de un año bisiesto', '2028-02-29', 30, '2028-02'],
      ['con día 28 el 29 de febrero de un año bisiesto', '2028-02-29', 28, '2028-03'],
      ['pasa de diciembre a enero del año siguiente', '2026-12-20', 15, '2027-01'],
      ['un día después de un 31 en mes de 31 días', '2027-01-01', 31, '2027-01'],
    ])('CA-RF44-23 %s', (_case, today, dayOfMonth, expected) => {
      expect(firstMonth(today, dayOfMonth)).toBe(expected);
    });
  });

  describe('dueMonths: los meses vencidos (D44, D46)', () => {
    it('CA-RF44-15 devuelve todos los meses desde el inicio hasta hoy, en orden', () => {
      expect(dueMonths('2026-12', 15, '2027-03-15')).toEqual(['2026-12', '2027-01', '2027-02', '2027-03']);
    });

    it('CA-RF44-15 el mes en curso no cuenta mientras no llegue su día', () => {
      expect(dueMonths('2026-12', 15, '2027-03-14')).toEqual(['2026-12', '2027-01', '2027-02']);
    });

    it('CA-RF44-11 el día de hoy cuenta si es el día efectivo', () => {
      expect(dueMonths('2026-12', 15, '2026-12-15')).toEqual(['2026-12']);
      expect(dueMonths('2026-12', 15, '2026-12-14')).toEqual([]);
    });

    it('CA-RF44-10 sin meses vencidos mientras el inicio sea posterior a hoy', () => {
      expect(dueMonths('2027-01', 15, '2026-12-31')).toEqual([]);
      expect(dueMonths('2027-01', 15, '2027-01-14')).toEqual([]);
    });

    it('CA-RF44-17 cruza el cambio de año', () => {
      expect(dueMonths('2026-11', 15, '2027-01-15')).toEqual(['2026-11', '2026-12', '2027-01']);
    });

    it('CA-RF44-16 con día 31 cuenta un mes corto en su último día', () => {
      expect(dueMonths('2027-01', 31, '2027-04-30')).toEqual(['2027-01', '2027-02', '2027-03', '2027-04']);
      expect(dueMonths('2027-01', 31, '2027-02-27')).toEqual(['2027-01']);
      expect(dueMonths('2027-01', 31, '2027-02-28')).toEqual(['2027-01', '2027-02']);
    });

    it('CA-RF44-16 con día 29, 30 o 31 en febrero de un año bisiesto el día efectivo es el 29', () => {
      for (const dayOfMonth of [29, 30, 31]) {
        expect(dueMonths('2028-02', dayOfMonth, '2028-02-28')).toEqual([]);
        expect(dueMonths('2028-02', dayOfMonth, '2028-02-29')).toEqual(['2028-02']);
      }
    });

    it('CA-RF44-15 una racha larga no se salta ni repite ningún mes', () => {
      const months = dueMonths('2024-11', 10, '2027-02-10');

      expect(months).toHaveLength(28);
      expect(months[0]).toBe('2024-11');
      expect(months.at(-1)).toBe('2027-02');
      expect(new Set(months).size).toBe(months.length);
      expect(months).toEqual([...months].sort());
    });
  });
});
