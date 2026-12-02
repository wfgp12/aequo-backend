# Criterios de aceptación — 4. Ahorro: recomendaciones

Estado: Aprobado (2026-12-01)

## Paquete 4.2.1 — Implementar lógica de análisis estático (TDD) (RF-46)

### Alcance

Entra **solo el módulo de reglas**: una función pura que recibe las cifras de un mes y devuelve la lista de recomendaciones de ahorro de ese mes. Sin base de datos, sin HTTP, sin servicios de Nest y sin hora del sistema: no sabe qué mes es ni de dónde salen las cifras. **No** entran: el endpoint ni la lectura de las cifras desde las colecciones (paquete 4.2.2), el componente visual (4.2.3), el porcentaje del ingreso comprometido ni el presupuesto (módulo 7), ni las alertas o notificaciones (siguen fuera del alcance, ADR-0015).

Quien llame a la función (el servicio de 4.2.2) es responsable de pasar cifras correctas según ADR-014: `ingresoPropio` sin `DINERO_RECIBIDO`, `egresos` de flujo de caja (ordinarios + pagos de tarjeta + abonos a deudas), y el gasto por categoría con las compras con tarjeta en su mes de compra y sin `PAGO_TARJETA` ni `ABONO_DEUDA`. Esas reglas ya están cubiertas en `criterios/04-ahorro.md` (CA de 4.3.1); aquí no se vuelven a probar.

### Fuentes

- ADR-0015 (RF-46): las cinco reglas, «si varias categorías se disparan, solo se muestra la de mayor aumento en pesos» y «si los egresos superan el ingreso, no se muestra además "meta en riesgo"». Los detalles (mensajes, casos límite) los fijan estos criterios.
- `criterios/04-ahorro.md`, paquete 4.3.1 (términos que ya existen y **no se redefinen**): `ingresoPropio`, `egresos`, `ahorroDelMes = ingresoPropio − egresos` (puede ser negativo), monto de la meta (`montoMeta`: `valorObjetivo` si es `MONTO_FIJO`; `ingresoPropio × valorObjetivo ÷ 100` si es `PORCENTAJE`) y `disponible = ahorroDelMes − montoMeta`.
- RNF-11: los montos se calculan con precisión completa y solo se redondean al presentarlos (aquí, solo en el texto de `mensaje`).
- `CLAUDE.md` sección 4: `MetasAhorroService.generarRecomendaciones()` figura en el diseño; este paquete entrega la lógica como función pura y 4.2.2 decide cómo la usa el servicio.

### Decisiones aprobadas por el desarrollador (2026-12-01)

El desarrollador aprobó D1 a D12 con la opción recomendada (R) en todas, textos exactos de D3 incluidos: las pruebas comparan el texto del `mensaje`. Las alternativas quedan como registro de lo descartado.

- **D1 — Contrato de nombres y forma de la entrada.** R: archivo `src/ahorro/recomendaciones.ts`, que exporta la función `generarRecomendaciones(entrada)`, la enumeración cerrada `CodigoRecomendacion` y el tipo `Recomendacion`. La entrada es un objeto con:
  - `ingresoPropio: number`
  - `egresos: number`
  - `montoMeta: number | null` (la meta ya convertida a pesos; `null` si el mes no tiene meta)
  - `gastoPorCategoria: Array<{ categoriaId: string, nombre: string, gastoMes: number, gastoMesAnterior: number }>`, una entrada por categoría, con `0` cuando la categoría no tuvo gasto en uno de los dos meses.

  `ahorroDelMes` **no** se recibe: la función lo calcula como `ingresoPropio − egresos`, así la entrada no puede contradecirse. Alternativa: dos listas separadas (mes y mes anterior), que obliga a cruzarlas dentro de la función. Afecta a todos los criterios.
