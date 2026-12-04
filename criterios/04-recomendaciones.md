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


### Agregados en refuerzo (aprobado 2026-12-01)

> Agregado en refuerzo (aprobado 2026-12-01): los dos criterios siguientes fueron aprobados por el desarrollador. Verifican comportamientos ya fijados por D5/D6/D7 y ADR-0015 que ningún criterio anterior comprobaba.

#### CA-RF46-30 — Entre varias categorías disparadas gana la de mayor aumento aunque no sea la primera

- **Dado** el mes base con meta de 250.000 y dos categorías disparadas: `Arriendo` de 1.000.000 a 1.300.000 (+300.000, 30 %) y `Mercado` de 400.000 a 800.000 (+400.000, 100 %)
- **Cuando** se genera la lista con `Arriendo` primero y, en otra llamada, con `Mercado` primero
- **Entonces** en ambas hay un solo `CATEGORIA_DISPARADA` y es el de `Mercado` (`aumento` 400.000, `porcentajeAumento` 100): se elige por mayor aumento en pesos, no por posición en la entrada (ADR-0015)

#### CA-RF46-31 — Meta de monto 0 con ahorro del mes negativo no genera aviso de meta

- **Dado** `ingresoPropio` 0, `egresos` 500.000, `montoMeta` 0 y sin categorías (`ahorroDelMes` −500.000)
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente la lista vacía `[]`: ni `META_EN_RIESGO` (D7: una meta de monto 0 no tiene nada que cubrir, aunque `ahorroDelMes` sea menor que 0), ni `GASTOS_SUPERAN_INGRESO` (D6: con ingreso propio 0 no aplica), ni `SIN_META` (la meta existe)

---

## Paquete 4.2.2 — Endpoint de recomendaciones de ahorro (RF-46)

Estado: Aprobado (2026-12-01)

### Alcance

Entra **solo el endpoint** `GET /ahorro/recomendaciones`: lee las cifras del mes que ya existen (transacciones, metas y categorías), las entrega a la función `generarRecomendaciones` de 4.2.1 y responde su resultado. Las reglas, los textos y el orden de la lista **no se vuelven a probar** aquí: son los de CA-RF46-01 a 31. Estos criterios verifican que el endpoint las alimenta con las cifras correctas, aplica las convenciones de mes y de zona horaria de `GET /ahorro/progreso`, aísla a cada usuario y se documenta bien. **No** entran: el componente visual (4.2.3, frontend), el porcentaje del ingreso comprometido ni el presupuesto (módulo 7), ni las alertas o notificaciones (ADR-0015).

### Fuentes

- ADR-0015 (RF-46): «calculadas al consultar y sin guardarse»; ADR-014 (flujo de caja y gasto por categoría).
- `criterios/04-recomendaciones.md`, paquete 4.2.1 (D1 a D12): contrato de la entrada y forma de cada recomendación. Los criterios de 4.2.1 dicen que quien llama a la función pasa `ingresoPropio` sin `DINERO_RECIBIDO`, `egresos` de flujo de caja y el gasto por categoría según ADR-014; este paquete es ese «quien llama».
- `criterios/04-ahorro.md`, paquete 4.3.1 (CA-RF22-01 a 25): `GET /ahorro/progreso`, cuyas cifras (`ingresoPropio`, `egresos`, `ahorroDelMes`, `montoMeta`) y convenciones de mes, zona horaria y errores se reutilizan sin cambios.
- `criterios/03-reportes.md`, paquete 3.1.2 (CA-RF18): `GET /reportes/categorias`, de donde sale el gasto por categoría.
- `criterios/08-errores.md` (8.3.8): formato estándar de errores con `code` y `action`.

### Contrato propuesto (lo consumirá el frontend en 4.2.3)

`GET /ahorro/recomendaciones` — requiere `Authorization: Bearer <accessToken>`; query opcional `mes=YYYY-MM`; sin `mes`, el mes actual según el header opcional `X-Zona-Horaria` (UTC si no se envía). No acepta `desde`/`hasta` ni otros parámetros. Solo lee: no es un `POST`, no lleva `@Idempotente()` ni `Idempotency-Key`. Responde `200`:

```json
{
  "periodo": "2026-11",
  "recomendaciones": [
    {
      "codigo": "CATEGORIA_DISPARADA",
      "mensaje": "Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.",
      "datos": { "categoriaId": "66a0b3c4d5e6f70012ab34cd", "nombre": "Mercado", "gastoMes": 600000, "gastoMesAnterior": 400000, "aumento": 200000, "porcentajeAumento": 50 }
    },
    {
      "codigo": "META_CUBIERTA",
      "mensaje": "Tu meta de ahorro de $250.000 ya está cubierta.",
      "datos": { "montoMeta": 250000, "ahorroDelMes": 300000, "excedente": 50000 }
    }
  ]
}
```

`recomendaciones` es exactamente la lista que devuelve la función de 4.2.1 con las cifras de ese mes (vacía si ninguna regla aplica).

### Decisiones aprobadas por el desarrollador (E1 a E6, 2026-12-01)

El desarrollador aprobó E1 a E6 con la opción recomendada (R) en todas. Las alternativas quedan como registro de lo descartado.

