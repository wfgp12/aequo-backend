import {
  RecommendationCode,
  generateRecommendations,
} from './recommendations.js';

// Paquete 4.2.1 (RF-46): reglas de recomendación sobre el ahorro del mes. Función pura: recibe las cifras
// de un mes y devuelve la lista, sin base de datos, sin HTTP y sin reloj. Criterios en criteria/04-recommendations.md.
describe('Recomendaciones de ahorro (RF-46)', () => {
  type Category = {
    categoryId: string;
    name: string;
    systemKey: string | null;
    monthSpending: number;
    previousMonthSpending: number;
  };
  type Input = {
    ownIncome: number;
    expenses: number;
    goalAmount: number | null;
    spendingByCategory: Category[];
  };

  // Mes base de 4.3.1: ingreso propio 3.000.000, egresos 2.700.000 (ahorro del mes 300.000), meta de 250.000.
  const baseMonth = (changes: Partial<Input> = {}): Input => ({
    ownIncome: 3000000,
    expenses: 2700000,
    goalAmount: 250000,
    spendingByCategory: [],
    ...changes,
  });
  const category = (
    name: string,
    previousMonthSpending: number,
    monthSpending: number,
    categoryId?: string,
  ): Category => ({
    categoryId: categoryId ?? `cat-${name.toLowerCase()}`,
    name,
    systemKey: null,
    monthSpending,
    previousMonthSpending,
  });
  const codes = (entry: Input) =>
    generateRecommendations(entry).map((r) => r.code);
  const single = (entry: Input, code: RecommendationCode) => {
    const found = generateRecommendations(entry).filter((r) => r.code === code);
    expect(found).toHaveLength(1);
    return found[0];
  };

  describe('forma de la respuesta', () => {
    it('CA-RF46-01 cada recomendación tiene exactamente código, mensaje y datos', () => {
      const list = generateRecommendations(
        baseMonth({
          spendingByCategory: [category('Mercado', 400000, 600000)],
        }),
      );

      expect(Array.isArray(list)).toBe(true);
      expect(list.length).toBeGreaterThan(0);
      const allowed = [
        'NO_GOAL',
        'EXPENSES_EXCEED_INCOME',
        'GOAL_AT_RISK',
        'CATEGORY_SPIKE',
        'GOAL_MET',
      ];
      for (const recommendation of list) {
        expect(Object.keys(recommendation).sort()).toEqual([
          'code',
          'data',
          'message',
        ]);
        expect(allowed).toContain(recommendation.code);
        expect(typeof recommendation.message).toBe('string');
        expect(recommendation.message.length).toBeGreaterThan(0);
        expect(typeof recommendation.data).toBe('object');
        expect(recommendation.data).not.toBeNull();
      }
      expect(Object.values(RecommendationCode).sort()).toEqual(
        [...allowed].sort(),
      );
    });

    it('CA-RF46-02 es pura: no cambia la entrada y da siempre lo mismo', () => {
      const freezeIt = <T extends object>(target: T): T => {
        Object.values(target).forEach((value) => {
          if (value && typeof value === 'object') freezeIt(value);
        });
        return Object.freeze(target);
      };
      const entry = freezeIt(
        baseMonth({
          spendingByCategory: [category('Mercado', 400000, 600000)],
        }),
      );
      const copy = structuredClone(entry);

      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date('2026-11-15T12:00:00Z'));
        const first = generateRecommendations(entry);
        vi.setSystemTime(new Date('2031-02-03T08:00:00Z'));
        const second = generateRecommendations(entry);

        expect(second).toEqual(first);
      } finally {
        vi.useRealTimers();
      }
      expect(entry).toEqual(copy);
    });
  });

  describe('regla 1: sin meta', () => {
    it('CA-RF46-03 sin meta se recomienda definir una', () => {
      expect(generateRecommendations(baseMonth({ goalAmount: null }))).toEqual([
        {
          code: 'NO_GOAL',
          message:
            'No definiste una meta de ahorro para este mes. Define una para saber cuánto puedes gastar sin afectar tu ahorro.',
          data: { monthSavings: 300000 },
        },
      ]);
    });

    it('CA-RF46-04 un mes sin ningún movimiento y sin meta también recomienda definirla', () => {
      const list = generateRecommendations({
        ownIncome: 0,
        expenses: 0,
        goalAmount: null,
        spendingByCategory: [],
      });

      expect(list).toHaveLength(1);
      expect(list[0].code).toBe('NO_GOAL');
      expect(list[0].data).toEqual({ monthSavings: 0 });
    });
  });

  describe('regla 2: gastas más de lo que ganas', () => {
    it('CA-RF46-05 los egresos superan el ingreso propio', () => {
      const list = generateRecommendations({
        ownIncome: 2000000,
        expenses: 2350000.5,
        goalAmount: 100000,
        spendingByCategory: [],
      });

      expect(list).toEqual([
        {
          code: 'EXPENSES_EXCEED_INCOME',
          message:
            'Este mes tus egresos superan tu ingreso propio en $350.001.',
          data: { ownIncome: 2000000, expenses: 2350000.5, excess: 350000.5 },
        },
      ]);
    });

    it('CA-RF46-06 egresos iguales al ingreso propio no son «gastar más»', () => {
      const list = generateRecommendations({
        ownIncome: 2000000,
        expenses: 2000000,
        goalAmount: 100000,
        spendingByCategory: [],
      });

      expect(list).toHaveLength(1);
      expect(list[0].code).toBe('GOAL_AT_RISK');
      expect(list[0].data).toEqual({
        goalAmount: 100000,
        monthSavings: 0,
        missing: 100000,
      });
    });

    it('CA-RF46-07 con ingreso propio en cero no hay «gastas más», pero la meta sí está en riesgo', () => {
      const list = generateRecommendations({
        ownIncome: 0,
        expenses: 500000,
        goalAmount: 100000,
        spendingByCategory: [],
      });

      expect(list).toEqual([
        {
          code: 'GOAL_AT_RISK',
          message:
            'Tu meta de ahorro está en riesgo: te faltan $600.000 para cubrirla.',
          data: { goalAmount: 100000, monthSavings: -500000, missing: 600000 },
        },
      ]);
    });

    it('CA-RF46-08 con ingreso propio en cero, egresos y sin meta, solo se pide definirla', () => {
      const list = generateRecommendations({
        ownIncome: 0,
        expenses: 500000,
        goalAmount: null,
        spendingByCategory: [],
      });

      expect(list).toHaveLength(1);
      expect(list[0].code).toBe('NO_GOAL');
      expect(list[0].data).toEqual({ monthSavings: -500000 });
    });
  });

  describe('regla 3: meta en riesgo', () => {
    it('CA-RF46-09 lo que queda no cubre la meta', () => {
      expect(
        generateRecommendations(baseMonth({ goalAmount: 600000 })),
      ).toEqual([
        {
          code: 'GOAL_AT_RISK',
          message:
            'Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.',
          data: { goalAmount: 600000, monthSavings: 300000, missing: 300000 },
        },
      ]);
    });

    it('CA-RF46-10 un solo peso por debajo de la meta ya es riesgo', () => {
      const list = generateRecommendations(baseMonth({ goalAmount: 300001 }));

      expect(list).toHaveLength(1);
      expect(list[0].code).toBe('GOAL_AT_RISK');
      expect(list[0].data).toMatchObject({ missing: 1 });
      expect(list[0].message).toBe(
        'Tu meta de ahorro está en riesgo: te faltan $1 para cubrirla.',
      );
    });

    it('CA-RF46-11 un mes sin movimiento con meta también está en riesgo', () => {
      const list = generateRecommendations({
        ownIncome: 0,
        expenses: 0,
        goalAmount: 300000,
        spendingByCategory: [],
      });

      expect(list).toHaveLength(1);
      expect(list[0].code).toBe('GOAL_AT_RISK');
      expect(list[0].data).toEqual({
        goalAmount: 300000,
        monthSavings: 0,
        missing: 300000,
      });
    });
  });

  describe('regla 5: meta cubierta', () => {
    it('CA-RF46-12 lo que queda supera la meta', () => {
      const list = generateRecommendations(
        baseMonth({ expenses: 2300000, goalAmount: 600000 }),
      );

      expect(list).toEqual([
        {
          code: 'GOAL_MET',
          message: 'Tu meta de ahorro de $600.000 ya está cubierta.',
          data: { goalAmount: 600000, monthSavings: 700000, surplus: 100000 },
        },
      ]);
    });

    it('CA-RF46-13 lo que queda es exactamente la meta: está cubierta', () => {
      const list = generateRecommendations(baseMonth({ goalAmount: 300000 }));

      expect(list).toHaveLength(1);
      expect(list[0].code).toBe('GOAL_MET');
      expect(list[0].data).toMatchObject({ surplus: 0 });
      expect(codes(baseMonth({ goalAmount: 300000 }))).not.toContain(
        'GOAL_AT_RISK',
      );
    });

    it('CA-RF46-14 sin egresos, la meta queda cubierta', () => {
      const list = generateRecommendations(
        baseMonth({ expenses: 0, goalAmount: 600000 }),
      );

      expect(list).toHaveLength(1);
      expect(list[0].code).toBe('GOAL_MET');
      expect(list[0].data).toMatchObject({ surplus: 2400000 });
    });
  });

  describe('meta con monto 0', () => {
    it('CA-RF46-15 una meta de monto 0 no genera avisos de meta', () => {
      expect(generateRecommendations(baseMonth({ goalAmount: 0 }))).toEqual([]);
      expect(
        generateRecommendations({
          ownIncome: 0,
          expenses: 0,
          goalAmount: 0,
          spendingByCategory: [],
        }),
      ).toEqual([]);
    });

    it('CA-RF46-16 con meta de monto 0, los avisos de gasto siguen funcionando', () => {
      const list = generateRecommendations({
        ownIncome: 1000000,
        expenses: 1200000,
        goalAmount: 0,
        spendingByCategory: [category('Mercado', 100000, 200000)],
      });

      expect(list.map((r) => r.code)).toEqual([
        'EXPENSES_EXCEED_INCOME',
        'CATEGORY_SPIKE',
      ]);
      expect(list[0].data).toMatchObject({ excess: 200000 });
      expect(list[1].data).toMatchObject({ name: 'Mercado' });
    });
  });

  describe('regla 4: categoría disparada', () => {
    it('CA-RF46-17 una categoría que sube más del 30 % se avisa', () => {
      const list = generateRecommendations(
        baseMonth({
          spendingByCategory: [
            category('Mercado', 400000, 600000, 'cat-mercado'),
          ],
        }),
      );

      expect(list.map((r) => r.code)).toEqual(['CATEGORY_SPIKE', 'GOAL_MET']);
      expect(list[0]).toEqual({
        code: 'CATEGORY_SPIKE',
        message:
          'Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.',
        data: {
          categoryId: 'cat-mercado',
          name: 'Mercado',
          systemKey: null,
          monthSpending: 600000,
          previousMonthSpending: 400000,
          increase: 200000,
          increasePercentage: 50,
        },
      });
    });

    it('CA-RF46-18 un aumento de exactamente 30 % ya dispara', () => {
      const spiked = single(
        baseMonth({
          spendingByCategory: [category('Mercado', 200000, 260000)],
        }),
        RecommendationCode.CATEGORY_SPIKE,
      );

      expect(spiked.data).toMatchObject({
        increase: 60000,
        increasePercentage: 30,
      });
    });

    it('CA-RF46-19 un aumento un peso por debajo del 30 % no dispara', () => {
      expect(
        codes(
          baseMonth({
            spendingByCategory: [category('Mercado', 200000, 259999)],
          }),
        ),
      ).toEqual(['GOAL_MET']);
    });

    it('CA-RF46-20 sin gasto el mes anterior no hay con qué comparar', () => {
      const entry = baseMonth({
        spendingByCategory: [category('Mercado', 0, 150000)],
      });

      expect(() => generateRecommendations(entry)).not.toThrow();
      expect(codes(entry)).toEqual(['GOAL_MET']);
    });

    it('CA-RF46-21 un gasto que baja o se queda igual no dispara', () => {
      const entry = baseMonth({
        spendingByCategory: [
          category('Mercado', 400000, 300000),
          category('Ocio', 400000, 400000),
          category('Transporte', 100000, 0),
        ],
      });

      expect(codes(entry)).toEqual(['GOAL_MET']);
    });

    it('CA-RF46-22 si varias se disparan, solo se avisa la de mayor aumento en pesos', () => {
      const list = generateRecommendations(
        baseMonth({
          spendingByCategory: [
            category('Transporte', 50000, 200000),
            category('Arriendo', 1000000, 1300000),
            category('Mercado', 400000, 560000),
            category('Ocio', 100000, 120000),
          ],
        }),
      );

      const spikedOnes = list.filter((r) => r.code === 'CATEGORY_SPIKE');
      expect(spikedOnes).toHaveLength(1);
      expect(spikedOnes[0].data).toMatchObject({
        name: 'Arriendo',
        increase: 300000,
        increasePercentage: 30,
      });
      expect(list.map((r) => r.code)).toEqual(['CATEGORY_SPIKE', 'GOAL_MET']);
    });

    it('CA-RF46-23 con empate en pesos gana la primera de la entrada', () => {
      const health = category('Salud', 300000, 400000);
      const market = category('Mercado', 100000, 200000);

      const withHealthFirst = single(
        baseMonth({ spendingByCategory: [health, market] }),
        RecommendationCode.CATEGORY_SPIKE,
      );
      const withMarketFirst = single(
        baseMonth({ spendingByCategory: [market, health] }),
        RecommendationCode.CATEGORY_SPIKE,
      );

      expect(withHealthFirst.data).toMatchObject({
        name: 'Salud',
        increase: 100000,
      });
      expect(withMarketFirst.data).toMatchObject({
        name: 'Mercado',
        increase: 100000,
      });
    });

    it('CA-RF46-24 el porcentaje del mensaje se redondea y el de datos no', () => {
      const spiked = single(
        baseMonth({
          spendingByCategory: [category('Mercado', 300000, 400000)],
        }),
        RecommendationCode.CATEGORY_SPIKE,
      );

      expect(spiked.data).toMatchObject({ increase: 100000 });
      expect(
        (spiked.data as { increasePercentage: number }).increasePercentage,
      ).toBeCloseTo(33.3333, 4);
      expect(spiked.message).toBe(
        'Tu gasto en Mercado subió $100.000 (33 %) frente al mes anterior.',
      );
    });
  });

  describe('agregados en refuerzo', () => {
    it('CA-RF46-30 entre varias disparadas gana la de mayor aumento aunque no sea la primera', () => {
      const rent = category('Arriendo', 1000000, 1300000);
      const market = category('Mercado', 400000, 800000);

      for (const spendingByCategory of [
        [rent, market],
        [market, rent],
      ]) {
        const spiked = single(
          baseMonth({ spendingByCategory }),
          RecommendationCode.CATEGORY_SPIKE,
        );

        expect(spiked.data).toMatchObject({
          name: 'Mercado',
          increase: 400000,
          increasePercentage: 100,
        });
      }
    });

    it('CA-RF46-31 meta de monto 0 con ahorro del mes negativo no genera aviso de meta', () => {
      expect(
        generateRecommendations({
          ownIncome: 0,
          expenses: 500000,
          goalAmount: 0,
          spendingByCategory: [],
        }),
      ).toEqual([]);
    });
  });

  describe('varios avisos a la vez y orden', () => {
    it('CA-RF46-25 sin meta, gastando más de lo que ganas y con una categoría disparada', () => {
      const list = generateRecommendations({
        ownIncome: 1000000,
        expenses: 1200000,
        goalAmount: null,
        spendingByCategory: [category('Mercado', 100000, 200000)],
      });

      expect(list.map((r) => r.code)).toEqual([
        'NO_GOAL',
        'EXPENSES_EXCEED_INCOME',
        'CATEGORY_SPIKE',
      ]);
      expect(list[0].data).toEqual({ monthSavings: -200000 });
      expect(list[1].data).toMatchObject({ excess: 200000 });
      expect(list[2].data).toMatchObject({
        name: 'Mercado',
        increase: 100000,
        increasePercentage: 100,
      });
    });

    it('CA-RF46-26 meta en riesgo y categoría disparada', () => {
      const list = generateRecommendations(
        baseMonth({
          goalAmount: 600000,
          spendingByCategory: [category('Mercado', 400000, 600000)],
        }),
      );

      expect(list.map((r) => r.code)).toEqual([
        'GOAL_AT_RISK',
        'CATEGORY_SPIKE',
      ]);
      expect(list[0].data).toMatchObject({ missing: 300000 });
      expect(list[1].data).toMatchObject({ name: 'Mercado' });
    });

    it('CA-RF46-27 gastando más de lo que ganas con meta: no se suma «meta en riesgo»', () => {
      const list = generateRecommendations({
        ownIncome: 2000000,
        expenses: 2500000,
        goalAmount: 400000,
        spendingByCategory: [category('Ocio', 200000, 300000)],
      });

      expect(list.map((r) => r.code)).toEqual([
        'EXPENSES_EXCEED_INCOME',
        'CATEGORY_SPIKE',
      ]);
      expect(list[0].data).toMatchObject({ excess: 500000 });
      expect(list[1].data).toMatchObject({
        name: 'Ocio',
        increase: 100000,
        increasePercentage: 50,
      });
    });
  });

  describe('cifras sin redondear y mensajes redondeados (RNF-11)', () => {
    it('CA-RF46-28 datos conserva los decimales y el mensaje los redondea', () => {
      const list = generateRecommendations({
        ownIncome: 3000000.25,
        expenses: 2700000,
        goalAmount: 600000.5,
        spendingByCategory: [],
      });

      expect(list).toHaveLength(1);
      expect(list[0].code).toBe('GOAL_AT_RISK');
      expect(list[0].data).toEqual({
        goalAmount: 600000.5,
        monthSavings: 300000.25,
        missing: 300000.25,
      });
      expect(list[0].message).toBe(
        'Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.',
      );
    });

    it('CA-RF46-29 los pesos del mensaje llevan punto de miles', () => {
      const list = generateRecommendations(baseMonth({ goalAmount: 1554700 }));

      expect(list).toHaveLength(1);
      expect(list[0].code).toBe('GOAL_AT_RISK');
      expect(list[0].data).toMatchObject({ missing: 1254700 });
      expect(list[0].message).toBe(
        'Tu meta de ahorro está en riesgo: te faltan $1.254.700 para cubrirla.',
      );
    });
  });
});
