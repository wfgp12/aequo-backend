/**
 * Reglas de recomendación sobre el ahorro del mes (RF-46, ADR-0015).
 *
 * Funciones puras: no leen base de datos, reloj ni red, y no modifican la entrada. Quien las llama
 * (el servicio de 4.2.2) garantiza cifras finitas y no negativas según ADR-014; aquí no se validan.
 */

/** Recomendaciones posibles, en el orden fijo en que se devuelven. */
export enum CodigoRecomendacion {
  SIN_META = 'SIN_META',
  GASTOS_SUPERAN_INGRESO = 'GASTOS_SUPERAN_INGRESO',
  META_EN_RIESGO = 'META_EN_RIESGO',
  CATEGORIA_DISPARADA = 'CATEGORIA_DISPARADA',
  META_CUBIERTA = 'META_CUBIERTA',
}

export interface GastoCategoria {
  categoriaId: string;
  nombre: string;
  gastoMes: number;
  gastoMesAnterior: number;
}

export interface EntradaRecomendaciones {
  ingresoPropio: number;
  egresos: number;
  /** Meta ya convertida a pesos; `null` si el mes no tiene meta. */
  montoMeta: number | null;
  gastoPorCategoria: GastoCategoria[];
}

export interface Recomendacion {
  codigo: CodigoRecomendacion;
  /** Texto en español listo para mostrar, con los pesos redondeados. */
  mensaje: string;
  /** Cifras sin redondear (RNF-11) para que el cliente arme su propio texto. */
  datos: Record<string, number | string>;
}

/** Una categoría se dispara cuando su gasto sube 30 % o más frente al mes anterior. */
const FACTOR_UMBRAL_X10 = 13;

/** Pesos enteros (mitad hacia arriba) con punto de miles: `$1.254.700`. */
const pesos = (valor: number): string =>
  `$${Math.round(valor)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

const sinMeta = (ahorroDelMes: number): Recomendacion => ({
  codigo: CodigoRecomendacion.SIN_META,
  mensaje:
    'No definiste una meta de ahorro para este mes. Define una para saber cuánto puedes gastar sin afectar tu ahorro.',
  datos: { ahorroDelMes },
});

const gastosSuperanIngreso = (
  ingresoPropio: number,
  egresos: number,
): Recomendacion => {
  const exceso = egresos - ingresoPropio;
  return {
    codigo: CodigoRecomendacion.GASTOS_SUPERAN_INGRESO,
    mensaje: `Este mes tus egresos superan tu ingreso propio en ${pesos(exceso)}.`,
    datos: { ingresoPropio, egresos, exceso },
  };
};

const metaEnRiesgo = (
  montoMeta: number,
  ahorroDelMes: number,
): Recomendacion => {
  const faltante = montoMeta - ahorroDelMes;
  return {
    codigo: CodigoRecomendacion.META_EN_RIESGO,
    mensaje: `Tu meta de ahorro está en riesgo: te faltan ${pesos(faltante)} para cubrirla.`,
    datos: { montoMeta, ahorroDelMes, faltante },
  };
};

const metaCubierta = (
  montoMeta: number,
  ahorroDelMes: number,
): Recomendacion => ({
  codigo: CodigoRecomendacion.META_CUBIERTA,
  mensaje: `Tu meta de ahorro de ${pesos(montoMeta)} ya está cubierta.`,
  datos: { montoMeta, ahorroDelMes, excedente: ahorroDelMes - montoMeta },
});

const categoriaDisparada = ({
  categoriaId,
  nombre,
  gastoMes,
  gastoMesAnterior,
}: GastoCategoria): Recomendacion => {
  const aumento = gastoMes - gastoMesAnterior;
  const porcentajeAumento = (aumento / gastoMesAnterior) * 100;
  return {
    codigo: CodigoRecomendacion.CATEGORIA_DISPARADA,
    mensaje: `Tu gasto en ${nombre} subió ${pesos(aumento)} (${Math.round(porcentajeAumento)} %) frente al mes anterior.`,
    datos: {
      categoriaId,
      nombre,
      gastoMes,
      gastoMesAnterior,
      aumento,
      porcentajeAumento,
    },
  };
};

/** Sin gasto el mes anterior no hay con qué comparar. La comparación es entera (×10) para no arrastrar error de coma flotante. */
const seDispara = ({ gastoMes, gastoMesAnterior }: GastoCategoria): boolean =>
  gastoMesAnterior > 0 && gastoMes * 10 >= gastoMesAnterior * FACTOR_UMBRAL_X10;

/** De las categorías disparadas, la de mayor aumento en pesos; con empate, la primera de la entrada. */
const mayorDisparada = (
  categorias: GastoCategoria[],
): GastoCategoria | undefined =>
  categorias
    .filter(seDispara)
    .reduce<GastoCategoria | undefined>(
      (mayor, c) =>
        !mayor ||
        c.gastoMes - c.gastoMesAnterior >
          mayor.gastoMes - mayor.gastoMesAnterior
          ? c
          : mayor,
      undefined,
    );

/** Generan las recomendaciones de la meta; con monto 0 no hay nada que cubrir ni que definir. */
const avisoSinMeta = (
  montoMeta: number | null,
  ahorroDelMes: number,
): Recomendacion[] => (montoMeta === null ? [sinMeta(ahorroDelMes)] : []);

/** Si ya se avisa «gastas más», no se suma «meta en riesgo». */
const avisoEnRiesgo = (
  montoMeta: number | null,
  ahorroDelMes: number,
  gastosSuperan: boolean,
): Recomendacion[] =>
  montoMeta !== null &&
  montoMeta > 0 &&
  ahorroDelMes < montoMeta &&
  !gastosSuperan
    ? [metaEnRiesgo(montoMeta, ahorroDelMes)]
    : [];

const avisoCubierta = (
  montoMeta: number | null,
  ahorroDelMes: number,
): Recomendacion[] =>
  montoMeta !== null && montoMeta > 0 && ahorroDelMes >= montoMeta
    ? [metaCubierta(montoMeta, ahorroDelMes)]
    : [];

/** Genera las recomendaciones del mes en el orden: sin meta, gastas más, meta en riesgo, categoría, meta cubierta. */
export function generarRecomendaciones(
  entrada: EntradaRecomendaciones,
): Recomendacion[] {
  const { ingresoPropio, egresos, montoMeta, gastoPorCategoria } = entrada;
  const ahorroDelMes = ingresoPropio - egresos;
  // Con ingreso propio 0 no hay «gastas más de lo que ganas» (D6).
  const gastosSuperan = ingresoPropio > 0 && egresos > ingresoPropio;
  const disparada = mayorDisparada(gastoPorCategoria);

  return [
    ...avisoSinMeta(montoMeta, ahorroDelMes),
    ...(gastosSuperan ? [gastosSuperanIngreso(ingresoPropio, egresos)] : []),
    ...avisoEnRiesgo(montoMeta, ahorroDelMes, gastosSuperan),
    ...(disparada ? [categoriaDisparada(disparada)] : []),
    ...avisoCubierta(montoMeta, ahorroDelMes),
  ];
}