> Decisión aprobada E1 — **compras con tarjeta en el gasto por categoría.** ADR-014 y `CLAUDE.md` dicen que las compras de `comprascredito` cuentan por su categoría en el mes de la compra, pero hoy `GET /reportes/categorias` solo suma egresos ordinarios de `transacciones` (decisión (2) de 3.1.2, que anticipó este cambio «cuando exista el módulo de tarjetas»). Los criterios de 4.2.1 suponen que el servicio pasa las compras con tarjeta. **Opciones:** (R) la regla usa **exactamente las mismas cifras** que `GET /reportes/categorias` (hoy sin compras con tarjeta), de modo que el aviso coincide con lo que el usuario ve en sus reportes; incluir las compras con tarjeta se resuelve en un paquete aparte para ambos endpoints a la vez, y entonces se corrige CA-RF18-08 (`total` ya no sería igual a `egresos`). (B) incluirlas ya en este paquete: hay que sumar `comprascredito` por mes de compra y categoría **y** cambiar `GET /reportes/categorias` y la comparación por categoría para que no se contradigan (o aceptar que el aviso no coincida con el reporte); crece el paquete, se reabren los criterios de 3.1.2/3.2 y hay que decidir qué fecha y qué monto de la compra cuentan (valor total, no cuota). Costo de R: hasta ese paquete, quien gasta con tarjeta no recibe avisos de categoría por esos gastos. Afecta a CA-RF46-47 y 57.
> Decisión aprobada E2 — **la entrada «Sin categoría»** (`categoriaId` `null`) del reporte por categoría. **Opciones:** (R) se excluye de la regla: no se le puede decir al usuario «tu gasto en Sin categoría subió» ni tiene `categoriaId` que enviar al frontend. (B) entra como cualquier otra, con `categoriaId` `null` (rompería el contrato de D1, que pide `categoriaId` texto). Afecta a CA-RF46-53.
> Decisión aprobada E3 — **mes futuro o sin ningún movimiento ni meta.** **Opciones:** (R) responde `200` con la lista que las reglas den (normalmente solo `SIN_META`), igual que `GET /ahorro/progreso` (CA-RF22-09), sin importar qué tan lejano sea el mes. (B) `404`, descartada: no es un recurso que «no exista», es un cálculo. Afecta a CA-RF46-41 y 42.
> Decisión aprobada E4 — **mes anterior.** R: es el **mes calendario anterior** al consultado (enero → diciembre del año previo), no «los 30 días anteriores» ni el último mes con datos. Con un mes anterior sin gasto en una categoría, esa categoría no se dispara (D8). Afecta a CA-RF46-49 a 52.
> Decisión aprobada E5 — **orden de las categorías que se pasan a la función** (en un empate de aumento en pesos gana la primera, D10). **Opciones:** (R) el orden de `GET /reportes/categorias`: mayor gasto del mes primero y, con el mismo gasto, nombre en orden alfabético del español; las categorías sin gasto el mes consultado van después, también por nombre. Es estable y se puede explicar. (B) alfabético por nombre solamente. Afecta a CA-RF46-55.
> Decisión aprobada E6 — **qué incluye la respuesta.** R: solo `periodo` y `recomendaciones`; las cifras base (ingreso, egresos, meta) ya las entrega `GET /ahorro/progreso` y repetirlas duplicaría contrato. Alternativa: incluir también un resumen de cifras. Afecta a CA-RF46-32.

### Mes base de los ejemplos

Salvo que un criterio diga otra cosa, «el mes base» es `2026-11` del usuario A con las transacciones del mes base de 4.3.1 (`ingresoPropio` 3.000.000, `egresos` 2.700.000, `ahorroDelMes` 300.000), donde el arriendo de 1.200.000 es de la categoría personal `Arriendo` y el mercado de 600.000 es de la categoría personal `Mercado`. **Octubre de 2026 no tiene movimientos** salvo que se diga lo contrario (así ninguna categoría se dispara). «Con meta de 250.000» es una meta `MONTO_FIJO` de 250.000 para el mes consultado. Los gastos de categoría de un mes anterior son egresos `ORDINARIO` de esa categoría. «Responde exactamente» significa `200` y que la lista no trae otra recomendación.

---

## RF-46 — Endpoint de recomendaciones

### Contrato, sesión y parámetros

#### CA-RF46-32 — La respuesta tiene exactamente `periodo` y `recomendaciones`

- **Dado** el mes base con meta de 250.000 y `Mercado` de 400.000 en octubre
- **Cuando** el usuario consulta `GET /ahorro/recomendaciones?mes=2026-11`
- **Entonces** responde `200` con exactamente las claves `periodo` (`"2026-11"`) y `recomendaciones` (un arreglo); cada recomendación tiene exactamente `codigo`, `mensaje` y `datos`, los montos de `datos` son números (no textos) y no aparecen `usuarioId`, `_id` ni `__v` en ningún nivel (E6)

#### CA-RF46-33 — Sin sesión válida responde 401

- **Dado** un usuario sin sesión, con un token inválido o con uno vencido
- **Cuando** consulta `GET /ahorro/recomendaciones`
- **Entonces** responde `401` con el formato estándar (`code` `SESION_INVALIDA`, `action` «Vuelve a iniciar sesión») y sin datos de nadie

#### CA-RF46-34 — Parámetros inválidos

