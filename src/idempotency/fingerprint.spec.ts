import { createHash } from 'node:crypto';
import { computeFingerprint } from './fingerprint.js';

const body = { type: 'EXPENSE', amount: 45000, date: '2026-10-20', categoryId: 'abc', paymentMethod: 'CASH' };

describe('computeFingerprint', () => {
  it('es la misma para la misma petición', () => {
    expect(computeFingerprint('POST', '/transactions', body)).toBe(computeFingerprint('POST', '/transactions', { ...body }));
  });

  it('no depende del orden de los campos del cuerpo, tampoco en objetos anidados', () => {
    const reordered = { paymentMethod: 'CASH', categoryId: 'abc', date: '2026-10-20', amount: 45000, type: 'EXPENSE' };

    expect(computeFingerprint('POST', '/x', reordered)).toBe(computeFingerprint('POST', '/x', body));
    expect(computeFingerprint('POST', '/x', { a: { b: 1, c: 2 } })).toBe(computeFingerprint('POST', '/x', { a: { c: 2, b: 1 } }));
  });

  it('ignora los campos undefined, que JSON tampoco envía', () => {
    expect(computeFingerprint('POST', '/x', { ...body, description: undefined })).toBe(computeFingerprint('POST', '/x', body));
  });

  it('no distingue mayúsculas en el método', () => {
    expect(computeFingerprint('post', '/x', body)).toBe(computeFingerprint('POST', '/x', body));
  });

  it.each([
    ['otro monto', 'POST', '/transactions', { ...body, amount: 45001 }],
    ['otro campo', 'POST', '/transactions', { ...body, description: 'x' }],
    ['otra ruta', 'POST', '/categories', body],
    ['otro método', 'PATCH', '/transactions', body],
  ])('cambia con %s', (_case, method, path, otherBody) => {
    expect(computeFingerprint(method, path, otherBody)).not.toBe(computeFingerprint('POST', '/transactions', body));
  });

  it('distingue el orden de los elementos de una lista y los tipos (1 no es "1")', () => {
    expect(computeFingerprint('POST', '/x', { l: [1, 2] })).not.toBe(computeFingerprint('POST', '/x', { l: [2, 1] }));
    expect(computeFingerprint('POST', '/x', { n: 1 })).not.toBe(computeFingerprint('POST', '/x', { n: '1' }));
  });

  it('un cuerpo ausente equivale a un objeto vacío', () => {
    expect(computeFingerprint('POST', '/x', undefined)).toBe(computeFingerprint('POST', '/x', {}));
  });

  it('es un hash hexadecimal de 64 caracteres', () => {
    expect(computeFingerprint('POST', '/x', body)).toMatch(/^[0-9a-f]{64}$/);
  });
});

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

const permutations = <T>(items: T[]): T[][] =>
  items.length <= 1
    ? [items]
    : items.flatMap((item, i) =>
        permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
      );

// Las huellas ya guardadas se comparan con las que se calculen tras un despliegue: el formato no puede cambiar en silencio.
describe('formato de la huella', () => {
  it('CA-RF06-27 es el SHA-256 de "METODO RUTA", un salto de línea y el cuerpo en JSON canónico', () => {
    expect(computeFingerprint('POST', '/transactions', undefined)).toBe(sha256('POST /transactions\n{}'));
    expect(computeFingerprint('post', '/transactions', { type: 'EXPENSE', amount: 45000 })).toBe(
      sha256('POST /transactions\n{"amount":45000,"type":"EXPENSE"}'),
    );
  });

  it('CA-RF06-28 ordena las claves por código de carácter, con el mismo resultado para cualquier orden de llegada', () => {
    const fields: [string, number][] = [
      ['a', 1],
      ['b', 2],
      ['c', 3],
      ['d', 4],
    ];

    for (const order of permutations(fields)) {
      expect(computeFingerprint('POST', '/x', Object.fromEntries(order))).toBe(
        sha256('POST /x\n{"a":1,"b":2,"c":3,"d":4}'),
      );
    }
    expect(computeFingerprint('POST', '/x', { a: 1, B: 2 })).toBe(sha256('POST /x\n{"B":2,"a":1}'));
  });

  it('CA-RF06-29 serializa nulos, primitivos y listas como JSON, y un undefined dentro de una lista como null', () => {
    expect(
      computeFingerprint('POST', '/x', { a: null, b: 'x', c: true, l: [1, { z: 1, y: 2 }, 'x'] }),
    ).toBe(sha256('POST /x\n{"a":null,"b":"x","c":true,"l":[1,{"y":2,"z":1},"x"]}'));
    expect(computeFingerprint('POST', '/x', { l: [1, undefined] })).toBe(sha256('POST /x\n{"l":[1,null]}'));
  });
});
