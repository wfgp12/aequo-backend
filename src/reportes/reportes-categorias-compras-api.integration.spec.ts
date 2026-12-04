import { usarEntornoCompras } from '../../test/tarjetas/arnes-compras.js';

/**
 * Compras con tarjeta en el gasto por categoría, registradas y cambiadas por la API de tarjetas (paquete 3.1.5,
 * CA-RF18-30): el reporte `GET /reportes/categorias` se calcula al consultar, así que cada `POST`, `PATCH` y `DELETE` de
 * `/tarjetas/:tarjetaId/compras` se refleja de inmediato. Usa el arnés de las compras (esquemas reales y módulos de
 * tarjetas, categorías, transacciones y reportes).
 */
describe('Gasto por categoría y compras registradas por la API (integración)', () => {
  const entorno = usarEntornoCompras();

  const octubre = async () => {
    const { status, body } = await entorno.categoriasReporte('mes=2026-10');
    expect(status).toBe(200);
    return { total: body.total as number, entradas: body.categorias.map((c: any) => [c.nombre, c.total]) };
  };

  it('CA-RF18-30 los cambios en las compras se reflejan al consultar', async () => {
    const visa = await entorno.sembrarTarjeta();
    const salud = await entorno.sembrarCategoria('Salud', 'EGRESO', null);
    const transporte = await entorno.sembrarCategoria('Transporte', 'EGRESO', null);
    const cuerpo = (cambios: Record<string, unknown>) =>
      entorno.compraBase({ fecha: '2026-10-10', primerPago: '2026-11', ...cambios });

    const primera = await entorno.crearCompra(visa, cuerpo({ descripcion: 'Arriendo', categoriaId: entorno.hogar.id, valor: 45_000 }));
    expect(primera.status).toBe(201);
    expect(await octubre()).toEqual({ total: 45_000, entradas: [['Hogar', 45_000]] });

    const segunda = await entorno.crearCompra(visa, cuerpo({ descripcion: 'Droguería', categoriaId: salud.id, valor: 5_000 }));
    expect(segunda.status).toBe(201);
    expect(await octubre()).toEqual({
      total: 50_000,
      entradas: [
        ['Hogar', 45_000],
        ['Salud', 5_000],
      ],
    });

    const cambioDeCategoria = await entorno.editarCompra(visa, primera.body.id, { categoriaId: transporte.id });
    expect(cambioDeCategoria.status).toBe(200);
    expect(await octubre()).toEqual({
      total: 50_000,
      entradas: [
        ['Transporte', 45_000],
        ['Salud', 5_000],
      ],
    });

    const cambioDeValor = await entorno.editarCompra(visa, segunda.body.id, { valor: 8_000 });
    expect(cambioDeValor.status).toBe(200);
    expect(await octubre()).toEqual({
      total: 53_000,
      entradas: [
        ['Transporte', 45_000],
        ['Salud', 8_000],
      ],
    });

    const eliminada = await entorno.eliminarCompra(visa, segunda.body.id);
    expect(eliminada.status).toBe(204);
    expect(await octubre()).toEqual({ total: 45_000, entradas: [['Transporte', 45_000]] });
  });
});