- **Dado** un usuario con sesión
- **Cuando** consulta `GET /ahorro/recomendaciones` con `mes=2026-13`, `mes=noviembre`, `mes=2026-1`, con `desde=2026-11-01&hasta=2026-11-30`, con un parámetro desconocido, o con `X-Zona-Horaria: No/Existe` (también cuando se envía un `mes` válido)
- **Entonces** responde `400` con el formato estándar (`message` arreglo, `code` `VALIDACION`, `action` «Revisa los datos marcados») y no calcula nada

#### CA-RF46-35 — Un `mes` explícito calcula ese mes

- **Dado** el mes base con meta de 250.000 y, además, un egreso ordinario de 900.000 el 1 de diciembre de 2026
- **Cuando** consulta `GET /ahorro/recomendaciones?mes=2026-11`
- **Entonces** responde exactamente un `META_CUBIERTA` con `ahorroDelMes` 300.000 y `periodo` `"2026-11"` (el egreso de diciembre no cuenta; los extremos del mes, 1 y 30, sí)

#### CA-RF46-36 — Sin `mes`, el mes actual según la zona horaria del usuario

- **Dado** que en UTC es el 1 de diciembre de 2026 a las 03:00 (en Bogotá todavía es el 30 de noviembre, 10:00 p. m.), el mes base, una meta de monto fijo de 300.000 para `2026-11` y otra de 100.000 para `2026-12`
- **Cuando** consulta `GET /ahorro/recomendaciones` con `X-Zona-Horaria: America/Bogota`, y luego sin el header
- **Entonces** con el header `periodo` es `"2026-11"` y responde exactamente un `META_CUBIERTA` con `montoMeta` 300.000 y `excedente` 0; sin el header (UTC) `periodo` es `"2026-12"` y responde exactamente un `META_EN_RIESGO` con `montoMeta` 100.000 y `faltante` 100.000; con `mes=2026-12` explícito y el header de Bogotá, `periodo` es `"2026-12"` (la zona solo decide el mes actual)

### Cifras del mes: ingreso propio, egresos y meta

#### CA-RF46-37 — Mes con meta cubierta

- **Dado** el mes base con meta de 250.000
- **Cuando** consulta `GET /ahorro/recomendaciones?mes=2026-11`
- **Entonces** responde exactamente `[ META_CUBIERTA ]` con `datos` `{ montoMeta: 250000, ahorroDelMes: 300000, excedente: 50000 }` y `mensaje` `Tu meta de ahorro de $250.000 ya está cubierta.`

#### CA-RF46-38 — Mes sin meta

- **Dado** el mes base y ninguna meta para `2026-11`
- **Cuando** consulta el mes
- **Entonces** responde exactamente `[ SIN_META ]` con `datos` `{ ahorroDelMes: 300000 }` y el `mensaje` de CA-RF46-03

#### CA-RF46-39 — La meta de porcentaje se calcula sobre el ingreso propio, sin el dinero recibido

- **Dado** el mes base (incluye un préstamo recibido de 500.000 como `DINERO_RECIBIDO`) y una meta `PORCENTAJE` de 20
- **Cuando** consulta el mes
- **Entonces** responde exactamente un `META_EN_RIESGO` con `datos` `{ montoMeta: 600000, ahorroDelMes: 300000, faltante: 300000 }` (20 % de 3.000.000, no de 3.500.000) y `mensaje` `Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.`

#### CA-RF46-40 — La meta de otro mes no se usa

- **Dado** el mes base y una meta de 250.000 solo para `2026-12`
- **Cuando** consulta `2026-11` y luego `2026-12`
- **Entonces** `2026-11` responde exactamente `[ SIN_META ]`; `2026-12` (sin movimientos) responde exactamente un `META_EN_RIESGO` con `montoMeta` 250.000 y `faltante` 250.000

#### CA-RF46-41 — Una meta de monto 0 no es «sin meta» y la lista vacía es un `200`

- **Dado** una meta `PORCENTAJE` de 20 para `2026-11` y ninguna transacción ese mes (el monto de la meta es 0)
- **Cuando** consulta `2026-11`
- **Entonces** responde `200` con `recomendaciones` `[]`: ni `SIN_META` (la meta existe) ni aviso de meta (D7); no es un `404` (E3)

#### CA-RF46-42 — Un mes futuro o sin ningún movimiento ni meta responde `200`

- **Dado** que el usuario no tiene transacciones ni meta para `2031-05`
- **Cuando** consulta `2031-05`
- **Entonces** responde `200` con `periodo` `"2031-05"` y exactamente `[ SIN_META ]` con `datos` `{ ahorroDelMes: 0 }`; no es un `404` (E3, D11)

#### CA-RF46-43 — Las cifras son las de `GET /ahorro/progreso`

- **Dado** el mes base con una meta `PORCENTAJE` de 20
- **Cuando** consulta `GET /ahorro/progreso?mes=2026-11` y `GET /ahorro/recomendaciones?mes=2026-11`
- **Entonces** `datos.ahorroDelMes` es igual a `ahorroDelMes` del progreso y `datos.montoMeta` es igual a `meta.montoMeta` (una sola regla de flujo de caja y una sola conversión de la meta a pesos, sin duplicarlas)

#### CA-RF46-44 — Los pagos de tarjeta y los abonos cuentan como egresos; el dinero recibido no es ingreso propio

