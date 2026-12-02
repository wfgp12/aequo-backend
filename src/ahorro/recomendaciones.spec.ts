import { CodigoRecomendacion, generarRecomendaciones } from './recomendaciones.js';

// Paquete 4.2.1 (RF-46): reglas de recomendación sobre el ahorro del mes. Función pura: recibe las cifras
// de un mes y devuelve la lista, sin base de datos, sin HTTP y sin reloj. Criterios en criterios/04-recomendaciones.md.
describe('Recomendaciones de ahorro (RF-46)', () => {
  type Categoria = { categoriaId: string; nombre: string; gastoMes: number; gastoMesAnterior: number };
  type Entrada = {
    ingresoPropio: number;
    egresos: number;
    montoMeta: number | null;
    gastoPorCategoria: Categoria[];
  };

  // Mes base de 4.3.1: ingreso propio 3.000.000, egresos 2.700.000 (ahorro del mes 300.000), meta de 250.000.
  const mesBase = (cambios: Partial<Entrada> = {}): Entrada => ({
    ingresoPropio: 3000000,
    egresos: 2700000,
    montoMeta: 250000,
    gastoPorCategoria: [],
    ...cambios,
  });
  const categoria = (nombre: string, gastoMesAnterior: number, gastoMes: number, categoriaId?: string): Categoria => ({
    categoriaId: categoriaId ?? `cat-${nombre.toLowerCase()}`,
    nombre,
    gastoMes,
    gastoMesAnterior,
  });
  const codigos = (entrada: Entrada) => generarRecomendaciones(entrada).map((r) => r.codigo);
  const unica = (entrada: Entrada, codigo: CodigoRecomendacion) => {
    const encontradas = generarRecomendaciones(entrada).filter((r) => r.codigo === codigo);
    expect(encontradas).toHaveLength(1);
    return encontradas[0];
  };

  describe('forma de la respuesta', () => {
    it('CA-RF46-01 cada recomendación tiene exactamente código, mensaje y datos', () => {
      const lista = generarRecomendaciones(
        mesBase({ gastoPorCategoria: [categoria('Mercado', 400000, 600000)] }),
      );

      expect(Array.isArray(lista)).toBe(true);
      expect(lista.length).toBeGreaterThan(0);
      const permitidos = [
        'SIN_META',
        'GASTOS_SUPERAN_INGRESO',
        'META_EN_RIESGO',
        'CATEGORIA_DISPARADA',
        'META_CUBIERTA',
      ];
      for (const recomendacion of lista) {
        expect(Object.keys(recomendacion).sort()).toEqual(['codigo', 'datos', 'mensaje']);
        expect(permitidos).toContain(recomendacion.codigo);
        expect(typeof recomendacion.mensaje).toBe('string');
        expect(recomendacion.mensaje.length).toBeGreaterThan(0);
        expect(typeof recomendacion.datos).toBe('object');
        expect(recomendacion.datos).not.toBeNull();
      }
      expect(Object.values(CodigoRecomendacion).sort()).toEqual([...permitidos].sort());
    });

    it('CA-RF46-02 es pura: no cambia la entrada y da siempre lo mismo', () => {
      const congelar = <T extends object>(objeto: T): T => {
        Object.values(objeto).forEach((valor) => {
          if (valor && typeof valor === 'object') congelar(valor);
        });
        return Object.freeze(objeto);
      };
      const entrada = congelar(mesBase({ gastoPorCategoria: [categoria('Mercado', 400000, 600000)] }));
      const copia = structuredClone(entrada);

      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date('2026-11-15T12:00:00Z'));
        const primera = generarRecomendaciones(entrada);
        vi.setSystemTime(new Date('2031-02-03T08:00:00Z'));
        const segunda = generarRecomendaciones(entrada);

        expect(segunda).toEqual(primera);
      } finally {
        vi.useRealTimers();
      }
      expect(entrada).toEqual(copia);
    });
  });

  describe('regla 1: sin meta', () => {
    it('CA-RF46-03 sin meta se recomienda definir una', () => {
      expect(generarRecomendaciones(mesBase({ montoMeta: null }))).toEqual([
        {
          codigo: 'SIN_META',
          mensaje:
            'No definiste una meta de ahorro para este mes. Define una para saber cuánto puedes gastar sin afectar tu ahorro.',
          datos: { ahorroDelMes: 300000 },
        },
      ]);
    });

    it('CA-RF46-04 un mes sin ningún movimiento y sin meta también recomienda definirla', () => {
      const lista = generarRecomendaciones({
        ingresoPropio: 0,
        egresos: 0,
        montoMeta: null,
        gastoPorCategoria: [],
      });

      expect(lista).toHaveLength(1);
      expect(lista[0].codigo).toBe('SIN_META');
      expect(lista[0].datos).toEqual({ ahorroDelMes: 0 });
    });
  });

  describe('regla 2: gastas más de lo que ganas', () => {
    it('CA-RF46-05 los egresos superan el ingreso propio', () => {
      const lista = generarRecomendaciones({
        ingresoPropio: 2000000,
        egresos: 2350000.5,
        montoMeta: 100000,
        gastoPorCategoria: [],
      });

      expect(lista).toEqual([
        {
          codigo: 'GASTOS_SUPERAN_INGRESO',
          mensaje: 'Este mes tus egresos superan tu ingreso propio en $350.001.',
          datos: { ingresoPropio: 2000000, egresos: 2350000.5, exceso: 350000.5 },
        },
      ]);
    });

    it('CA-RF46-06 egresos iguales al ingreso propio no son «gastar más»', () => {
      const lista = generarRecomendaciones({
        ingresoPropio: 2000000,
        egresos: 2000000,
        montoMeta: 100000,
        gastoPorCategoria: [],
      });

      expect(lista).toHaveLength(1);
      expect(lista[0].codigo).toBe('META_EN_RIESGO');
      expect(lista[0].datos).toEqual({ montoMeta: 100000, ahorroDelMes: 0, faltante: 100000 });
    });

    it('CA-RF46-07 con ingreso propio en cero no hay «gastas más», pero la meta sí está en riesgo', () => {
      const lista = generarRecomendaciones({
        ingresoPropio: 0,
        egresos: 500000,
        montoMeta: 100000,
        gastoPorCategoria: [],
      });

      expect(lista).toEqual([
        {
          codigo: 'META_EN_RIESGO',
          mensaje: 'Tu meta de ahorro está en riesgo: te faltan $600.000 para cubrirla.',
          datos: { montoMeta: 100000, ahorroDelMes: -500000, faltante: 600000 },
        },
      ]);
    });

    it('CA-RF46-08 con ingreso propio en cero, egresos y sin meta, solo se pide definirla', () => {
      const lista = generarRecomendaciones({
        ingresoPropio: 0,
        egresos: 500000,
        montoMeta: null,
        gastoPorCategoria: [],
      });

      expect(lista).toHaveLength(1);
      expect(lista[0].codigo).toBe('SIN_META');
      expect(lista[0].datos).toEqual({ ahorroDelMes: -500000 });
    });
  });

  describe('regla 3: meta en riesgo', () => {
    it('CA-RF46-09 lo que queda no cubre la meta', () => {
      expect(generarRecomendaciones(mesBase({ montoMeta: 600000 }))).toEqual([
        {
          codigo: 'META_EN_RIESGO',
          mensaje: 'Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.',
          datos: { montoMeta: 600000, ahorroDelMes: 300000, faltante: 300000 },
        },
      ]);
    });

    it('CA-RF46-10 un solo peso por debajo de la meta ya es riesgo', () => {
      const lista = generarRecomendaciones(mesBase({ montoMeta: 300001 }));

      expect(lista).toHaveLength(1);
      expect(lista[0].codigo).toBe('META_EN_RIESGO');
      expect(lista[0].datos).toMatchObject({ faltante: 1 });
      expect(lista[0].mensaje).toBe('Tu meta de ahorro está en riesgo: te faltan $1 para cubrirla.');
    });

    it('CA-RF46-11 un mes sin movimiento con meta también está en riesgo', () => {
      const lista = generarRecomendaciones({
        ingresoPropio: 0,
        egresos: 0,
        montoMeta: 300000,
        gastoPorCategoria: [],
      });

      expect(lista).toHaveLength(1);
      expect(lista[0].codigo).toBe('META_EN_RIESGO');
      expect(lista[0].datos).toEqual({ montoMeta: 300000, ahorroDelMes: 0, faltante: 300000 });
    });
  });

  describe('regla 5: meta cubierta', () => {
    it('CA-RF46-12 lo que queda supera la meta', () => {
      const lista = generarRecomendaciones(mesBase({ egresos: 2300000, montoMeta: 600000 }));

      expect(lista).toEqual([
        {
          codigo: 'META_CUBIERTA',
          mensaje: 'Tu meta de ahorro de $600.000 ya está cubierta.',
          datos: { montoMeta: 600000, ahorroDelMes: 700000, excedente: 100000 },
        },
      ]);
    });

    it('CA-RF46-13 lo que queda es exactamente la meta: está cubierta', () => {
      const lista = generarRecomendaciones(mesBase({ montoMeta: 300000 }));

      expect(lista).toHaveLength(1);
      expect(lista[0].codigo).toBe('META_CUBIERTA');
      expect(lista[0].datos).toMatchObject({ excedente: 0 });
      expect(codigos(mesBase({ montoMeta: 300000 }))).not.toContain('META_EN_RIESGO');
    });

    it('CA-RF46-14 sin egresos, la meta queda cubierta', () => {
      const lista = generarRecomendaciones(mesBase({ egresos: 0, montoMeta: 600000 }));

      expect(lista).toHaveLength(1);
      expect(lista[0].codigo).toBe('META_CUBIERTA');
      expect(lista[0].datos).toMatchObject({ excedente: 2400000 });
    });
  });

  describe('meta con monto 0', () => {
    it('CA-RF46-15 una meta de monto 0 no genera avisos de meta', () => {
      expect(generarRecomendaciones(mesBase({ montoMeta: 0 }))).toEqual([]);
      expect(
        generarRecomendaciones({ ingresoPropio: 0, egresos: 0, montoMeta: 0, gastoPorCategoria: [] }),
      ).toEqual([]);
    });

    it('CA-RF46-16 con meta de monto 0, los avisos de gasto siguen funcionando', () => {
      const lista = generarRecomendaciones({
        ingresoPropio: 1000000,
        egresos: 1200000,
        montoMeta: 0,
        gastoPorCategoria: [categoria('Mercado', 100000, 200000)],
      });

      expect(lista.map((r) => r.codigo)).toEqual(['GASTOS_SUPERAN_INGRESO', 'CATEGORIA_DISPARADA']);
      expect(lista[0].datos).toMatchObject({ exceso: 200000 });
      expect(lista[1].datos).toMatchObject({ nombre: 'Mercado' });
    });
  });

  describe('regla 4: categoría disparada', () => {
    it('CA-RF46-17 una categoría que sube más del 30 % se avisa', () => {
      const lista = generarRecomendaciones(
        mesBase({ gastoPorCategoria: [categoria('Mercado', 400000, 600000, 'cat-mercado')] }),
      );

      expect(lista.map((r) => r.codigo)).toEqual(['CATEGORIA_DISPARADA', 'META_CUBIERTA']);
      expect(lista[0]).toEqual({
        codigo: 'CATEGORIA_DISPARADA',
        mensaje: 'Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.',
        datos: {
          categoriaId: 'cat-mercado',
          nombre: 'Mercado',
          gastoMes: 600000,
          gastoMesAnterior: 400000,
          aumento: 200000,
          porcentajeAumento: 50,
        },
      });
    });

    it('CA-RF46-18 un aumento de exactamente 30 % ya dispara', () => {
      const disparada = unica(
        mesBase({ gastoPorCategoria: [categoria('Mercado', 200000, 260000)] }),
        CodigoRecomendacion.CATEGORIA_DISPARADA,
      );

      expect(disparada.datos).toMatchObject({ aumento: 60000, porcentajeAumento: 30 });
    });

    it('CA-RF46-19 un aumento un peso por debajo del 30 % no dispara', () => {
      expect(codigos(mesBase({ gastoPorCategoria: [categoria('Mercado', 200000, 259999)] }))).toEqual([
        'META_CUBIERTA',
      ]);
    });

    it('CA-RF46-20 sin gasto el mes anterior no hay con qué comparar', () => {
      const entrada = mesBase({ gastoPorCategoria: [categoria('Mercado', 0, 150000)] });

      expect(() => generarRecomendaciones(entrada)).not.toThrow();
      expect(codigos(entrada)).toEqual(['META_CUBIERTA']);
    });

    it('CA-RF46-21 un gasto que baja o se queda igual no dispara', () => {
      const entrada = mesBase({
        gastoPorCategoria: [
          categoria('Mercado', 400000, 300000),
          categoria('Ocio', 400000, 400000),
          categoria('Transporte', 100000, 0),
        ],
      });

      expect(codigos(entrada)).toEqual(['META_CUBIERTA']);
    });

    it('CA-RF46-22 si varias se disparan, solo se avisa la de mayor aumento en pesos', () => {
      const lista = generarRecomendaciones(
        mesBase({
          gastoPorCategoria: [
            categoria('Transporte', 50000, 200000),
            categoria('Arriendo', 1000000, 1300000),
            categoria('Mercado', 400000, 560000),
            categoria('Ocio', 100000, 120000),
          ],
        }),
      );

      const disparadas = lista.filter((r) => r.codigo === 'CATEGORIA_DISPARADA');
      expect(disparadas).toHaveLength(1);
      expect(disparadas[0].datos).toMatchObject({
        nombre: 'Arriendo',
        aumento: 300000,
        porcentajeAumento: 30,
      });
      expect(lista.map((r) => r.codigo)).toEqual(['CATEGORIA_DISPARADA', 'META_CUBIERTA']);
    });

    it('CA-RF46-23 con empate en pesos gana la primera de la entrada', () => {
      const salud = categoria('Salud', 300000, 400000);
      const mercado = categoria('Mercado', 100000, 200000);

      const conSaludPrimero = unica(
        mesBase({ gastoPorCategoria: [salud, mercado] }),
        CodigoRecomendacion.CATEGORIA_DISPARADA,
      );
      const conMercadoPrimero = unica(
        mesBase({ gastoPorCategoria: [mercado, salud] }),
        CodigoRecomendacion.CATEGORIA_DISPARADA,
      );

      expect(conSaludPrimero.datos).toMatchObject({ nombre: 'Salud', aumento: 100000 });
      expect(conMercadoPrimero.datos).toMatchObject({ nombre: 'Mercado', aumento: 100000 });
    });

    it('CA-RF46-24 el porcentaje del mensaje se redondea y el de datos no', () => {
      const disparada = unica(
        mesBase({ gastoPorCategoria: [categoria('Mercado', 300000, 400000)] }),
        CodigoRecomendacion.CATEGORIA_DISPARADA,
      );

      expect(disparada.datos).toMatchObject({ aumento: 100000 });
      expect((disparada.datos as { porcentajeAumento: number }).porcentajeAumento).toBeCloseTo(33.3333, 4);
      expect(disparada.mensaje).toBe('Tu gasto en Mercado subió $100.000 (33 %) frente al mes anterior.');
    });
  });

  describe('agregados en refuerzo', () => {
    it('CA-RF46-30 entre varias disparadas gana la de mayor aumento aunque no sea la primera', () => {
      const arriendo = categoria('Arriendo', 1000000, 1300000);
      const mercado = categoria('Mercado', 400000, 800000);

      for (const gastoPorCategoria of [[arriendo, mercado], [mercado, arriendo]]) {
        const disparada = unica(mesBase({ gastoPorCategoria }), CodigoRecomendacion.CATEGORIA_DISPARADA);

        expect(disparada.datos).toMatchObject({ nombre: 'Mercado', aumento: 400000, porcentajeAumento: 100 });
      }
    });

    it('CA-RF46-31 meta de monto 0 con ahorro del mes negativo no genera aviso de meta', () => {
      expect(
        generarRecomendaciones({ ingresoPropio: 0, egresos: 500000, montoMeta: 0, gastoPorCategoria: [] }),
      ).toEqual([]);
    });
  });

  describe('varios avisos a la vez y orden', () => {
    it('CA-RF46-25 sin meta, gastando más de lo que ganas y con una categoría disparada', () => {
      const lista = generarRecomendaciones({
        ingresoPropio: 1000000,
        egresos: 1200000,
        montoMeta: null,
        gastoPorCategoria: [categoria('Mercado', 100000, 200000)],
      });

      expect(lista.map((r) => r.codigo)).toEqual([
        'SIN_META',
        'GASTOS_SUPERAN_INGRESO',
        'CATEGORIA_DISPARADA',
      ]);
      expect(lista[0].datos).toEqual({ ahorroDelMes: -200000 });
      expect(lista[1].datos).toMatchObject({ exceso: 200000 });
      expect(lista[2].datos).toMatchObject({
        nombre: 'Mercado',
        aumento: 100000,
        porcentajeAumento: 100,
      });
    });

    it('CA-RF46-26 meta en riesgo y categoría disparada', () => {
      const lista = generarRecomendaciones(
        mesBase({ montoMeta: 600000, gastoPorCategoria: [categoria('Mercado', 400000, 600000)] }),
      );

      expect(lista.map((r) => r.codigo)).toEqual(['META_EN_RIESGO', 'CATEGORIA_DISPARADA']);
      expect(lista[0].datos).toMatchObject({ faltante: 300000 });
      expect(lista[1].datos).toMatchObject({ nombre: 'Mercado' });
    });

    it('CA-RF46-27 gastando más de lo que ganas con meta: no se suma «meta en riesgo»', () => {
      const lista = generarRecomendaciones({
        ingresoPropio: 2000000,
        egresos: 2500000,
        montoMeta: 400000,
        gastoPorCategoria: [categoria('Ocio', 200000, 300000)],
      });

      expect(lista.map((r) => r.codigo)).toEqual(['GASTOS_SUPERAN_INGRESO', 'CATEGORIA_DISPARADA']);
      expect(lista[0].datos).toMatchObject({ exceso: 500000 });
      expect(lista[1].datos).toMatchObject({ nombre: 'Ocio', aumento: 100000, porcentajeAumento: 50 });
    });
  });

  describe('cifras sin redondear y mensajes redondeados (RNF-11)', () => {
    it('CA-RF46-28 datos conserva los decimales y el mensaje los redondea', () => {
      const lista = generarRecomendaciones({
        ingresoPropio: 3000000.25,
        egresos: 2700000,
        montoMeta: 600000.5,
        gastoPorCategoria: [],
      });

      expect(lista).toHaveLength(1);
      expect(lista[0].codigo).toBe('META_EN_RIESGO');
      expect(lista[0].datos).toEqual({ montoMeta: 600000.5, ahorroDelMes: 300000.25, faltante: 300000.25 });
      expect(lista[0].mensaje).toBe('Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.');
    });

    it('CA-RF46-29 los pesos del mensaje llevan punto de miles', () => {
      const lista = generarRecomendaciones(mesBase({ montoMeta: 1554700 }));

      expect(lista).toHaveLength(1);
      expect(lista[0].codigo).toBe('META_EN_RIESGO');
      expect(lista[0].datos).toMatchObject({ faltante: 1254700 });
      expect(lista[0].mensaje).toBe('Tu meta de ahorro está en riesgo: te faltan $1.254.700 para cubrirla.');
    });
  });
});
