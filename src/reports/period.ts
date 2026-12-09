import { BadRequestException } from '@nestjs/common';
import type { PeriodQueryDto } from './dto/period-query.dto.js';

export interface Period {
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Primer y último día del mes; el día 0 del mes siguiente es el último de este (cubre febrero y bisiestos). */
function monthRange(year: number, month: number): Period {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${year}-${pad(month)}-01`,
    to: `${year}-${pad(month)}-${pad(last)}`,
  };
}

/** Año y mes calendario de `instant` en la zona horaria IANA dada (sigue el horario de verano). */
function monthInZone(
  instant: Date,
  zone: string,
): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(instant);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  return { year: value('year'), month: value('month') };
}

/**
 * El periodo que pide la consulta: un mes (`month`), un rango (`from` + `to`) o, sin parámetros, el mes de `today`
 * visto desde `zone` (UTC si no se indica); la zona solo influye en este último caso.
 */
export function resolvePeriod(
  { month, from, to }: PeriodQueryDto,
  today: Date,
  zone = 'UTC',
): Period {
  if (month && (from || to)) {
    throw new BadRequestException([
      'month no se puede combinar con from ni to: elige un mes o un rango',
    ]);
  }
  if (Boolean(from) !== Boolean(to)) {
    throw new BadRequestException(['from y to deben enviarse juntos']);
  }
  if (from && to) {
    if (from > to)
      throw new BadRequestException(['from no puede ser posterior a to']);
    return { from, to };
  }
  if (month) {
    const [year, number] = month.split('-').map(Number);
    return monthRange(year, number);
  }
  const current = monthInZone(today, zone);
  return monthRange(current.year, current.month);
}