- **Dado** el mes `2026-11` con un ingreso ordinario de 1.000.000, un `PAGO_TARJETA` de 800.000, un `ABONO_DEUDA` de 300.000, un préstamo recibido de 500.000 (`DINERO_RECIBIDO`) y ninguna meta
- **Cuando** consulta el mes
- **Entonces** responde exactamente, en este orden, `SIN_META` (`ahorroDelMes` −100.000) y `GASTOS_SUPERAN_INGRESO` con `datos` `{ ingresoPropio: 1000000, egresos: 1100000, exceso: 100000 }` y `mensaje` `Este mes tus egresos superan tu ingreso propio en $100.000.` (ADR-014: el préstamo no suma al ingreso propio ni tapa el exceso)

#### CA-RF46-45 — `datos` conserva la precisión completa y el `mensaje` la redondea (RNF-11)

- **Dado** un ingreso ordinario de 1.254.700, un `PAGO_TARJETA` de 119.802,13 (la cuota de referencia: $1.254.700 a 12 cuotas con E.A. 29,21 %) y una meta de 1.200.000 en `2026-11`
- **Cuando** consulta el mes
- **Entonces** responde exactamente un `META_EN_RIESGO` con `datos.ahorroDelMes` 1.134.897,87 y `datos.faltante` 65.102,13 (con `toBeCloseTo(…, 2)`; sin redondear al peso) y `mensaje` `Tu meta de ahorro está en riesgo: te faltan $65.102 para cubrirla.`

### Gasto por categoría y mes anterior

#### CA-RF46-46 — Una categoría que sube 30 % o más frente al mes anterior se avisa

- **Dado** el mes base con meta de 250.000 y, en octubre de 2026, un egreso ordinario de `Mercado` de 400.000
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente, en este orden, `CATEGORIA_DISPARADA` y `META_CUBIERTA`; el primero tiene `datos` `{ categoriaId: <id de Mercado>, nombre: 'Mercado', gastoMes: 600000, gastoMesAnterior: 400000, aumento: 200000, porcentajeAumento: 50 }` y `mensaje` `Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.`

#### CA-RF46-47 — El gasto por categoría es el de `GET /reportes/categorias` de cada mes

- **Dado** el mes base con meta de 250.000 y `Mercado` de 400.000 en octubre; además, un `PAGO_TARJETA` de 900.000 en octubre y un `ABONO_DEUDA` de 800.000 en noviembre (sin categoría)
- **Cuando** consulta `GET /reportes/categorias` de `2026-10` y de `2026-11`, y luego `GET /ahorro/recomendaciones?mes=2026-11`
- **Entonces** `datos.gastoMesAnterior` (400.000) es el `total` de `Mercado` en el reporte de octubre y `datos.gastoMes` (600.000) el de noviembre; los pagos de tarjeta y los abonos no son gasto por categoría (ADR-014) y no cambian el resultado. (Las compras con tarjeta dependen de E1: ver CA-RF46-57)

#### CA-RF46-48 — El umbral de 30 % es exacto en el endpoint

- **Dado** el mes base con meta de 250.000 al que se le suma un egreso ordinario de `Hogar` de 260.000 en noviembre (con un ingreso ordinario adicional del mismo monto, para que `ahorroDelMes` siga en 300.000) y `Hogar` de 200.000 en octubre; y, en otro caso, lo mismo con `Hogar` de 259.999 en noviembre
- **Cuando** consulta `2026-11` en cada caso
- **Entonces** el primero incluye un `CATEGORIA_DISPARADA` con `aumento` 60.000 y `porcentajeAumento` 30; el segundo responde exactamente `[ META_CUBIERTA ]` (un peso por debajo, no dispara)

#### CA-RF46-49 — Solo cuenta el mes calendario anterior

- **Dado** el mes base con meta de 250.000, `Mercado` de 1.000.000 en septiembre de 2026, sin gasto de `Mercado` en octubre y 600.000 en noviembre
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ META_CUBIERTA ]`: sin gasto en octubre no hay con qué comparar (D8, E4) y septiembre no se usa

#### CA-RF46-50 — En enero el mes anterior es diciembre del año previo

- **Dado** la categoría `Mercado` con 1.000.000 en noviembre de 2026, 400.000 en diciembre de 2026 y 600.000 en enero de 2027, sin meta
- **Cuando** consulta `GET /ahorro/recomendaciones?mes=2027-01`
- **Entonces** incluye un `CATEGORIA_DISPARADA` de `Mercado` con `gastoMesAnterior` 400.000, `gastoMes` 600.000 y `porcentajeAumento` 50 (E4)

#### CA-RF46-51 — Los extremos de fin de mes y febrero bisiesto

- **Dado** la categoría `Mercado` con egresos de 100.000 el 1 de febrero de 2028 y 300.000 el 29 de febrero de 2028 (400.000 en el mes), y de 600.000 el 31 de marzo de 2028, sin meta
- **Cuando** consulta `GET /ahorro/recomendaciones?mes=2028-03`
- **Entonces** incluye un `CATEGORIA_DISPARADA` de `Mercado` con `gastoMesAnterior` 400.000 y `gastoMes` 600.000 (los días 1 y 29 de febrero y 31 de marzo cuentan en su mes; el mes anterior de marzo es febrero aunque febrero no tenga día 31)

#### CA-RF46-52 — Una categoría nueva o una que dejó de gastarse no disparan

- **Dado** el mes base con meta de 250.000, `Mercado` de 600.000 en noviembre y sin gasto en octubre, y `Salud` con 300.000 en octubre y sin gasto en noviembre
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ META_CUBIERTA ]`, sin error (D8: la categoría nueva no tiene con qué compararse; la que bajó a 0 no sube)

