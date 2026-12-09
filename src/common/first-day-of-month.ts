/**
 * Lleva la fecha al día 1 de su mes a las 00:00 UTC. Lo que no sea una fecha válida se devuelve intacto
 * para que Mongoose falle la conversión solo en el campo que lo use (setter de esquemas).
 */
export function firstDayOfMonth(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  const date = new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return value;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}