- **D2 — Forma de cada recomendación.** R: `{ codigo, mensaje, datos }` (exactamente esas tres claves). `codigo` es una enumeración cerrada con estos cinco valores: `SIN_META`, `GASTOS_SUPERAN_INGRESO`, `META_EN_RIESGO`, `CATEGORIA_DISPARADA`, `META_CUBIERTA`. `mensaje` es texto en español listo para mostrar. `datos` lleva las cifras **sin redondear** para que el frontend pueda armar su propio texto a partir de `codigo`:
  - `SIN_META`: `{ ahorroDelMes }`
  - `GASTOS_SUPERAN_INGRESO`: `{ ingresoPropio, egresos, exceso }` con `exceso = egresos − ingresoPropio`
  - `META_EN_RIESGO`: `{ montoMeta, ahorroDelMes, faltante }` con `faltante = montoMeta − ahorroDelMes`
  - `CATEGORIA_DISPARADA`: `{ categoriaId, nombre, gastoMes, gastoMesAnterior, aumento, porcentajeAumento }` con `aumento = gastoMes − gastoMesAnterior` y `porcentajeAumento = aumento ÷ gastoMesAnterior × 100`
  - `META_CUBIERTA`: `{ montoMeta, ahorroDelMes, excedente }` con `excedente = ahorroDelMes − montoMeta`

  Afecta a CA-RF46-01 y a todos los que citan `datos`.
- **D3 — Texto de los mensajes y formato de las cifras.** R: los mensajes son fijos (los de abajo); los pesos se redondean al entero (mitad hacia arriba) y se escriben con punto de miles y el signo `$` pegado (`$1.254.700`); el porcentaje se redondea al entero y se escribe con espacio antes del signo (`30 %`, como en ADR-0015). Las cifras de los mensajes nunca son negativas (se usan `exceso`, `faltante` y `aumento`). Textos:
  - `SIN_META`: `No definiste una meta de ahorro para este mes. Define una para saber cuánto puedes gastar sin afectar tu ahorro.`
  - `GASTOS_SUPERAN_INGRESO`: `Este mes tus egresos superan tu ingreso propio en $X.` (X = `exceso`)
  - `META_EN_RIESGO`: `Tu meta de ahorro está en riesgo: te faltan $X para cubrirla.` (X = `faltante`)
  - `CATEGORIA_DISPARADA`: `Tu gasto en N subió $X (P %) frente al mes anterior.` (N = `nombre`, X = `aumento`, P = `porcentajeAumento`)
  - `META_CUBIERTA`: `Tu meta de ahorro de $M ya está cubierta.` (M = `montoMeta`)

  Si el desarrollador cambia la redacción, solo cambian los textos citados en los criterios; el resto sigue igual. Hay que decidir también si los textos exactos se prueban (R: sí, es lo que el usuario lee) o solo `codigo` y `datos`.