#### CA-RF46-53 — El gasto «Sin categoría» no genera aviso de categoría

- **Dado** el mes base con meta de 250.000 y gasto de una categoría que ya no se encuentra de 100.000 en octubre y de 300.000 en noviembre (el reporte por categoría lo reúne en `Sin categoría`), con un ingreso ordinario adicional de 300.000 en noviembre para que `ahorroDelMes` siga en 300.000
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ META_CUBIERTA ]`: ningún `CATEGORIA_DISPARADA` con nombre `Sin categoría` ni con `categoriaId` `null` (E2)

#### CA-RF46-54 — Si varias se disparan, solo se avisa la de mayor aumento en pesos

- **Dado** el mes base con meta de 250.000, en octubre `Mercado` de 400.000 y `Arriendo` de 800.000 (noviembre: `Mercado` 600.000, +200.000, 50 %; `Arriendo` 1.200.000, +400.000, 50 %)
- **Cuando** consulta `2026-11`
- **Entonces** hay un solo `CATEGORIA_DISPARADA` y es el de `Arriendo` (`aumento` 400.000)

#### CA-RF46-55 — Con empate en pesos el resultado es estable: gana la de mayor gasto del mes, luego la de nombre primero

- **Dado** el mes `2026-11` con meta de 250.000 y dos categorías con el mismo aumento de 100.000: `Salud` de 300.000 a 400.000 y `Mercado` de 100.000 a 200.000; y, en otro caso, `Mercado` y `Alimentación` ambas de 100.000 a 200.000
- **Cuando** consulta el mes varias veces en cada caso, creando las categorías y los movimientos en distinto orden
- **Entonces** el primer caso avisa siempre `Salud` (mayor gasto del mes); el segundo avisa siempre `Alimentación` (mismo gasto, nombre primero en orden alfabético del español); nunca depende del orden de creación (E5, D10)

#### CA-RF46-56 — Varios avisos a la vez salen en el orden de 4.2.1

- **Dado** `2026-11` con un ingreso ordinario de 1.000.000, egresos de 1.200.000 de los cuales `Mercado` es 200.000 (100.000 en octubre) y ninguna meta
- **Cuando** consulta el mes
- **Entonces** responde exactamente, en este orden, `SIN_META`, `GASTOS_SUPERAN_INGRESO` y `CATEGORIA_DISPARADA` (`Mercado`, `aumento` 100.000, `porcentajeAumento` 100), como en CA-RF46-25 (D4)

#### CA-RF46-57 — Las compras con tarjeta no cuentan en el gasto por categoría (E1)

- **Dado** el mes base con meta de 250.000, `Mercado` de 600.000 en octubre (igual al de noviembre, así que no sube) y, en noviembre, una compra con tarjeta de crédito de `Mercado` de 500.000 registrada en `comprascredito`
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ META_CUBIERTA ]`: la compra con tarjeta no cuenta en el gasto por categoría, igual que en `GET /reportes/categorias` (ni en `egresos`, ADR-014); incluirla en ambos endpoints queda para un paquete aparte

> **Sin vigencia desde el paquete 3.1.5** (aprobado): ese paquete incluye las compras con tarjeta en el gasto por categoría de ambos endpoints. Lo reemplaza CA-RF46-64; su prueba se reescribió con ese ID.

#### CA-RF46-62 — En enero se lee exactamente diciembre del año previo, no el mes actual ni otro cercano

> Agregado en refuerzo, pendiente de aprobación. Complementa a CA-RF46-50, que usa 2027-01 y diciembre de 2026: con un reloj en diciembre de 2026 un `mes` vacío (el mes actual) daba el mismo resultado.

- **Dado** la categoría `Mercado` con 1.000.000 en noviembre de 2098, 400.000 en diciembre de 2098, 600.000 en enero de 2099 y 900.000 en el mes actual real del servidor, sin meta
- **Cuando** consulta `GET /ahorro/recomendaciones?mes=2099-01`
- **Entonces** incluye un `CATEGORIA_DISPARADA` de `Mercado` con `gastoMes` 600.000, `gastoMesAnterior` 400.000 y `porcentajeAumento` 50 (solo diciembre del año previo cuenta como mes anterior)

#### CA-RF46-63 — El mes anterior de los meses con un solo dígito previo se resuelve bien

> Agregado en refuerzo, pendiente de aprobación.

- **Dado** `Mercado` con 600.000 en el mes consultado, 400.000 en el mes anterior calendario y 1.000.000 en el mes anterior a ese (caso `2027-03`: febrero y enero; caso `2027-10`: septiembre y agosto), sin meta
- **Cuando** consulta `GET /ahorro/recomendaciones?mes=<mes>`
- **Entonces** el `CATEGORIA_DISPARADA` de `Mercado` trae `gastoMes` 600.000 y `gastoMesAnterior` 400.000 en ambos casos

### Datos de otros usuarios y consistencia

#### CA-RF46-58 — Los datos de otro usuario nunca cuentan

