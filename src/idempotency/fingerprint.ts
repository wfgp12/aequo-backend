import { createHash } from 'node:crypto';

/** JSON con las claves ordenadas, para que el mismo contenido dé siempre el mismo texto sin importar el orden de los campos. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const fields = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${fields.map(([key, v]) => `${JSON.stringify(key)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Huella de una petición: método, ruta y cuerpo. Sirve para saber si una clave de idempotencia que se repite
 * corresponde a la MISMA petición (se reenvía el resultado) o a otra distinta (se rechaza).
 */
export function computeFingerprint(method: string, path: string, body: unknown): string {
  return createHash('sha256').update(`${method.toUpperCase()} ${path}\n${canonical(body ?? {})}`).digest('hex');
}