- **D4 — Orden de la lista.** R: siempre el de la tabla de ADR-0015: `SIN_META`, `GASTOS_SUPERAN_INGRESO`, `META_EN_RIESGO`, `CATEGORIA_DISPARADA`, `META_CUBIERTA` (las que no aplican se omiten). Es fijo y documentado; el frontend puede reordenar por `codigo`. Alternativa: por urgencia (`GASTOS_SUPERAN_INGRESO` y `META_EN_RIESGO` primero). Afecta a CA-RF46-16 y 25 a 27.
- **D5 — «Lo que queda» y el límite de la meta.** R: «lo que queda después de los egresos» es `ahorroDelMes` (`ingresoPropio − egresos`). `META_EN_RIESGO` si `ahorroDelMes < montoMeta` y `META_CUBIERTA` si `ahorroDelMes ≥ montoMeta`: con exactamente igual, la meta está cubierta (coincide con `disponible = 0` de 4.3.1). Afecta a CA-RF46-09 a 14.
- **D6 — Ingreso propio en cero con egresos.** ADR-0015 dice que «gastas más de lo que ganas» aparece «habiendo ingresos», y también que con egresos mayores al ingreso no se muestra «meta en riesgo»; con ingreso 0 las dos frases se contradicen (ninguna regla hablaría de la meta). R: con `ingresoPropio` 0 no hay `GASTOS_SUPERAN_INGRESO`, y la supresión de `META_EN_RIESGO` solo aplica **cuando sí se muestra** `GASTOS_SUPERAN_INGRESO`; así, con ingreso 0 y una meta, el usuario sí ve que la meta está en riesgo. Alternativa (lectura literal): con egresos mayores que el ingreso nunca hay `META_EN_RIESGO`, aunque el ingreso sea 0; entonces CA-RF46-07 devolvería lista vacía. Afecta a CA-RF46-07 y 08.
- **D7 — Meta con monto 0.** Una meta `PORCENTAJE` sobre un ingreso propio de 0 da `montoMeta` 0 (el esquema no admite `valorObjetivo` 0, pero el monto convertido sí puede ser 0). R: una meta de monto 0 no tiene nada que cubrir ni que definir, así que **no** genera `SIN_META`, `META_EN_RIESGO` ni `META_CUBIERTA`; las reglas de gasto (`GASTOS_SUPERAN_INGRESO`, `CATEGORIA_DISPARADA`) siguen aplicando. Alternativa: tratarla como una meta normal (cubierta si `ahorroDelMes ≥ 0`, en riesgo si es negativo), que daría «meta cubierta de $0» con ingreso 0. Afecta a CA-RF46-15 y 16.
- **D8 — Categoría sin gasto el mes anterior.** R: no hay con qué comparar (el aumento relativo sería una división por cero), así que no se dispara, sea cual sea el gasto del mes. Alternativa: tratar cualquier gasto nuevo como disparado (aumento infinito). Afecta a CA-RF46-20.
- **D9 — El umbral del 30 % es inclusivo y exacto.** R: una categoría se dispara si `gastoMes ≥ gastoMesAnterior × 1,30` (30 % o más, como dice ADR-0015) y `gastoMesAnterior > 0`; un gasto que sube o se queda igual no cuenta, ni uno que baja. El límite debe resolverse sin errores de coma flotante en los valores de los ejemplos. Afecta a CA-RF46-18, 19 y 21.
- **D10 — Empate entre categorías.** Si dos categorías disparadas tienen exactamente el mismo aumento en pesos, R: gana la que viene **primero en la lista de entrada** (la función no ordena ni compara nombres). Alternativa: orden alfabético por `nombre`. El servicio de 4.2.2 tendría que pasar las categorías en un orden estable para que el resultado no cambie entre consultas. Afecta a CA-RF46-23.
- **D11 — Mes sin movimiento.** R: no hay un caso especial: `SIN_META` aparece siempre que no haya meta (aunque el mes no tenga ni un movimiento, porque la recomendación es justamente definirla), y con una meta de monto mayor que 0 siempre aparece una de `META_EN_RIESGO` o `META_CUBIERTA`. La lista vacía solo ocurre cuando ninguna regla aplica (por ejemplo, meta de monto 0 sin otros avisos). Alternativa: devolver lista vacía cuando el mes no tiene ningún movimiento. Afecta a CA-RF46-04 y 11.
- **D12 — Entrada confiable y pureza.** R: la función no valida su entrada (cifras no negativas y números finitos las garantiza el servicio que la llama) y no hay criterios para entradas inválidas; lo que sí se exige es que no modifique la entrada y devuelva siempre lo mismo para la misma entrada (CA-RF46-02). Alternativa: que lance un error con cifras negativas o `NaN`.

> Decisión aprobada (sin monto mínimo, R): ni ADR-0015 ni los RF fijan un monto mínimo para que una categoría se dispare (un gasto de $100 que sube a $130 es +30 %). R: sin mínimo, tal como está escrita la regla. Si el desarrollador quiere uno, hay que definirlo y agregar un criterio.