- **Dado** el mes base del usuario A con meta de 250.000, y el usuario B con, en los mismos meses, ingresos de 9.000.000, egresos de 8.000.000 con gran aumento en una categoría suya y en una categoría general («Otros») y una meta de 5.000.000
- **Cuando** A consulta `2026-11`
- **Entonces** el resultado es el de CA-RF46-37 (nada de B); y un usuario C sin datos recibe exactamente `[ SIN_META ]` con `ahorroDelMes` 0

#### CA-RF46-59 — El resultado refleja de inmediato los cambios

- **Dado** el mes base con una meta `PORCENTAJE` de 20 (en riesgo, `faltante` 300.000)
- **Cuando** el usuario ajusta la meta a 5 con `PATCH /ahorro/metas/:id`, luego registra un egreso ordinario de `Mercado` de 1.000.000 y consulta tras cada cambio
- **Entonces** primero responde exactamente `[ META_CUBIERTA ]` (`montoMeta` 150.000); luego, con el nuevo egreso, `egresos` pasa a 3.700.000 y `ahorroDelMes` a −700.000, y responde exactamente `[ GASTOS_SUPERAN_INGRESO ]` con `exceso` 700.000, sin `META_EN_RIESGO` ni `META_CUBIERTA` (se calcula al consultar; no hay valores guardados que se queden viejos)

#### CA-RF46-60 — Consultar no modifica nada ni exige `Idempotency-Key`

- **Dado** el mes base con una meta cuyo `ahorroReal` es 150.000, y la variable `IDEMPOTENCIA_OBLIGATORIA=true`
- **Cuando** consulta varias veces el mes, sin `Idempotency-Key`
- **Entonces** responde `200` siempre (el `GET` no pide la clave), la meta conserva `ahorroReal` 150.000 y su `actualizadaEn` no cambia, y no se crea ni se edita ningún documento en ninguna colección (ADR-0015: se calcula al consultar, sin guardarse)

### Documentación Swagger

#### CA-RF46-61 — La ruta y su respuesta están documentadas con detalle

- **Dado** la documentación OpenAPI generada
- **Cuando** se revisa `GET /ahorro/recomendaciones`
- **Entonces** cumple lo siguiente. La prueba `src/ahorro/recomendaciones-swagger.spec.ts` comprueba la etiqueta `ahorro`, las respuestas 200, 400, 401 y 500, el parámetro `mes`, el header `X-Zona-Horaria` (y ningún `Idempotency-Key`), que la descripción menciona `/ahorro/progreso`, `/reportes/categorias`, ADR-014, el umbral «30 %», el mes anterior, la lista vacía y cada uno de los cinco `codigo`, y que `periodo`, `recomendaciones`, `codigo`, `mensaje` y `datos` tienen descripción y ejemplo, con `codigo` documentando los cinco valores de la enumeración.

`src/common/swagger.spec.ts` fallará si la ruta nueva o su DTO de respuesta no tiene etiqueta (`ahorro`), resumen, descripción detallada, respuestas de error (400, 401, 500) y `description` + `example` en cada propiedad; debe documentar además el header `X-Zona-Horaria` y el parámetro `mes`. La descripción del endpoint debe explicar: de dónde salen las cifras (las mismas de `GET /ahorro/progreso` y de `GET /reportes/categorias`, regla de flujo de caja de ADR-014), el mes anterior calendario, las cinco reglas con su umbral de 30 %, que solo se avisa la categoría de mayor aumento, que `meta en riesgo` no se suma a `gastos superan ingresos`, el orden fijo de la lista, que `[]` es una respuesta válida, y el significado de las cifras de `datos` de cada `codigo` (el DTO documenta los cinco valores de `CodigoRecomendacion` y un ejemplo de `datos`). Si el cliente debe conocer reglas nuevas, se resume también en la descripción general de `src/common/swagger.ts`. No es una prueba de este paquete, pero su cumplimiento forma parte de darlo por terminado.

---

## Revisión por el paquete 3.1.5 — Compras con tarjeta en el gasto por categoría (RF-46)

Estado: **Aprobado** por el desarrollador (decisiones F1 a F4 en la opción (R)). No reescribe lo aprobado: propone qué cambia y agrega criterios nuevos (CA-RF46-64 a 75). El detalle de la regla y las decisiones F1 a F4 están en `criterios/03-reportes.md`, paquete 3.1.5 (en especial: la compra cuenta por su `valor` completo en el mes de su `fecha`; los avances no cuentan; el contrato de las respuestas no cambia, F3).

### Qué se revisó y cómo queda

