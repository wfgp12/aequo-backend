import { dia, USUARIO_ID, usarEntornoCompras } from '../../test/tarjetas/arnes-compras.js';

/**
 * GET /ahorro/recomendaciones y las compras registradas por la API de tarjetas (paquete 3.1.5, CA-RF46-74): las
 * recomendaciones se calculan al consultar, así que registrar o eliminar una compra con tarjeta se refleja de inmediato.
 * Usa el arnés de las compras con el módulo de ahorro (`usarEntornoCompras({ conAhorro: true })`).
 */
describe('Recomendaciones de ahorro y compras registradas por la API (RF-46, integración)', () => {
  const entorno = usarEntornoCompras({ conAhorro: true });

  const consultar = async () => {
    const { status, body } = await entorno.recomendaciones('mes=2026-11');
    expect(status).toBe(200);
    return body;
  };
  const codigos = (body: { recomendaciones: Array<{ codigo: string }> }) => body.recomendaciones.map((r) => r.codigo);

  it('CA-RF46-74 registrar o eliminar una compra se refleja de inmediato', async () => {
    const visa = await entorno.sembrarTarjeta();
    const mercado = await entorno.sembrarCategoria('Mercado', 'EGRESO', USUARIO_ID);
    // Mes base simplificado: ingreso propio de 3.000.000 y Mercado de 600.000 en octubre y noviembre; meta de 250.000.
    await entorno.sembrarTransaccion({ tipo: 'INGRESO', monto: 3_000_000, fecha: dia('2026-11-01'), categoriaId: entorno.salario._id });
    await entorno.sembrarTransaccion({ monto: 600_000, fecha: dia('2026-10-10'), categoriaId: mercado._id });
    await entorno.sembrarTransaccion({ monto: 600_000, fecha: dia('2026-11-10'), categoriaId: mercado._id });
    await entorno.sembrarMetaFija(250_000, '2026-11');

    const antes = await consultar();
    const compra = await entorno.crearCompra(
      visa,
      entorno.compraBase({ descripcion: 'Mercado con tarjeta', categoriaId: mercado.id, valor: 500_000, fecha: '2026-11-12' }),
    );
    const conCompra = await consultar();
    const eliminada = await entorno.eliminarCompra(visa, compra.body.id);
    const despues = await consultar();

    expect(codigos(antes)).toEqual(['META_CUBIERTA']);
    expect(compra.status).toBe(201);
    expect(codigos(conCompra)).toEqual(['CATEGORIA_DISPARADA', 'META_CUBIERTA']);
    expect(conCompra.recomendaciones[0].datos).toMatchObject({
      nombre: 'Mercado',
      gastoMes: 1_100_000,
      gastoMesAnterior: 600_000,
      aumento: 500_000,
    });
    expect(eliminada.status).toBe(204);
    expect(codigos(despues)).toEqual(['META_CUBIERTA']);
  });
});