### Contexto de los ejemplos

Salvo que un criterio diga otra cosa, «el mes base» es el de `criterios/04-ahorro.md` (4.3.1): `ingresoPropio` 3.000.000, `egresos` 2.700.000, `ahorroDelMes` 300.000. Cuando un criterio dice «con meta de 250.000», es `montoMeta` 250.000 (cubierta, `excedente` 50.000). Los criterios de categoría usan ese mes base con meta de 250.000 y `gastoPorCategoria` solo con las categorías que mencionan, salvo que digan otra cosa. «Lista» es el arreglo que devuelve la función; «exactamente» significa que no trae ninguna otra recomendación.

---

## RF-46 — Recomendaciones sobre el ahorro del mes

### Forma de la respuesta

#### CA-RF46-01 — Cada recomendación tiene código, mensaje y datos

- **Dado** el mes base con meta de 250.000 y la categoría `Mercado` de 400.000 a 600.000
- **Cuando** se genera la lista
- **Entonces** devuelve un arreglo cuyos elementos tienen exactamente las claves `codigo`, `mensaje` y `datos`; `codigo` es uno de los cinco valores de la enumeración cerrada `CodigoRecomendacion` (`SIN_META`, `GASTOS_SUPERAN_INGRESO`, `META_EN_RIESGO`, `CATEGORIA_DISPARADA`, `META_CUBIERTA`, y ningún otro), `mensaje` es un texto no vacío y `datos` un objeto con las cifras de D2

#### CA-RF46-02 — Es pura: no cambia la entrada y da siempre lo mismo

- **Dado** una entrada completa (mes base, meta de 250.000, `Mercado` de 400.000 a 600.000) con todos sus objetos y arreglos congelados
- **Cuando** se genera la lista dos veces, la segunda con el reloj del sistema fijado en otra fecha
- **Entonces** no lanza error por intentar modificar la entrada, ambas listas son idénticas en valor y la entrada queda igual que al principio (la función no recibe fecha ni periodo y no depende del reloj)

### Regla 1 — Sin meta

#### CA-RF46-03 — Sin meta se recomienda definir una

- **Dado** el mes base con `montoMeta` `null` y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente `[ { codigo: 'SIN_META', mensaje: 'No definiste una meta de ahorro para este mes. Define una para saber cuánto puedes gastar sin afectar tu ahorro.', datos: { ahorroDelMes: 300000 } } ]`

#### CA-RF46-04 — Un mes sin ningún movimiento y sin meta también recomienda definirla

- **Dado** `ingresoPropio` 0, `egresos` 0, `montoMeta` `null` y `gastoPorCategoria` vacío
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `SIN_META` con `datos.ahorroDelMes` 0 (D11)

### Regla 2 — Gastas más de lo que ganas

#### CA-RF46-05 — Los egresos superan el ingreso propio

- **Dado** `ingresoPropio` 2.000.000, `egresos` 2.350.000,5, meta de 100.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `GASTOS_SUPERAN_INGRESO` con `datos` `{ ingresoPropio: 2000000, egresos: 2350000.5, exceso: 350000.5 }` y `mensaje` `Este mes tus egresos superan tu ingreso propio en $350.001.`; no hay `META_EN_RIESGO` aunque `ahorroDelMes` (−350.000,5) no cubra la meta

#### CA-RF46-06 — Egresos iguales al ingreso propio no son «gastar más»

- **Dado** `ingresoPropio` 2.000.000, `egresos` 2.000.000, meta de 100.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `META_EN_RIESGO` con `datos` `{ montoMeta: 100000, ahorroDelMes: 0, faltante: 100000 }` y ningún `GASTOS_SUPERAN_INGRESO`

#### CA-RF46-07 — Con ingreso propio en cero no hay «gastas más», pero la meta sí está en riesgo