- **E1 (aprobada R):** «la regla usa exactamente las mismas cifras que `GET /reportes/categorias` … incluir las compras con tarjeta se resuelve en un paquete aparte para ambos endpoints a la vez». Ese paquete es el 3.1.5: la decisión **no cambia**, se cumple. Lo que deja de ser verdad es la frase «hoy sin compras con tarjeta» y el «costo de R» (quien gasta con tarjeta no recibía avisos): con 3.1.5, esos gastos sí avisan.
- **CA-RF46-47:** las aserciones **no cambian** (con mes base, pago de tarjeta y abono, sin compras). Su paréntesis final («las compras con tarjeta dependen de E1: ver CA-RF46-57») pasa a decir «ver CA-RF46-64 a 67».
- **CA-RF46-57 (propuesta de reemplazo, necesita tu aprobación):** hoy exige que una compra con tarjeta de Mercado de 500.000 **no** cuente (responde `[ META_CUBIERTA ]`). Con 3.1.5 la compra cuenta, así que con esos mismos datos (Mercado 600.000 en octubre; 600.000 en egresos más la compra de 500.000 en noviembre) el gasto de noviembre es 1.100.000, el aumento 500.000 (83,33 %) y la respuesta pasa a ser `[ CATEGORIA_DISPARADA, META_CUBIERTA ]`. Ese es exactamente CA-RF46-64, que **reemplaza** a CA-RF46-57: CA-RF46-57 queda sin vigencia y su prueba en `src/ahorro/recomendaciones-categorias.integration.spec.ts` se reescribe como la de CA-RF46-64.
- **CA-RF46-61 (Swagger):** se agrega que la descripción de `GET /ahorro/recomendaciones` dice que el gasto por categoría incluye las compras con tarjeta (ver CA-RF46-75). La prueba `src/ahorro/recomendaciones-swagger.spec.ts` se amplía.
- **Criterios de 4.2.1 (función pura), D1 a D12, CA-RF46-01 a 31, CA-RF46-32 a 56 y 58 a 63:** sin cambio. La función ya recibe `gastoPorCategoria` sin saber de dónde sale; `ingresoPropio`, `egresos`, `montoMeta` y `ahorroDelMes` **no** cambian (una compra no es una transacción, ADR-014).
- **Nota de CA-RF46-53 (E2):** «Sin categoría» sigue excluida; ahora también cuando viene de una compra (CA-RF46-70).

### Mes base y convenciones

Las del paquete 4.2.2 (mes base `2026-11` del usuario A; octubre sin movimientos; «con meta de 250.000» = meta `MONTO_FIJO`). Las compras son de la tarjeta «Visa» del usuario, `COMPRA` salvo que digan `AVANCE`; el monto que cuenta es el `valor` y el mes el de su `fecha`. «Responde exactamente» significa `200` y que la lista no trae otra recomendación.

### Criterios nuevos

#### CA-RF46-64 — Una categoría que sube 30 % o más por compras con tarjeta se avisa (reemplaza a CA-RF46-57)

- **Dado** el mes base con meta de 250.000, `Mercado` de 600.000 en egresos ordinarios en octubre, y en noviembre, además de sus egresos de 600.000, una compra de `Mercado` de 500.000 (a 12 cuotas, registrada en `comprascredito`)
- **Cuando** consulta `GET /ahorro/recomendaciones?mes=2026-11`
- **Entonces** responde exactamente, en este orden, `CATEGORIA_DISPARADA` y `META_CUBIERTA`; el primero tiene `datos` `{ categoriaId: <id de Mercado>, nombre: 'Mercado', gastoMes: 1100000, gastoMesAnterior: 600000, aumento: 500000, porcentajeAumento: 83,33… }` (`toBeCloseTo(83.3333, 4)`) y `mensaje` `Tu gasto en Mercado subió $500.000 (83 %) frente al mes anterior.`; la `META_CUBIERTA` sigue con `ahorroDelMes` 300.000 (la compra no afecta el balance)

#### CA-RF46-65 — Una categoría que solo tiene compras con tarjeta también se compara

- **Dado** el mes base con meta de 250.000 y la categoría `Salud` con una compra de 100.000 en octubre y otra de 150.000 en noviembre, sin egresos ordinarios de `Salud`
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente un `CATEGORIA_DISPARADA` de `Salud` (`gastoMesAnterior` 100.000, `gastoMes` 150.000, `aumento` 50.000, `porcentajeAumento` 50) y un `META_CUBIERTA` con `ahorroDelMes` 300.000

#### CA-RF46-66 — El mes anterior también suma las compras con tarjeta

- **Dado** el mes base con meta de 250.000, una compra de `Mercado` de 400.000 en octubre (sin egresos ordinarios de `Mercado` ese mes) y los 600.000 de egresos ordinarios de `Mercado` en noviembre
- **Cuando** consulta `2026-11`
- **Entonces** el `CATEGORIA_DISPARADA` de `Mercado` trae `gastoMesAnterior` 400.000, `gastoMes` 600.000, `aumento` 200.000 y `porcentajeAumento` 50 (igual que CA-RF46-46, con el mes anterior en compras)

#### CA-RF46-67 — El gasto por categoría es el de `GET /reportes/categorias` con compras presentes

- **Dado** el mes base con meta de 250.000, `Mercado` de 400.000 en egresos ordinarios y una compra de `Mercado` de 100.000 en octubre; en noviembre una compra de `Mercado` de 300.000, un `PAGO_TARJETA` de 900.000, un `ABONO_DEUDA` de 800.000 y un avance de 700.000 (con su transacción `DINERO_RECIBIDO`)
- **Cuando** consulta `GET /reportes/categorias` de `2026-10` y de `2026-11`, y luego `GET /ahorro/recomendaciones?mes=2026-11`
- **Entonces** `datos.gastoMesAnterior` (500.000) es el `total` de `Mercado` en el reporte de octubre y `datos.gastoMes` (900.000) el de noviembre; el pago de tarjeta, el abono y el avance no cambian el resultado (CA-RF46-47, ahora con compras)

#### CA-RF46-68 — Un avance no genera aviso de categoría

