import { cerca, type Doc, OTRO_USUARIO_ID, usarEntornoEvolucion } from '../../test/reportes/arnes-evolucion.js';

/**
 * Compras con tarjeta en la comparación entre periodos (paquete 3.1.5, decisión F1 (R)): `GET /reportes/comparacion`.
 * `tipo=categoria` suma las compras por su categoría y cuenta como «mes con movimientos» un mes que solo tiene compras;
 * `balance`, `ingresos-egresos`, `GET /reportes/evolucion` y `GET /reportes/periodo` no cambian (una compra no es una
 * transacción: el balance lo afecta el pago de la tarjeta, ADR-014). Criterios en `criterios/03-reportes.md`, paquete 3.1.5
 * (CA-RF16-07 modificado, CA-RF16-09 a 18, CA-RF15-17 a 20, CA-RF19-18 y CA-RF20-13). Los «datos base» son los de
 * `criterios/03-reportes-comparacion-evolucion.md`.
 */
describe('Compras con tarjeta en reportes por meses (integración: guard de sesión real y MongoDB simulado)', () => {
  const entorno = usarEntornoEvolucion();

  const meses = (body: Doc) => body.periodos.map((p: Doc) => p.periodo);
  const entradas = (periodo: Doc) => periodo.categorias.map((c: Doc) => [c.nombre, c.total, c.porcentaje]);
  const empiezaPor = (body: Doc, texto: string) => body.message.some((m: string) => m.startsWith(texto));

  describe('RF-16 tipo categoria con compras', () => {
    it('CA-RF16-09 tipo=categoria incluye las compras de cada mes y no cuenta los avances', async () => {
      entorno.sembrarDatosBase();
      await entorno.compra('2026-09-12', 100_000, entorno.alimentacion);
      await entorno.compra('2026-10-20', 1_254_700, entorno.hogar);
      await entorno.avance('2026-07-03', 500_000);

      const { status, body } = await entorno.comparacion('tipo=categoria');

      expect(status).toBe(200);
      expect(meses(body)).toEqual(['2026-07', '2026-09', '2026-10']);
      const [julio, septiembre, octubre] = body.periodos;
      expect(julio.total).toBe(1_000_000);
      expect(entradas(julio)).toEqual([['Hogar', 1_000_000, 100]]);
      expect(septiembre.total).toBe(1_000_000);
      expect(entradas(septiembre)).toEqual([
        ['Alimentación', 700_000, 70],
        ['Transporte', 300_000, 30],
      ]);
      expect(octubre.total).toBe(2_509_400);
      expect(entradas(octubre)).toEqual([
        ['Alimentación', 1_254_700, 50],
        ['Hogar', 1_254_700, 50],
      ]);
    });

    it('CA-RF16-10 las cifras de cada mes coinciden con GET /reportes/categorias del mes', async () => {
      entorno.sembrarDatosBase();
      await entorno.compra('2026-09-12', 100_000, entorno.alimentacion);
      await entorno.compra('2026-10-20', 1_254_700, entorno.hogar);
      await entorno.avance('2026-07-03', 500_000);

      const comparacion = await entorno.comparacion('tipo=categoria');

      expect(meses(comparacion.body)).toEqual(['2026-07', '2026-09', '2026-10']);
      for (const [i, mes] of ['2026-07', '2026-09', '2026-10'].entries()) {
        const reporte = (await entorno.reporteCategorias(`mes=${mes}`)).body;
        const del = comparacion.body.periodos[i];

        cerca(del.total, reporte.total);
        expect(del.categorias.map((c: Doc) => [c.categoriaId, c.nombre])).toEqual(
          reporte.categorias.map((c: Doc) => [c.categoriaId, c.nombre]),
        );
        for (const [j, c] of del.categorias.entries()) {
          cerca(c.total, reporte.categorias[j].total);
          cerca(c.porcentaje, reporte.categorias[j].porcentaje);
        }
      }
      // Con compras, el total por categoría de octubre ya no es el `egresos` del resumen.
      expect(comparacion.body.periodos[2].total).toBeGreaterThan((await entorno.periodo('mes=2026-10')).body.egresos);
    });

    it('CA-RF16-12 un mes cuyo único movimiento es un avance aparece vacío, sin la categoría de respaldo', async () => {
      entorno.ingreso('2026-10-05', 100_000);
      await entorno.avance('2026-11-05', 500_000);

      const { status, body } = await entorno.comparacion('tipo=categoria');

      expect(status).toBe(200);
      expect(body.periodos).toEqual([
        { periodo: '2026-10', total: 0, categorias: [] },
        { periodo: '2026-11', total: 0, categorias: [] },
      ]);
    });

    it('CA-RF16-13 las compras de otro usuario no crean meses ni cifras', async () => {
      entorno.sembrarDatosBase();
      const personalDelOtro = entorno.categoria('Mascotas', 'EGRESO', OTRO_USUARIO_ID);
      await entorno.compra('2026-05-10', 9_000_000, entorno.hogar, OTRO_USUARIO_ID);
      await entorno.compra('2026-09-10', 7_000_000, personalDelOtro, OTRO_USUARIO_ID);
      await entorno.compra('2026-10-11', 7_000_000, entorno.hogar, OTRO_USUARIO_ID);

      const { status, body } = await entorno.comparacion('tipo=categoria');

      expect(status).toBe(200);
      expect(meses(body)).toEqual(['2026-07', '2026-09', '2026-10']);
      expect(body.desde).toBe('2026-07');
      expect(body.periodos[1].total).toBe(900_000);
      expect(entradas(body.periodos[2])).toEqual([['Alimentación', 1_254_700, 100]]);
    });

    it('CA-RF16-14 una compra con categoría que no se encuentra va a «Sin categoría» en la comparación', async () => {
      await entorno.compra('2026-10-05', 30_000);
      entorno.egreso('2026-10-06', 70_000, undefined, entorno.hogar);

      const { status, body } = await entorno.comparacion('tipo=categoria');

      expect(status).toBe(200);
      expect(body.periodos).toHaveLength(1);
      expect(body.periodos[0].total).toBe(100_000);
      expect(body.periodos[0].categorias.map((c: Doc) => [c.categoriaId, c.nombre, c.total])).toEqual([
        [entorno.hogar._id.toString(), 'Hogar', 70_000],
        [null, 'Sin categoría', 30_000],
      ]);
    });
  });

  describe('RF-15 meses que solo tienen compras (decisión F1 (R))', () => {
    it('CA-RF15-17 un mes que solo tiene compras cuenta como mes con movimientos en tipo=categoria', async () => {
      entorno.sembrarDatosBase();
      await entorno.compra('2026-08-15', 200_000, entorno.hogar);

      const { status, body } = await entorno.comparacion('tipo=categoria');

      expect(status).toBe(200);
      expect(meses(body)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10']);
      expect([body.desde, body.hasta]).toEqual(['2026-07', '2026-10']);
      expect(body.periodos[1].total).toBe(200_000);
      expect(entradas(body.periodos[1])).toEqual([['Hogar', 200_000, 100]]);
    });

    it('CA-RF15-18 los extremos abiertos incluyen los meses con solo compras', async () => {
      entorno.sembrarDatosBase();
      await entorno.compra('2026-06-15', 200_000, entorno.hogar);
      await entorno.compra('2026-12-10', 300_000, entorno.hogar);

      const completo = await entorno.comparacion('tipo=categoria');
      const desdeSeptiembre = await entorno.comparacion('tipo=categoria&desde=2026-09');

      expect(completo.status).toBe(200);
      expect([completo.body.desde, completo.body.hasta]).toEqual(['2026-06', '2026-12']);
      expect(meses(completo.body)).toEqual(['2026-06', '2026-07', '2026-09', '2026-10', '2026-12']);
      expect(desdeSeptiembre.status).toBe(200);
      expect([desdeSeptiembre.body.desde, desdeSeptiembre.body.hasta]).toEqual(['2026-09', '2026-12']);
      expect(meses(desdeSeptiembre.body)).toEqual(['2026-09', '2026-10', '2026-12']);
    });

    it('CA-RF15-19 un usuario con solo compras: categoria las lista y los otros tipos siguen vacíos', async () => {
      await entorno.compra('2026-10-10', 300_000, entorno.hogar);

      const categoria = await entorno.comparacion('tipo=categoria');
      const balance = await entorno.comparacion('tipo=balance');
      const ingresosEgresos = await entorno.comparacion('tipo=ingresos-egresos');

      expect(categoria.status).toBe(200);
      expect([categoria.body.desde, categoria.body.hasta]).toEqual(['2026-10', '2026-10']);
      expect(categoria.body.periodos).toHaveLength(1);
      expect(categoria.body.periodos[0].periodo).toBe('2026-10');
      expect(categoria.body.periodos[0].total).toBe(300_000);
      expect(entradas(categoria.body.periodos[0])).toEqual([['Hogar', 300_000, 100]]);
      expect(balance.body).toEqual({ tipo: 'balance', desde: null, hasta: null, periodos: [] });
      expect(ingresosEgresos.body).toEqual({ tipo: 'ingresos-egresos', desde: null, hasta: null, periodos: [] });
    });

    it('CA-RF16-11 un rango explícito con meses de solo compras', async () => {
      entorno.sembrarDatosBase();
      await entorno.compra('2026-08-15', 200_000, entorno.hogar);

      const agosto = await entorno.comparacion('tipo=categoria&desde=2026-08&hasta=2026-08');
      const octubre = await entorno.comparacion('tipo=categoria&desde=2026-10&hasta=2026-10');

      expect(agosto.status).toBe(200);
      expect(meses(agosto.body)).toEqual(['2026-08']);
      expect(agosto.body.periodos[0].total).toBe(200_000);
      expect(octubre.status).toBe(200);
      expect(meses(octubre.body)).toEqual(['2026-10']);
    });

    it('CA-RF15-20 el tope de 120 meses considera los meses con solo compras', async () => {
      entorno.sembrarDatosBase();
      await entorno.compra('2016-01-15', 1000, entorno.hogar);

      const categoria = await entorno.comparacion('tipo=categoria');
      const balance = await entorno.comparacion('tipo=balance');

      // De 2016-01 a 2026-10 hay 130 meses.
      expect(categoria.status).toBe(400);
      expect(empiezaPor(categoria.body, 'el rango no puede abarcar más de 120 meses')).toBe(true);
      expect(balance.status).toBe(200);
      expect(meses(balance.body)).toEqual(['2026-07', '2026-09', '2026-10']);
    });

    it('CA-RF16-15 los meses se separan por el día calendario también con compras', async () => {
      const fechas = ['2026-08-31', '2026-09-01', '2026-12-31', '2027-01-01', '2028-02-29', '2028-03-01'];
      for (const fecha of fechas) await entorno.compra(fecha, 1000, entorno.hogar);

      const { status, body } = await entorno.comparacion('tipo=categoria');

      expect(status).toBe(200);
      expect(body.periodos.map((p: Doc) => [p.periodo, p.total])).toEqual(
        ['2026-08', '2026-09', '2026-12', '2027-01', '2028-02', '2028-03'].map((periodo) => [periodo, 1000]),
      );
    });

    it('CA-RF16-16 los cambios en las compras se reflejan al consultar', async () => {
      entorno.sembrarDatosBase();
      const antes = await entorno.comparacion('tipo=categoria');

      const compra = await entorno.compra('2026-11-15', 200_000, entorno.hogar);
      const trasCrear = await entorno.comparacion('tipo=categoria');
      await entorno.compras.updateOne({ _id: compra._id }, { $set: { fecha: new Date('2026-10-15T00:00:00.000Z') } });
      const trasMover = await entorno.comparacion('tipo=categoria');
      await entorno.compras.deleteOne({ _id: compra._id });
      const trasEliminar = await entorno.comparacion('tipo=categoria');

      expect(antes.body.hasta).toBe('2026-10');
      expect(trasCrear.body.hasta).toBe('2026-11');
      expect(meses(trasCrear.body)).toEqual(['2026-07', '2026-09', '2026-10', '2026-11']);
      expect(trasMover.body.hasta).toBe('2026-10');
      expect(meses(trasMover.body)).toEqual(['2026-07', '2026-09', '2026-10']);
      cerca(trasMover.body.periodos[2].total, 1_454_700);
      expect(trasEliminar.body).toEqual(antes.body);
    });

    it('CA-RF16-07 (modificado) cambiar el tipo no cambia los meses comparados, salvo los de solo compras en categoria', async () => {
      entorno.sembrarDatosBase();
      entorno.ingreso('2026-12-05', 100_000);
      await entorno.compra('2026-08-15', 200_000, entorno.hogar);

      const [balance, ingresosEgresos, categoria] = await Promise.all(
        ['balance', 'ingresos-egresos', 'categoria'].map((tipo) =>
          entorno.comparacion(`tipo=${tipo}&desde=2026-07&hasta=2026-12`),
        ),
      );

      for (const { status, body } of [balance, ingresosEgresos, categoria]) {
        expect(status).toBe(200);
        expect([body.desde, body.hasta]).toEqual(['2026-07', '2026-12']);
      }
      expect(meses(balance.body)).toEqual(['2026-07', '2026-09', '2026-10', '2026-12']);
      expect(meses(ingresosEgresos.body)).toEqual(meses(balance.body));
      expect(meses(categoria.body)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-12']);
    });
  });

  describe('Regresión: lo que no cambia con compras presentes', () => {
    it('CA-RF16-17 balance e ingresos-egresos no cambian con compras presentes', async () => {
      entorno.sembrarDatosBase();
      await entorno.compra('2026-10-20', 1_254_700, entorno.hogar);
      await entorno.compra('2026-09-12', 100_000, entorno.alimentacion);
      await entorno.compra('2026-08-15', 200_000, entorno.hogar);

      const balance = await entorno.comparacion('tipo=balance');
      const ingresosEgresos = await entorno.comparacion('tipo=ingresos-egresos');

      expect(balance.status).toBe(200);
      expect([balance.body.desde, balance.body.hasta]).toEqual(['2026-07', '2026-10']);
      expect(meses(balance.body)).toEqual(['2026-07', '2026-09', '2026-10']);
      expect(balance.body.periodos[0].balance).toBe(2_000_000);
      cerca(balance.body.periodos[1].balance, 1_780_197.87);
      expect(balance.body.periodos[2].balance).toBe(1_245_300);
      expect(ingresosEgresos.status).toBe(200);
      expect(meses(ingresosEgresos.body)).toEqual(['2026-07', '2026-09', '2026-10']);
      expect(ingresosEgresos.body.periodos.map((p: Doc) => [p.periodo, p.ingresos, p.egresos])).toEqual([
        ['2026-07', 3_000_000, 1_000_000],
        ['2026-09', 3_000_000, 900_000],
        ['2026-10', 2_500_000, 1_254_700],
      ]);
    });

    it('CA-RF16-18 la forma de la comparación no cambia con compras: ningún campo nuevo', async () => {
      entorno.sembrarDatosBase();
      await entorno.compra('2026-10-20', 1_254_700, entorno.hogar);
      await entorno.compra('2026-08-15', 200_000, entorno.hogar);

      const { status, body } = await entorno.comparacion('tipo=categoria');

      expect(status).toBe(200);
      expect(Object.keys(body).sort()).toEqual(['desde', 'hasta', 'periodos', 'tipo']);
      expect(body.periodos).toHaveLength(4);
      for (const periodo of body.periodos) {
        expect(Object.keys(periodo).sort()).toEqual(['categorias', 'periodo', 'total']);
        for (const entrada of periodo.categorias) {
          expect(Object.keys(entrada).sort()).toEqual(['categoriaId', 'nombre', 'porcentaje', 'total']);
        }
      }
      // Y con compras, la distribución de octubre tiene dos entradas (Alimentación del egreso y Hogar de la compra).
      expect(entradas(body.periodos[3])).toEqual([
        ['Alimentación', 1_254_700, 50],
        ['Hogar', 1_254_700, 50],
      ]);
    });

    it('CA-RF19-18 la evolución no cambia con compras presentes', async () => {
      entorno.sembrarDatosBase();
      await entorno.compra('2026-10-20', 1_254_700, entorno.hogar);
      await entorno.compra('2026-08-15', 200_000, entorno.hogar);
      await entorno.compra('2026-12-10', 300_000, entorno.hogar);

      const porDefecto = await entorno.evolucion();
      const ampliada = await entorno.evolucion('desde=2026-05&hasta=2026-11');

      expect(porDefecto.status).toBe(200);
      // La compra de diciembre no extiende la serie; la de agosto no cambia su balance.
      expect([porDefecto.body.desde, porDefecto.body.hasta]).toEqual(['2026-07', '2026-10']);
      expect(porDefecto.body.puntos.map((p: Doc) => p.periodo)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10']);
      expect(porDefecto.body.puntos[0].balance).toBe(2_000_000);
      expect(porDefecto.body.puntos[1].balance).toBe(0);
      cerca(porDefecto.body.puntos[2].balance, 1_780_197.87);
      expect(porDefecto.body.puntos[3].balance).toBe(1_245_300);
      expect(ampliada.status).toBe(200);
      expect(ampliada.body.puntos).toHaveLength(7);
      for (const [i, periodo] of ['2026-05', '2026-06', '2026-08', '2026-11'].entries()) {
        const punto = ampliada.body.puntos.find((p: Doc) => p.periodo === periodo);
        expect(punto, `falta ${periodo} (${i})`).toBeDefined();
        expect(punto.balance).toBe(0);
      }
    });

    it('CA-RF20-13 el resumen del periodo no cambia con compras presentes', async () => {
      entorno.ingreso('2026-10-01', 3_000_000);
      entorno.egreso('2026-10-05', 50_000, undefined, entorno.hogar);
      await entorno.compra('2026-10-20', 1_254_700, entorno.hogar);
      entorno.pagoTarjeta('2026-11-05', 119_802.13);

      const octubre = await entorno.periodo('mes=2026-10');
      const noviembre = await entorno.periodo('mes=2026-11');

      const claves = [
        'abonosDeuda',
        'balance',
        'desde',
        'dineroDisponible',
        'dineroRecibido',
        'egresos',
        'hasta',
        'ingresos',
        'pagosTarjeta',
      ];
      expect(octubre.status).toBe(200);
      expect(Object.keys(octubre.body).sort()).toEqual(claves);
      expect(octubre.body.ingresos).toBe(3_000_000);
      expect(octubre.body.egresos).toBe(50_000);
      expect(octubre.body.pagosTarjeta).toBe(0);
      expect(octubre.body.abonosDeuda).toBe(0);
      expect(octubre.body.dineroRecibido).toBe(0);
      // La compra no afecta el balance el día de la compra.
      expect(octubre.body.balance).toBe(2_950_000);
      expect(octubre.body.dineroDisponible).toBe(2_950_000);
      expect(Object.keys(noviembre.body).sort()).toEqual(claves);
      // Lo afecta el pago de la tarjeta.
      cerca(noviembre.body.pagosTarjeta, 119_802.13);
      cerca(noviembre.body.balance, -119_802.13);
    });
  });
});