- **Dado** `ingresoPropio` 0, `egresos` 500.000, meta de 100.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `META_EN_RIESGO` con `datos` `{ montoMeta: 100000, ahorroDelMes: -500000, faltante: 600000 }` y `mensaje` `Tu meta de ahorro está en riesgo: te faltan $600.000 para cubrirla.`; no hay `GASTOS_SUPERAN_INGRESO` porque no hay ingresos (D6)

#### CA-RF46-08 — Con ingreso propio en cero, egresos y sin meta, solo se pide definirla

- **Dado** `ingresoPropio` 0, `egresos` 500.000, `montoMeta` `null` y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `SIN_META` con `datos.ahorroDelMes` −500000 y ningún `GASTOS_SUPERAN_INGRESO` (D6)

### Regla 3 — Meta en riesgo

#### CA-RF46-09 — Lo que queda no cubre la meta

- **Dado** el mes base (`ahorroDelMes` 300.000) con meta de 600.000 (por ejemplo, 20 % del ingreso propio de 3.000.000) y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `META_EN_RIESGO` con `datos` `{ montoMeta: 600000, ahorroDelMes: 300000, faltante: 300000 }` y `mensaje` `Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.`

#### CA-RF46-10 — Un solo peso por debajo de la meta ya es riesgo

- **Dado** el mes base con meta de 300.001 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `META_EN_RIESGO` con `faltante` 1 y `mensaje` `Tu meta de ahorro está en riesgo: te faltan $1 para cubrirla.`

#### CA-RF46-11 — Un mes sin movimiento con meta también está en riesgo

- **Dado** `ingresoPropio` 0, `egresos` 0, meta de 300.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `META_EN_RIESGO` con `datos` `{ montoMeta: 300000, ahorroDelMes: 0, faltante: 300000 }` (D11)

### Regla 5 — Meta cubierta

#### CA-RF46-12 — Lo que queda supera la meta

- **Dado** `ingresoPropio` 3.000.000, `egresos` 2.300.000 (`ahorroDelMes` 700.000), meta de 600.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `META_CUBIERTA` con `datos` `{ montoMeta: 600000, ahorroDelMes: 700000, excedente: 100000 }` y `mensaje` `Tu meta de ahorro de $600.000 ya está cubierta.`

#### CA-RF46-13 — Lo que queda es exactamente la meta: está cubierta

- **Dado** el mes base (`ahorroDelMes` 300.000) con meta de 300.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `META_CUBIERTA` con `excedente` 0 y ningún `META_EN_RIESGO` (D5)

#### CA-RF46-14 — Sin egresos, la meta queda cubierta

- **Dado** `ingresoPropio` 3.000.000, `egresos` 0, meta de 600.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `META_CUBIERTA` con `excedente` 2.400.000 y ningún `GASTOS_SUPERAN_INGRESO`

### Meta con monto 0

#### CA-RF46-15 — Una meta de monto 0 no genera avisos de meta

- **Dado** el mes base con `montoMeta` 0 y sin categorías, y en otro caso `ingresoPropio` 0, `egresos` 0 con `montoMeta` 0
- **Cuando** se genera la lista en cada caso
- **Entonces** ambas devuelven la lista vacía `[]`: ni `SIN_META` (la meta existe), ni `META_EN_RIESGO` ni `META_CUBIERTA` (D7)

#### CA-RF46-16 — Con meta de monto 0, los avisos de gasto siguen funcionando

- **Dado** `ingresoPropio` 1.000.000, `egresos` 1.200.000, `montoMeta` 0 y la categoría `Mercado` de 100.000 a 200.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente, en este orden, `GASTOS_SUPERAN_INGRESO` (`exceso` 200.000) y `CATEGORIA_DISPARADA` (`Mercado`), sin ninguna recomendación de meta (D7)

### Regla 4 — Categoría disparada

#### CA-RF46-17 — Una categoría que sube más del 30 % se avisa