- **Dado** el mes base con meta de 250.000, un avance en efectivo de 300.000 en octubre y otro de 900.000 en noviembre (cada uno con su transacción `DINERO_RECIBIDO` y su compra `AVANCE` en la categoría de respaldo «Otros egresos»)
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ META_CUBIERTA ]`: ningún `CATEGORIA_DISPARADA` de «Otros egresos» (un avance es dinero recibido, no gasto: ADR-014)

#### CA-RF46-69 — Las compras no cambian el ingreso propio, los egresos ni la meta

- **Dado** el mes base con una meta `PORCENTAJE` de 20 (en riesgo, `faltante` 300.000) y una compra de `Hogar` de 2.000.000 en noviembre
- **Cuando** consulta `GET /ahorro/recomendaciones?mes=2026-11` y `GET /ahorro/progreso?mes=2026-11`
- **Entonces** `recomendaciones` incluye exactamente un `META_EN_RIESGO` con `datos` `{ montoMeta: 600000, ahorroDelMes: 300000, faltante: 300000 }` y ningún `GASTOS_SUPERAN_INGRESO`; el progreso sigue con `egresos` 2.700.000 y `ahorroDelMes` 300.000 (las compras no son egresos hasta que se paga la tarjeta)

#### CA-RF46-70 — Una compra cuya categoría no se encuentra no genera aviso de categoría

- **Dado** el mes base con meta de 250.000 y compras de 100.000 en octubre y de 300.000 en noviembre cuyo `categoriaId` no corresponde a ninguna categoría (el reporte por categoría las reúne en `Sin categoría`)
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ META_CUBIERTA ]`: ningún `CATEGORIA_DISPARADA` con nombre `Sin categoría` ni con `categoriaId` `null` (E2)

#### CA-RF46-71 — Las compras de otro usuario no cuentan

- **Dado** el mes base del usuario A con meta de 250.000, y el usuario B con compras en octubre y noviembre con gran aumento en una categoría suya y en una categoría general (`Mercado`)
- **Cuando** A consulta `2026-11`
- **Entonces** responde lo de CA-RF46-37 (nada de B)

#### CA-RF46-72 — El umbral de 30 % es exacto con gasto de las dos fuentes

- **Dado** el mes base con meta de 250.000 al que se le suma, en noviembre, un egreso ordinario de `Hogar` de 100.000 y una compra de `Hogar` de 160.000 (con un ingreso ordinario adicional de 100.000 para que `ahorroDelMes` siga en 300.000) y, en octubre, una compra de `Hogar` de 200.000; y, en otro caso, lo mismo con la compra de noviembre de 159.999
- **Cuando** consulta `2026-11` en cada caso
- **Entonces** el primero incluye un `CATEGORIA_DISPARADA` de `Hogar` con `gastoMes` 260.000, `aumento` 60.000 y `porcentajeAumento` 30; el segundo responde exactamente `[ META_CUBIERTA ]` (como CA-RF46-48)

#### CA-RF46-73 — Con empate en pesos, el gasto del mes incluye las compras (E5)

- **Dado** el mes `2026-11` con meta de 250.000 y dos categorías con el mismo aumento de 100.000: `Salud` con una compra de 300.000 en octubre y otra de 400.000 en noviembre, y `Ocio` con egresos ordinarios de 100.000 en octubre y de 200.000 en noviembre (con un ingreso ordinario adicional de 200.000 en noviembre); y, en otro caso, `Ocio` y `Alimentación` ambas de 100.000 a 200.000, la primera con compras y la segunda con egresos ordinarios
- **Cuando** consulta el mes varias veces en cada caso, creando las categorías y los movimientos en distinto orden
- **Entonces** el primer caso avisa siempre `Salud` (mayor gasto del mes, contando compras); el segundo avisa siempre `Alimentación` (mismo gasto, nombre primero); nunca depende del orden de creación ni de la fuente del gasto

#### CA-RF46-74 — Registrar o eliminar una compra se refleja de inmediato

- **Dado** el mes base con meta de 250.000, `Mercado` de 600.000 en egresos ordinarios en octubre y noviembre (responde `[ META_CUBIERTA ]`)
- **Cuando** el usuario registra una compra de `Mercado` de 500.000 en noviembre con `POST /tarjetas/:tarjetaId/compras` y consulta, y luego la elimina con `DELETE` y consulta de nuevo
- **Entonces** tras registrarla responde `[ CATEGORIA_DISPARADA, META_CUBIERTA ]` (`Mercado` de 600.000 a 1.100.000) y tras eliminarla vuelve a `[ META_CUBIERTA ]`, sin valores guardados que se queden viejos

#### CA-RF46-75 — La documentación menciona las compras con tarjeta

- **Dado** la documentación OpenAPI generada
- **Cuando** se revisa `GET /ahorro/recomendaciones` y la etiqueta `ahorro` (en `src/common/swagger.ts`)
- **Entonces** la descripción del endpoint dice que el gasto por categoría incluye las compras con tarjeta de crédito (por su valor completo, en el mes de su fecha; los avances no cuentan) porque usa las mismas cifras que `GET /reportes/categorias`, y que las compras no cambian `ahorroDelMes`; y la descripción de la etiqueta `ahorro` (que hoy dice solo «el gasto por categoría de `/reportes/categorias`») lo recoge. La prueba `src/ahorro/recomendaciones-swagger.spec.ts` lo comprueba, ignorando mayúsculas y tildes (amplía CA-RF46-61)
