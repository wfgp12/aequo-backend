/** El mes se guarda siempre como el día 1 a medianoche UTC; llega como `YYYY-MM` o `YYYY-MM-DD`. */
export const toPeriod = (text: string) => new Date(`${text.slice(0, 7)}-01T00:00:00.000Z`);

/** El mes como lo ve el cliente: `YYYY-MM`. */
export const periodText = (period: Date) => period.toISOString().slice(0, 7);