- **Dado** el mes base con meta de 250.000 y la categoría `Mercado` (`categoriaId` `cat-mercado`) con `gastoMesAnterior` 400.000 y `gastoMes` 600.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente, en este orden, un `CATEGORIA_DISPARADA` y un `META_CUBIERTA`; el primero tiene `datos` `{ categoriaId: 'cat-mercado', nombre: 'Mercado', gastoMes: 600000, gastoMesAnterior: 400000, aumento: 200000, porcentajeAumento: 50 }` y `mensaje` `Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.`

#### CA-RF46-18 — Un aumento de exactamente 30 % ya dispara

- **Dado** el mes base con meta de 250.000 y una categoría con `gastoMesAnterior` 200.000 y `gastoMes` 260.000
- **Cuando** se genera la lista
- **Entonces** incluye un `CATEGORIA_DISPARADA` con `aumento` 60.000 y `porcentajeAumento` 30 (D9: «30 % o más»)

#### CA-RF46-19 — Un aumento un peso por debajo del 30 % no dispara

- **Dado** el mes base con meta de 250.000 y una categoría con `gastoMesAnterior` 200.000 y `gastoMes` 259.999
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente `[ META_CUBIERTA ]`, sin `CATEGORIA_DISPARADA`

#### CA-RF46-20 — Sin gasto el mes anterior no hay con qué comparar

- **Dado** el mes base con meta de 250.000 y una categoría con `gastoMesAnterior` 0 y `gastoMes` 150.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente `[ META_CUBIERTA ]`, sin `CATEGORIA_DISPARADA` y sin error por dividir entre cero (D8)

#### CA-RF46-21 — Un gasto que baja o se queda igual no dispara

- **Dado** el mes base con meta de 250.000 y tres categorías: una con `gastoMesAnterior` 400.000 y `gastoMes` 300.000, otra con 400.000 y 400.000, y otra con `gastoMesAnterior` 100.000 y `gastoMes` 0
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente `[ META_CUBIERTA ]`

#### CA-RF46-22 — Si varias se disparan, solo se avisa la de mayor aumento en pesos

- **Dado** el mes base con meta de 250.000 y cuatro categorías: `Transporte` de 50.000 a 200.000 (+150.000, 300 %), `Arriendo` de 1.000.000 a 1.300.000 (+300.000, 30 %), `Mercado` de 400.000 a 560.000 (+160.000, 40 %) y `Ocio` de 100.000 a 120.000 (+20.000, 20 %, no se dispara)
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `CATEGORIA_DISPARADA` (más el `META_CUBIERTA`) y es el de `Arriendo` (`aumento` 300.000, `porcentajeAumento` 30), aunque otras tengan mayor porcentaje

#### CA-RF46-23 — Con empate en pesos gana la primera de la entrada

- **Dado** el mes base con meta de 250.000 y dos categorías disparadas con el mismo aumento de 100.000: `Salud` de 300.000 a 400.000 (33,33 %) y `Mercado` de 100.000 a 200.000 (100 %)
- **Cuando** se genera la lista con `Salud` primero y, en otra llamada, con `Mercado` primero
- **Entonces** la primera llamada avisa `Salud` y la segunda avisa `Mercado`; en ambas hay un solo `CATEGORIA_DISPARADA` (D10)

#### CA-RF46-24 — El porcentaje del mensaje se redondea y el de `datos` no

- **Dado** el mes base con meta de 250.000 y la categoría `Mercado` de 300.000 a 400.000
- **Cuando** se genera la lista
- **Entonces** el `CATEGORIA_DISPARADA` tiene `datos.aumento` 100.000, `datos.porcentajeAumento` igual a 33,3333… (`toBeCloseTo(33.3333, 4)`) y `mensaje` `Tu gasto en Mercado subió $100.000 (33 %) frente al mes anterior.`

### Varios avisos a la vez y orden

#### CA-RF46-25 — Sin meta, gastando más de lo que ganas y con una categoría disparada

