/**
 * Constantes y ayudas comunes a los arneses de las pruebas de integración (ahorro, tarjetas…). Vive en test/ (no es producción).
 */

export const USER_ID = '665f1c2e9b1d4a0012ab34cd';
export const OTHER_USER_ID = '665f1c2e9b1d4a0012ab34ff';
export const TEST_JWT_SECRET = 'secreto-solo-para-pruebas';

/** `true` si algún texto de `message` (arreglo de problemas de validación) empieza por el campo. */
export const messageStartsWithField = (body: { message?: unknown }, field: string): boolean =>
  Array.isArray(body.message) &&
  body.message.some((message) => typeof message === 'string' && message.startsWith(field));

/** `true` si algún texto de `message` menciona el campo (para los campos que el ValidationPipe rechaza por sobrantes). */
export const messageMentionsField = (body: { message?: unknown }, field: string): boolean =>
  Array.isArray(body.message) && body.message.some((message) => typeof message === 'string' && message.includes(field));