- **Dado** `ingresoPropio` 1.000.000, `egresos` 1.200.000, `montoMeta` `null` y la categoría `Mercado` de 100.000 a 200.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente tres recomendaciones, en este orden: `SIN_META` (`ahorroDelMes` −200000), `GASTOS_SUPERAN_INGRESO` (`exceso` 200000) y `CATEGORIA_DISPARADA` (`Mercado`, `aumento` 100000, `porcentajeAumento` 100) (D4)

#### CA-RF46-26 — Meta en riesgo y categoría disparada

- **Dado** el mes base con meta de 600.000 y la categoría `Mercado` de 400.000 a 600.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente, en este orden, `META_EN_RIESGO` (`faltante` 300.000) y `CATEGORIA_DISPARADA` (`Mercado`)

#### CA-RF46-27 — Gastando más de lo que ganas con meta: no se suma «meta en riesgo»

- **Dado** `ingresoPropio` 2.000.000, `egresos` 2.500.000, meta de 400.000 y la categoría `Ocio` de 200.000 a 300.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente, en este orden, `GASTOS_SUPERAN_INGRESO` (`exceso` 500.000) y `CATEGORIA_DISPARADA` (`Ocio`, `aumento` 100.000, `porcentajeAumento` 50); no hay `META_EN_RIESGO` ni `META_CUBIERTA`

### Cifras sin redondear y mensajes redondeados (RNF-11)

#### CA-RF46-28 — `datos` conserva los decimales y el mensaje los redondea

- **Dado** `ingresoPropio` 3.000.000,25, `egresos` 2.700.000, meta de 600.000,5 y sin categorías
- **Cuando** se genera la lista
- **Entonces** el `META_EN_RIESGO` tiene `datos` `{ montoMeta: 600000.5, ahorroDelMes: 300000.25, faltante: 300000.25 }` (sin redondear) y `mensaje` `Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.`

#### CA-RF46-29 — Los pesos del mensaje llevan punto de miles

- **Dado** el mes base con meta de 1.554.700 y sin categorías
- **Cuando** se genera la lista
- **Entonces** el `META_EN_RIESGO` tiene `faltante` 1.254.700 y `mensaje` `Tu meta de ahorro está en riesgo: te faltan $1.254.700 para cubrirla.`


### Agregados en refuerzo (pendientes de aprobación)

> Agregado en refuerzo: los dos criterios siguientes aún no están aprobados por el desarrollador (pendiente de aprobación). Verifican comportamientos ya fijados por D5/D6/D7 y ADR-0015 que ningún criterio anterior comprobaba.

#### CA-RF46-30 — Entre varias categorías disparadas gana la de mayor aumento aunque no sea la primera

- **Dado** el mes base con meta de 250.000 y dos categorías disparadas: `Arriendo` de 1.000.000 a 1.300.000 (+300.000, 30 %) y `Mercado` de 400.000 a 800.000 (+400.000, 100 %)
- **Cuando** se genera la lista con `Arriendo` primero y, en otra llamada, con `Mercado` primero
- **Entonces** en ambas hay un solo `CATEGORIA_DISPARADA` y es el de `Mercado` (`aumento` 400.000, `porcentajeAumento` 100): se elige por mayor aumento en pesos, no por posición en la entrada (ADR-0015)

#### CA-RF46-31 — Meta de monto 0 con ahorro del mes negativo no genera aviso de meta

- **Dado** `ingresoPropio` 0, `egresos` 500.000, `montoMeta` 0 y sin categorías (`ahorroDelMes` −500.000)
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente la lista vacía `[]`: ni `META_EN_RIESGO` (D7: una meta de monto 0 no tiene nada que cubrir, aunque `ahorroDelMes` sea menor que 0), ni `GASTOS_SUPERAN_INGRESO` (D6: con ingreso propio 0 no aplica), ni `SIN_META` (la meta existe)
