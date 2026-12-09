# Criterios de aceptación — 4. Ahorro: recomendaciones

> Identificadores en inglés desde el 2026-12-08 (ADR-0019, `coordinacion/contratos/glosario-ingles.md`): rutas, campos, enumeraciones, códigos, el header `X-Time-Zone` y los nombres de clases y métodos. Los `message` de validación siguen en español y empiezan por el nombre del campo en inglés (`from no puede ser posterior a to`); los textos de las recomendaciones y los nombres de las categorías del sistema también. Los valores del parámetro `type` de la comparación conservan el estilo en minúsculas (`balance`, `income-expenses`, `category`).

Estado: Aprobado (2026-12-01)

## Paquete 4.2.1 — Implementar lógica de análisis estático (TDD) (RF-46)

### Alcance

Entra **solo el módulo de reglas**: una función pura que recibe las cifras de un mes y devuelve la lista de recomendaciones de ahorro de ese mes. Sin base de datos, sin HTTP, sin servicios de Nest y sin hora del sistema: no sabe qué mes es ni de dónde salen las cifras. **No** entran: el endpoint ni la lectura de las cifras desde las colecciones (paquete 4.2.2), el componente visual (4.2.3), el porcentaje del ingreso comprometido ni el presupuesto (módulo 7), ni las alertas o notificaciones (siguen fuera del alcance, ADR-0015).

Quien llame a la función (el servicio de 4.2.2) es responsable de pasar cifras correctas según ADR-014: `ownIncome` sin `BORROWED_MONEY`, `expenses` de flujo de caja (ordinarios + pagos de tarjeta + abonos a deudas), y el gasto por categoría con las compras con tarjeta en su mes de compra y sin `CARD_PAYMENT` ni `DEBT_PAYMENT`. Esas reglas ya están cubiertas en `criterios/04-ahorro.md` (CA de 4.3.1); aquí no se vuelven a probar.

### Fuentes

- ADR-0015 (RF-46): las cinco reglas, «si varias categorías se disparan, solo se muestra la de mayor aumento en pesos» y «si los egresos superan el ingreso, no se muestra además "meta en riesgo"». Los detalles (mensajes, casos límite) los fijan estos criterios.
- `criterios/04-ahorro.md`, paquete 4.3.1 (términos que ya existen y **no se redefinen**): `ownIncome`, `expenses`, `monthSavings = ownIncome − expenses` (puede ser negativo), monto de la meta (`goalAmount`: `targetValue` si es `FIXED_AMOUNT`; `ownIncome × targetValue ÷ 100` si es `PERCENTAGE`) y `available = monthSavings − goalAmount`.
- RNF-11: los montos se calculan con precisión completa y solo se redondean al presentarlos (aquí, solo en el texto de `message`).
- `CLAUDE.md` sección 4: `SavingGoalsService.generateRecommendations()` figura en el diseño; este paquete entrega la lógica como función pura y 4.2.2 decide cómo la usa el servicio.

### Decisiones aprobadas por el desarrollador (2026-12-01)

El desarrollador aprobó D1 a D12 con la opción recomendada (R) en todas, textos exactos de D3 incluidos: las pruebas comparan el texto del `message`. Las alternativas quedan como registro de lo descartado.

- **D1 — Contrato de nombres y forma de la entrada.** R: archivo `src/savings/recommendations.ts`, que exporta la función `generateRecommendations(entry)`, la enumeración cerrada `RecommendationCode` y el tipo `Recommendation`. La entrada es un objeto con:
  - `ownIncome: number`
  - `expenses: number`
  - `goalAmount: number | null` (la meta ya convertida a pesos; `null` si el mes no tiene meta)
  - `spendingByCategory: Array<{ categoryId: string, name: string, monthSpending: number, previousMonthSpending: number }>`, una entrada por categoría, con `0` cuando la categoría no tuvo gasto en uno de los dos meses.

  `monthSavings` **no** se recibe: la función lo calcula como `ownIncome − expenses`, así la entrada no puede contradecirse. Alternativa: dos listas separadas (mes y mes anterior), que obliga a cruzarlas dentro de la función. Afecta a todos los criterios.
- **D2 — Forma de cada recomendación.** R: `{ code, message, data }` (exactamente esas tres claves). `code` es una enumeración cerrada con estos cinco valores: `NO_GOAL`, `EXPENSES_EXCEED_INCOME`, `GOAL_AT_RISK`, `CATEGORY_SPIKE`, `GOAL_MET`. `message` es texto en español listo para mostrar. `data` lleva las cifras **sin redondear** para que el frontend pueda armar su propio texto a partir de `code`:
  - `NO_GOAL`: `{ monthSavings }`
  - `EXPENSES_EXCEED_INCOME`: `{ ownIncome, expenses, excess }` con `excess = expenses − ownIncome`
  - `GOAL_AT_RISK`: `{ goalAmount, monthSavings, missing }` con `missing = goalAmount − monthSavings`
  - `CATEGORY_SPIKE`: `{ categoryId, name, monthSpending, previousMonthSpending, increase, increasePercentage }` con `increase = monthSpending − previousMonthSpending` y `increasePercentage = increase ÷ previousMonthSpending × 100`
  - `GOAL_MET`: `{ goalAmount, monthSavings, surplus }` con `surplus = monthSavings − goalAmount`

  Afecta a CA-RF46-01 y a todos los que citan `data`.
- **D3 — Texto de los mensajes y formato de las cifras.** R: los mensajes son fijos (los de abajo); los pesos se redondean al entero (mitad hacia arriba) y se escriben con punto de miles y el signo `$` pegado (`$1.254.700`); el porcentaje se redondea al entero y se escribe con espacio antes del signo (`30 %`, como en ADR-0015). Las cifras de los mensajes nunca son negativas (se usan `excess`, `missing` y `increase`). Textos:
  - `NO_GOAL`: `No definiste una meta de ahorro para este mes. Define una para saber cuánto puedes gastar sin afectar tu ahorro.`
  - `EXPENSES_EXCEED_INCOME`: `Este mes tus egresos superan tu ingreso propio en $X.` (X = `excess`)
  - `GOAL_AT_RISK`: `Tu meta de ahorro está en riesgo: te faltan $X para cubrirla.` (X = `missing`)
  - `CATEGORY_SPIKE`: `Tu gasto en N subió $X (P %) frente al mes anterior.` (N = `name`, X = `increase`, P = `increasePercentage`)
  - `GOAL_MET`: `Tu meta de ahorro de $M ya está cubierta.` (M = `goalAmount`)

  Si el desarrollador cambia la redacción, solo cambian los textos citados en los criterios; el resto sigue igual. Hay que decidir también si los textos exactos se prueban (R: sí, es lo que el usuario lee) o solo `code` y `data`.
- **D4 — Orden de la lista.** R: siempre el de la tabla de ADR-0015: `NO_GOAL`, `EXPENSES_EXCEED_INCOME`, `GOAL_AT_RISK`, `CATEGORY_SPIKE`, `GOAL_MET` (las que no aplican se omiten). Es fijo y documentado; el frontend puede reordenar por `code`. Alternativa: por urgencia (`EXPENSES_EXCEED_INCOME` y `GOAL_AT_RISK` primero). Afecta a CA-RF46-16 y 25 a 27.
- **D5 — «Lo que queda» y el límite de la meta.** R: «lo que queda después de los egresos» es `monthSavings` (`ownIncome − expenses`). `GOAL_AT_RISK` si `monthSavings < goalAmount` y `GOAL_MET` si `monthSavings ≥ goalAmount`: con exactamente igual, la meta está cubierta (coincide con `available = 0` de 4.3.1). Afecta a CA-RF46-09 a 14.
- **D6 — Ingreso propio en cero con egresos.** ADR-0015 dice que «gastas más de lo que ganas» aparece «habiendo ingresos», y también que con egresos mayores al ingreso no se muestra «meta en riesgo»; con ingreso 0 las dos frases se contradicen (ninguna regla hablaría de la meta). R: con `ownIncome` 0 no hay `EXPENSES_EXCEED_INCOME`, y la supresión de `GOAL_AT_RISK` solo aplica **cuando sí se muestra** `EXPENSES_EXCEED_INCOME`; así, con ingreso 0 y una meta, el usuario sí ve que la meta está en riesgo. Alternativa (lectura literal): con egresos mayores que el ingreso nunca hay `GOAL_AT_RISK`, aunque el ingreso sea 0; entonces CA-RF46-07 devolvería lista vacía. Afecta a CA-RF46-07 y 08.
- **D7 — Meta con monto 0.** Una meta `PERCENTAGE` sobre un ingreso propio de 0 da `goalAmount` 0 (el esquema no admite `targetValue` 0, pero el monto convertido sí puede ser 0). R: una meta de monto 0 no tiene nada que cubrir ni que definir, así que **no** genera `NO_GOAL`, `GOAL_AT_RISK` ni `GOAL_MET`; las reglas de gasto (`EXPENSES_EXCEED_INCOME`, `CATEGORY_SPIKE`) siguen aplicando. Alternativa: tratarla como una meta normal (cubierta si `monthSavings ≥ 0`, en riesgo si es negativo), que daría «meta cubierta de $0» con ingreso 0. Afecta a CA-RF46-15 y 16.
- **D8 — Categoría sin gasto el mes anterior.** R: no hay con qué comparar (el aumento relativo sería una división por cero), así que no se dispara, sea cual sea el gasto del mes. Alternativa: tratar cualquier gasto nuevo como disparado (aumento infinito). Afecta a CA-RF46-20.
- **D9 — El umbral del 30 % es inclusivo y exacto.** R: una categoría se dispara si `monthSpending ≥ previousMonthSpending × 1,30` (30 % o más, como dice ADR-0015) y `previousMonthSpending > 0`; un gasto que sube o se queda igual no cuenta, ni uno que baja. El límite debe resolverse sin errores de coma flotante en los valores de los ejemplos. Afecta a CA-RF46-18, 19 y 21.
- **D10 — Empate entre categorías.** Si dos categorías disparadas tienen exactamente el mismo aumento en pesos, R: gana la que viene **primero en la lista de entrada** (la función no ordena ni compara nombres). Alternativa: orden alfabético por `name`. El servicio de 4.2.2 tendría que pasar las categorías en un orden estable para que el resultado no cambie entre consultas. Afecta a CA-RF46-23.
- **D11 — Mes sin movimiento.** R: no hay un caso especial: `NO_GOAL` aparece siempre que no haya meta (aunque el mes no tenga ni un movimiento, porque la recomendación es justamente definirla), y con una meta de monto mayor que 0 siempre aparece una de `GOAL_AT_RISK` o `GOAL_MET`. La lista vacía solo ocurre cuando ninguna regla aplica (por ejemplo, meta de monto 0 sin otros avisos). Alternativa: devolver lista vacía cuando el mes no tiene ningún movimiento. Afecta a CA-RF46-04 y 11.
- **D12 — Entrada confiable y pureza.** R: la función no valida su entrada (cifras no negativas y números finitos las garantiza el servicio que la llama) y no hay criterios para entradas inválidas; lo que sí se exige es que no modifique la entrada y devuelva siempre lo mismo para la misma entrada (CA-RF46-02). Alternativa: que lance un error con cifras negativas o `NaN`.

> Decisión aprobada (sin monto mínimo, R): ni ADR-0015 ni los RF fijan un monto mínimo para que una categoría se dispare (un gasto de $100 que sube a $130 es +30 %). R: sin mínimo, tal como está escrita la regla. Si el desarrollador quiere uno, hay que definirlo y agregar un criterio.

### Contexto de los ejemplos

Salvo que un criterio diga otra cosa, «el mes base» es el de `criterios/04-ahorro.md` (4.3.1): `ownIncome` 3.000.000, `expenses` 2.700.000, `monthSavings` 300.000. Cuando un criterio dice «con meta de 250.000», es `goalAmount` 250.000 (cubierta, `surplus` 50.000). Los criterios de categoría usan ese mes base con meta de 250.000 y `spendingByCategory` solo con las categorías que mencionan, salvo que digan otra cosa. «Lista» es el arreglo que devuelve la función; «exactamente» significa que no trae ninguna otra recomendación.

---

## RF-46 — Recomendaciones sobre el ahorro del mes

### Forma de la respuesta

#### CA-RF46-01 — Cada recomendación tiene código, mensaje y datos

- **Dado** el mes base con meta de 250.000 y la categoría `Mercado` de 400.000 a 600.000
- **Cuando** se genera la lista
- **Entonces** devuelve un arreglo cuyos elementos tienen exactamente las claves `code`, `message` y `data`; `code` es uno de los cinco valores de la enumeración cerrada `RecommendationCode` (`NO_GOAL`, `EXPENSES_EXCEED_INCOME`, `GOAL_AT_RISK`, `CATEGORY_SPIKE`, `GOAL_MET`, y ningún otro), `message` es un texto no vacío y `data` un objeto con las cifras de D2

#### CA-RF46-02 — Es pura: no cambia la entrada y da siempre lo mismo

- **Dado** una entrada completa (mes base, meta de 250.000, `Mercado` de 400.000 a 600.000) con todos sus objetos y arreglos congelados
- **Cuando** se genera la lista dos veces, la segunda con el reloj del sistema fijado en otra fecha
- **Entonces** no lanza error por intentar modificar la entrada, ambas listas son idénticas en valor y la entrada queda igual que al principio (la función no recibe fecha ni periodo y no depende del reloj)

### Regla 1 — Sin meta

#### CA-RF46-03 — Sin meta se recomienda definir una

- **Dado** el mes base con `goalAmount` `null` y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente `[ { code: 'NO_GOAL', message: 'No definiste una goal de ahorro para este month. Define una para saber cuánto puedes gastar sin afectar tu ahorro.', data: { monthSavings: 300000 } } ]`

#### CA-RF46-04 — Un mes sin ningún movimiento y sin meta también recomienda definirla

- **Dado** `ownIncome` 0, `expenses` 0, `goalAmount` `null` y `spendingByCategory` vacío
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `NO_GOAL` con `data.monthSavings` 0 (D11)

### Regla 2 — Gastas más de lo que ganas

#### CA-RF46-05 — Los egresos superan el ingreso propio

- **Dado** `ownIncome` 2.000.000, `expenses` 2.350.000,5, meta de 100.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `EXPENSES_EXCEED_INCOME` con `data` `{ ownIncome: 2000000, expenses: 2350000.5, excess: 350000.5 }` y `message` `Este mes tus egresos superan tu ingreso propio en $350.001.`; no hay `GOAL_AT_RISK` aunque `monthSavings` (−350.000,5) no cubra la meta

#### CA-RF46-06 — Egresos iguales al ingreso propio no son «gastar más»

- **Dado** `ownIncome` 2.000.000, `expenses` 2.000.000, meta de 100.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `GOAL_AT_RISK` con `data` `{ goalAmount: 100000, monthSavings: 0, missing: 100000 }` y ningún `EXPENSES_EXCEED_INCOME`

#### CA-RF46-07 — Con ingreso propio en cero no hay «gastas más», pero la meta sí está en riesgo

- **Dado** `ownIncome` 0, `expenses` 500.000, meta de 100.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `GOAL_AT_RISK` con `data` `{ goalAmount: 100000, monthSavings: -500000, missing: 600000 }` y `message` `Tu meta de ahorro está en riesgo: te faltan $600.000 para cubrirla.`; no hay `EXPENSES_EXCEED_INCOME` porque no hay ingresos (D6)

#### CA-RF46-08 — Con ingreso propio en cero, egresos y sin meta, solo se pide definirla

- **Dado** `ownIncome` 0, `expenses` 500.000, `goalAmount` `null` y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `NO_GOAL` con `data.monthSavings` −500000 y ningún `EXPENSES_EXCEED_INCOME` (D6)

### Regla 3 — Meta en riesgo

#### CA-RF46-09 — Lo que queda no cubre la meta

- **Dado** el mes base (`monthSavings` 300.000) con meta de 600.000 (por ejemplo, 20 % del ingreso propio de 3.000.000) y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `GOAL_AT_RISK` con `data` `{ goalAmount: 600000, monthSavings: 300000, missing: 300000 }` y `message` `Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.`

#### CA-RF46-10 — Un solo peso por debajo de la meta ya es riesgo

- **Dado** el mes base con meta de 300.001 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `GOAL_AT_RISK` con `missing` 1 y `message` `Tu meta de ahorro está en riesgo: te faltan $1 para cubrirla.`

#### CA-RF46-11 — Un mes sin movimiento con meta también está en riesgo

- **Dado** `ownIncome` 0, `expenses` 0, meta de 300.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `GOAL_AT_RISK` con `data` `{ goalAmount: 300000, monthSavings: 0, missing: 300000 }` (D11)

### Regla 5 — Meta cubierta

#### CA-RF46-12 — Lo que queda supera la meta

- **Dado** `ownIncome` 3.000.000, `expenses` 2.300.000 (`monthSavings` 700.000), meta de 600.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `GOAL_MET` con `data` `{ goalAmount: 600000, monthSavings: 700000, surplus: 100000 }` y `message` `Tu meta de ahorro de $600.000 ya está cubierta.`

#### CA-RF46-13 — Lo que queda es exactamente la meta: está cubierta

- **Dado** el mes base (`monthSavings` 300.000) con meta de 300.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `GOAL_MET` con `surplus` 0 y ningún `GOAL_AT_RISK` (D5)

#### CA-RF46-14 — Sin egresos, la meta queda cubierta

- **Dado** `ownIncome` 3.000.000, `expenses` 0, meta de 600.000 y sin categorías
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `GOAL_MET` con `surplus` 2.400.000 y ningún `EXPENSES_EXCEED_INCOME`

### Meta con monto 0

#### CA-RF46-15 — Una meta de monto 0 no genera avisos de meta

- **Dado** el mes base con `goalAmount` 0 y sin categorías, y en otro caso `ownIncome` 0, `expenses` 0 con `goalAmount` 0
- **Cuando** se genera la lista en cada caso
- **Entonces** ambas devuelven la lista vacía `[]`: ni `NO_GOAL` (la meta existe), ni `GOAL_AT_RISK` ni `GOAL_MET` (D7)

#### CA-RF46-16 — Con meta de monto 0, los avisos de gasto siguen funcionando

- **Dado** `ownIncome` 1.000.000, `expenses` 1.200.000, `goalAmount` 0 y la categoría `Mercado` de 100.000 a 200.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente, en este orden, `EXPENSES_EXCEED_INCOME` (`excess` 200.000) y `CATEGORY_SPIKE` (`Mercado`), sin ninguna recomendación de meta (D7)

### Regla 4 — Categoría disparada

#### CA-RF46-17 — Una categoría que sube más del 30 % se avisa

- **Dado** el mes base con meta de 250.000 y la categoría `Mercado` (`categoryId` `cat-mercado`) con `previousMonthSpending` 400.000 y `monthSpending` 600.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente, en este orden, un `CATEGORY_SPIKE` y un `GOAL_MET`; el primero tiene `data` `{ categoryId: 'cat-mercado', name: 'Mercado', monthSpending: 600000, previousMonthSpending: 400000, increase: 200000, increasePercentage: 50 }` y `message` `Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.`

#### CA-RF46-18 — Un aumento de exactamente 30 % ya dispara

- **Dado** el mes base con meta de 250.000 y una categoría con `previousMonthSpending` 200.000 y `monthSpending` 260.000
- **Cuando** se genera la lista
- **Entonces** incluye un `CATEGORY_SPIKE` con `increase` 60.000 y `increasePercentage` 30 (D9: «30 % o más»)

#### CA-RF46-19 — Un aumento un peso por debajo del 30 % no dispara

- **Dado** el mes base con meta de 250.000 y una categoría con `previousMonthSpending` 200.000 y `monthSpending` 259.999
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente `[ GOAL_MET ]`, sin `CATEGORY_SPIKE`

#### CA-RF46-20 — Sin gasto el mes anterior no hay con qué comparar

- **Dado** el mes base con meta de 250.000 y una categoría con `previousMonthSpending` 0 y `monthSpending` 150.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente `[ GOAL_MET ]`, sin `CATEGORY_SPIKE` y sin error por dividir entre cero (D8)

#### CA-RF46-21 — Un gasto que baja o se queda igual no dispara

- **Dado** el mes base con meta de 250.000 y tres categorías: una con `previousMonthSpending` 400.000 y `monthSpending` 300.000, otra con 400.000 y 400.000, y otra con `previousMonthSpending` 100.000 y `monthSpending` 0
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente `[ GOAL_MET ]`

#### CA-RF46-22 — Si varias se disparan, solo se avisa la de mayor aumento en pesos

- **Dado** el mes base con meta de 250.000 y cuatro categorías: `Transporte` de 50.000 a 200.000 (+150.000, 300 %), `Arriendo` de 1.000.000 a 1.300.000 (+300.000, 30 %), `Mercado` de 400.000 a 560.000 (+160.000, 40 %) y `Ocio` de 100.000 a 120.000 (+20.000, 20 %, no se dispara)
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente un `CATEGORY_SPIKE` (más el `GOAL_MET`) y es el de `Arriendo` (`increase` 300.000, `increasePercentage` 30), aunque otras tengan mayor porcentaje

#### CA-RF46-23 — Con empate en pesos gana la primera de la entrada

- **Dado** el mes base con meta de 250.000 y dos categorías disparadas con el mismo aumento de 100.000: `Salud` de 300.000 a 400.000 (33,33 %) y `Mercado` de 100.000 a 200.000 (100 %)
- **Cuando** se genera la lista con `Salud` primero y, en otra llamada, con `Mercado` primero
- **Entonces** la primera llamada avisa `Salud` y la segunda avisa `Mercado`; en ambas hay un solo `CATEGORY_SPIKE` (D10)

#### CA-RF46-24 — El porcentaje del mensaje se redondea y el de `data` no

- **Dado** el mes base con meta de 250.000 y la categoría `Mercado` de 300.000 a 400.000
- **Cuando** se genera la lista
- **Entonces** el `CATEGORY_SPIKE` tiene `data.increase` 100.000, `data.increasePercentage` igual a 33,3333… (`toBeCloseTo(33.3333, 4)`) y `message` `Tu gasto en Mercado subió $100.000 (33 %) frente al mes anterior.`

### Varios avisos a la vez y orden

#### CA-RF46-25 — Sin meta, gastando más de lo que ganas y con una categoría disparada

- **Dado** `ownIncome` 1.000.000, `expenses` 1.200.000, `goalAmount` `null` y la categoría `Mercado` de 100.000 a 200.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente tres recomendaciones, en este orden: `NO_GOAL` (`monthSavings` −200000), `EXPENSES_EXCEED_INCOME` (`excess` 200000) y `CATEGORY_SPIKE` (`Mercado`, `increase` 100000, `increasePercentage` 100) (D4)

#### CA-RF46-26 — Meta en riesgo y categoría disparada

- **Dado** el mes base con meta de 600.000 y la categoría `Mercado` de 400.000 a 600.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente, en este orden, `GOAL_AT_RISK` (`missing` 300.000) y `CATEGORY_SPIKE` (`Mercado`)

#### CA-RF46-27 — Gastando más de lo que ganas con meta: no se suma «meta en riesgo»

- **Dado** `ownIncome` 2.000.000, `expenses` 2.500.000, meta de 400.000 y la categoría `Ocio` de 200.000 a 300.000
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente, en este orden, `EXPENSES_EXCEED_INCOME` (`excess` 500.000) y `CATEGORY_SPIKE` (`Ocio`, `increase` 100.000, `increasePercentage` 50); no hay `GOAL_AT_RISK` ni `GOAL_MET`

### Cifras sin redondear y mensajes redondeados (RNF-11)

#### CA-RF46-28 — `data` conserva los decimales y el mensaje los redondea

- **Dado** `ownIncome` 3.000.000,25, `expenses` 2.700.000, meta de 600.000,5 y sin categorías
- **Cuando** se genera la lista
- **Entonces** el `GOAL_AT_RISK` tiene `data` `{ goalAmount: 600000.5, monthSavings: 300000.25, missing: 300000.25 }` (sin redondear) y `message` `Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.`

#### CA-RF46-29 — Los pesos del mensaje llevan punto de miles

- **Dado** el mes base con meta de 1.554.700 y sin categorías
- **Cuando** se genera la lista
- **Entonces** el `GOAL_AT_RISK` tiene `missing` 1.254.700 y `message` `Tu meta de ahorro está en riesgo: te faltan $1.254.700 para cubrirla.`


### Agregados en refuerzo (aprobado 2026-12-01)

> Agregado en refuerzo (aprobado 2026-12-01): los dos criterios siguientes fueron aprobados por el desarrollador. Verifican comportamientos ya fijados por D5/D6/D7 y ADR-0015 que ningún criterio anterior comprobaba.

#### CA-RF46-30 — Entre varias categorías disparadas gana la de mayor aumento aunque no sea la primera

- **Dado** el mes base con meta de 250.000 y dos categorías disparadas: `Arriendo` de 1.000.000 a 1.300.000 (+300.000, 30 %) y `Mercado` de 400.000 a 800.000 (+400.000, 100 %)
- **Cuando** se genera la lista con `Arriendo` primero y, en otra llamada, con `Mercado` primero
- **Entonces** en ambas hay un solo `CATEGORY_SPIKE` y es el de `Mercado` (`increase` 400.000, `increasePercentage` 100): se elige por mayor aumento en pesos, no por posición en la entrada (ADR-0015)

#### CA-RF46-31 — Meta de monto 0 con ahorro del mes negativo no genera aviso de meta

- **Dado** `ownIncome` 0, `expenses` 500.000, `goalAmount` 0 y sin categorías (`monthSavings` −500.000)
- **Cuando** se genera la lista
- **Entonces** devuelve exactamente la lista vacía `[]`: ni `GOAL_AT_RISK` (D7: una meta de monto 0 no tiene nada que cubrir, aunque `monthSavings` sea menor que 0), ni `EXPENSES_EXCEED_INCOME` (D6: con ingreso propio 0 no aplica), ni `NO_GOAL` (la meta existe)

---

## Paquete 4.2.2 — Endpoint de recomendaciones de ahorro (RF-46)

Estado: Aprobado (2026-12-01)

### Alcance

Entra **solo el endpoint** `GET /savings/recommendations`: lee las cifras del mes que ya existen (transacciones, metas y categorías), las entrega a la función `generateRecommendations` de 4.2.1 y responde su resultado. Las reglas, los textos y el orden de la lista **no se vuelven a probar** aquí: son los de CA-RF46-01 a 31. Estos criterios verifican que el endpoint las alimenta con las cifras correctas, aplica las convenciones de mes y de zona horaria de `GET /savings/progress`, aísla a cada usuario y se documenta bien. **No** entran: el componente visual (4.2.3, frontend), el porcentaje del ingreso comprometido ni el presupuesto (módulo 7), ni las alertas o notificaciones (ADR-0015).

### Fuentes

- ADR-0015 (RF-46): «calculadas al consultar y sin guardarse»; ADR-014 (flujo de caja y gasto por categoría).
- `criterios/04-recommendations.md`, paquete 4.2.1 (D1 a D12): contrato de la entrada y forma de cada recomendación. Los criterios de 4.2.1 dicen que quien llama a la función pasa `ownIncome` sin `BORROWED_MONEY`, `expenses` de flujo de caja y el gasto por categoría según ADR-014; este paquete es ese «quien llama».
- `criterios/04-ahorro.md`, paquete 4.3.1 (CA-RF22-01 a 25): `GET /savings/progress`, cuyas cifras (`ownIncome`, `expenses`, `monthSavings`, `goalAmount`) y convenciones de mes, zona horaria y errores se reutilizan sin cambios.
- `criterios/03-reportes.md`, paquete 3.1.2 (CA-RF18): `GET /reports/categories`, de donde sale el gasto por categoría.
- `criterios/08-errores.md` (8.3.8): formato estándar de errores con `code` y `action`.

### Contrato propuesto (lo consumirá el frontend en 4.2.3)

`GET /savings/recommendations` — requiere `Authorization: Bearer <accessToken>`; query opcional `month=YYYY-MM`; sin `month`, el mes actual según el header opcional `X-Time-Zone` (UTC si no se envía). No acepta `from`/`to` ni otros parámetros. Solo lee: no es un `POST`, no lleva `@Idempotente()` ni `Idempotency-Key`. Responde `200`:

```json
{
  "period": "2026-11",
  "recommendations": [
    {
      "code": "CATEGORY_SPIKE",
      "message": "Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.",
      "data": { "categoryId": "66a0b3c4d5e6f70012ab34cd", "name": "Mercado", "monthSpending": 600000, "previousMonthSpending": 400000, "increase": 200000, "increasePercentage": 50 }
    },
    {
      "code": "GOAL_MET",
      "message": "Tu meta de ahorro de $250.000 ya está cubierta.",
      "data": { "goalAmount": 250000, "monthSavings": 300000, "surplus": 50000 }
    }
  ]
}
```

`recommendations` es exactamente la lista que devuelve la función de 4.2.1 con las cifras de ese mes (vacía si ninguna regla aplica).

### Decisiones aprobadas por el desarrollador (E1 a E6, 2026-12-01)

El desarrollador aprobó E1 a E6 con la opción recomendada (R) en todas. Las alternativas quedan como registro de lo descartado.

> Decisión aprobada E1 — **compras con tarjeta en el gasto por categoría.** ADR-014 y `CLAUDE.md` dicen que las compras de `creditpurchases` cuentan por su categoría en el mes de la compra, pero hoy `GET /reports/categories` solo suma egresos ordinarios de `transactions` (decisión (2) de 3.1.2, que anticipó este cambio «cuando exista el módulo de tarjetas»). Los criterios de 4.2.1 suponen que el servicio pasa las compras con tarjeta. **Opciones:** (R) la regla usa **exactamente las mismas cifras** que `GET /reports/categories` (hoy sin compras con tarjeta), de modo que el aviso coincide con lo que el usuario ve en sus reportes; incluir las compras con tarjeta se resuelve en un paquete aparte para ambos endpoints a la vez, y entonces se corrige CA-RF18-08 (`total` ya no sería igual a `expenses`). (B) incluirlas ya en este paquete: hay que sumar `creditpurchases` por mes de compra y categoría **y** cambiar `GET /reports/categories` y la comparación por categoría para que no se contradigan (o aceptar que el aviso no coincida con el reporte); crece el paquete, se reabren los criterios de 3.1.2/3.2 y hay que decidir qué fecha y qué monto de la compra cuentan (valor total, no cuota). Costo de R: hasta ese paquete, quien gasta con tarjeta no recibe avisos de categoría por esos gastos. Afecta a CA-RF46-47 y 57.
> Decisión aprobada E2 — **la entrada «Sin categoría»** (`categoryId` `null`) del reporte por categoría. **Opciones:** (R) se excluye de la regla: no se le puede decir al usuario «tu gasto en Sin categoría subió» ni tiene `categoryId` que enviar al frontend. (B) entra como cualquier otra, con `categoryId` `null` (rompería el contrato de D1, que pide `categoryId` texto). Afecta a CA-RF46-53.
> Decisión aprobada E3 — **mes futuro o sin ningún movimiento ni meta.** **Opciones:** (R) responde `200` con la lista que las reglas den (normalmente solo `NO_GOAL`), igual que `GET /savings/progress` (CA-RF22-09), sin importar qué tan lejano sea el mes. (B) `404`, descartada: no es un recurso que «no exista», es un cálculo. Afecta a CA-RF46-41 y 42.
> Decisión aprobada E4 — **mes anterior.** R: es el **mes calendario anterior** al consultado (enero → diciembre del año previo), no «los 30 días anteriores» ni el último mes con datos. Con un mes anterior sin gasto en una categoría, esa categoría no se dispara (D8). Afecta a CA-RF46-49 a 52.
> Decisión aprobada E5 — **orden de las categorías que se pasan a la función** (en un empate de aumento en pesos gana la primera, D10). **Opciones:** (R) el orden de `GET /reports/categories`: mayor gasto del mes primero y, con el mismo gasto, nombre en orden alfabético del español; las categorías sin gasto el mes consultado van después, también por nombre. Es estable y se puede explicar. (B) alfabético por nombre solamente. Afecta a CA-RF46-55.
> Decisión aprobada E6 — **qué incluye la respuesta.** R: solo `period` y `recommendations`; las cifras base (ingreso, egresos, meta) ya las entrega `GET /savings/progress` y repetirlas duplicaría contrato. Alternativa: incluir también un resumen de cifras. Afecta a CA-RF46-32.

### Mes base de los ejemplos

Salvo que un criterio diga otra cosa, «el mes base» es `2026-11` del usuario A con las transacciones del mes base de 4.3.1 (`ownIncome` 3.000.000, `expenses` 2.700.000, `monthSavings` 300.000), donde el arriendo de 1.200.000 es de la categoría personal `Arriendo` y el mercado de 600.000 es de la categoría personal `Mercado`. **Octubre de 2026 no tiene movimientos** salvo que se diga lo contrario (así ninguna categoría se dispara). «Con meta de 250.000» es una meta `FIXED_AMOUNT` de 250.000 para el mes consultado. Los gastos de categoría de un mes anterior son egresos `REGULAR` de esa categoría. «Responde exactamente» significa `200` y que la lista no trae otra recomendación.

---

## RF-46 — Endpoint de recomendaciones

### Contrato, sesión y parámetros

#### CA-RF46-32 — La respuesta tiene exactamente `period` y `recommendations`

- **Dado** el mes base con meta de 250.000 y `Mercado` de 400.000 en octubre
- **Cuando** el usuario consulta `GET /savings/recommendations?month=2026-11`
- **Entonces** responde `200` con exactamente las claves `period` (`"2026-11"`) y `recommendations` (un arreglo); cada recomendación tiene exactamente `code`, `message` y `data`, los montos de `data` son números (no textos) y no aparecen `userId`, `_id` ni `__v` en ningún nivel (E6)

#### CA-RF46-33 — Sin sesión válida responde 401

- **Dado** un usuario sin sesión, con un token inválido o con uno vencido
- **Cuando** consulta `GET /savings/recommendations`
- **Entonces** responde `401` con el formato estándar (`code` `INVALID_SESSION`, `action` «Vuelve a iniciar sesión») y sin datos de nadie

#### CA-RF46-34 — Parámetros inválidos

- **Dado** un usuario con sesión
- **Cuando** consulta `GET /savings/recommendations` con `month=2026-13`, `month=noviembre`, `month=2026-1`, con `from=2026-11-01&to=2026-11-30`, con un parámetro desconocido, o con `X-Time-Zone: No/Existe` (también cuando se envía un `month` válido)
- **Entonces** responde `400` con el formato estándar (`message` arreglo, `code` `VALIDATION_ERROR`, `action` «Revisa los datos marcados») y no calcula nada

#### CA-RF46-35 — Un `month` explícito calcula ese mes

- **Dado** el mes base con meta de 250.000 y, además, un egreso ordinario de 900.000 el 1 de diciembre de 2026
- **Cuando** consulta `GET /savings/recommendations?month=2026-11`
- **Entonces** responde exactamente un `GOAL_MET` con `monthSavings` 300.000 y `period` `"2026-11"` (el egreso de diciembre no cuenta; los extremos del mes, 1 y 30, sí)

#### CA-RF46-36 — Sin `month`, el mes actual según la zona horaria del usuario

- **Dado** que en UTC es el 1 de diciembre de 2026 a las 03:00 (en Bogotá todavía es el 30 de noviembre, 10:00 p. m.), el mes base, una meta de monto fijo de 300.000 para `2026-11` y otra de 100.000 para `2026-12`
- **Cuando** consulta `GET /savings/recommendations` con `X-Time-Zone: America/Bogota`, y luego sin el header
- **Entonces** con el header `period` es `"2026-11"` y responde exactamente un `GOAL_MET` con `goalAmount` 300.000 y `surplus` 0; sin el header (UTC) `period` es `"2026-12"` y responde exactamente un `GOAL_AT_RISK` con `goalAmount` 100.000 y `missing` 100.000; con `month=2026-12` explícito y el header de Bogotá, `period` es `"2026-12"` (la zona solo decide el mes actual)

### Cifras del mes: ingreso propio, egresos y meta

#### CA-RF46-37 — Mes con meta cubierta

- **Dado** el mes base con meta de 250.000
- **Cuando** consulta `GET /savings/recommendations?month=2026-11`
- **Entonces** responde exactamente `[ GOAL_MET ]` con `data` `{ goalAmount: 250000, monthSavings: 300000, surplus: 50000 }` y `message` `Tu meta de ahorro de $250.000 ya está cubierta.`

#### CA-RF46-38 — Mes sin meta

- **Dado** el mes base y ninguna meta para `2026-11`
- **Cuando** consulta el mes
- **Entonces** responde exactamente `[ NO_GOAL ]` con `data` `{ monthSavings: 300000 }` y el `message` de CA-RF46-03

#### CA-RF46-39 — La meta de porcentaje se calcula sobre el ingreso propio, sin el dinero recibido

- **Dado** el mes base (incluye un préstamo recibido de 500.000 como `BORROWED_MONEY`) y una meta `PERCENTAGE` de 20
- **Cuando** consulta el mes
- **Entonces** responde exactamente un `GOAL_AT_RISK` con `data` `{ goalAmount: 600000, monthSavings: 300000, missing: 300000 }` (20 % de 3.000.000, no de 3.500.000) y `message` `Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.`

#### CA-RF46-40 — La meta de otro mes no se usa

- **Dado** el mes base y una meta de 250.000 solo para `2026-12`
- **Cuando** consulta `2026-11` y luego `2026-12`
- **Entonces** `2026-11` responde exactamente `[ NO_GOAL ]`; `2026-12` (sin movimientos) responde exactamente un `GOAL_AT_RISK` con `goalAmount` 250.000 y `missing` 250.000

#### CA-RF46-41 — Una meta de monto 0 no es «sin meta» y la lista vacía es un `200`

- **Dado** una meta `PERCENTAGE` de 20 para `2026-11` y ninguna transacción ese mes (el monto de la meta es 0)
- **Cuando** consulta `2026-11`
- **Entonces** responde `200` con `recommendations` `[]`: ni `NO_GOAL` (la meta existe) ni aviso de meta (D7); no es un `404` (E3)

#### CA-RF46-42 — Un mes futuro o sin ningún movimiento ni meta responde `200`

- **Dado** que el usuario no tiene transacciones ni meta para `2031-05`
- **Cuando** consulta `2031-05`
- **Entonces** responde `200` con `period` `"2031-05"` y exactamente `[ NO_GOAL ]` con `data` `{ monthSavings: 0 }`; no es un `404` (E3, D11)

#### CA-RF46-43 — Las cifras son las de `GET /savings/progress`

- **Dado** el mes base con una meta `PERCENTAGE` de 20
- **Cuando** consulta `GET /savings/progress?month=2026-11` y `GET /savings/recommendations?month=2026-11`
- **Entonces** `data.monthSavings` es igual a `monthSavings` del progreso y `data.goalAmount` es igual a `goal.goalAmount` (una sola regla de flujo de caja y una sola conversión de la meta a pesos, sin duplicarlas)

#### CA-RF46-44 — Los pagos de tarjeta y los abonos cuentan como egresos; el dinero recibido no es ingreso propio

- **Dado** el mes `2026-11` con un ingreso ordinario de 1.000.000, un `CARD_PAYMENT` de 800.000, un `DEBT_PAYMENT` de 300.000, un préstamo recibido de 500.000 (`BORROWED_MONEY`) y ninguna meta
- **Cuando** consulta el mes
- **Entonces** responde exactamente, en este orden, `NO_GOAL` (`monthSavings` −100.000) y `EXPENSES_EXCEED_INCOME` con `data` `{ ownIncome: 1000000, expenses: 1100000, excess: 100000 }` y `message` `Este mes tus egresos superan tu ingreso propio en $100.000.` (ADR-014: el préstamo no suma al ingreso propio ni tapa el exceso)

#### CA-RF46-45 — `data` conserva la precisión completa y el `message` la redondea (RNF-11)

- **Dado** un ingreso ordinario de 1.254.700, un `CARD_PAYMENT` de 119.802,13 (la cuota de referencia: $1.254.700 a 12 cuotas con E.A. 29,21 %) y una meta de 1.200.000 en `2026-11`
- **Cuando** consulta el mes
- **Entonces** responde exactamente un `GOAL_AT_RISK` con `data.monthSavings` 1.134.897,87 y `data.missing` 65.102,13 (con `toBeCloseTo(…, 2)`; sin redondear al peso) y `message` `Tu meta de ahorro está en riesgo: te faltan $65.102 para cubrirla.`

### Gasto por categoría y mes anterior

#### CA-RF46-46 — Una categoría que sube 30 % o más frente al mes anterior se avisa

- **Dado** el mes base con meta de 250.000 y, en octubre de 2026, un egreso ordinario de `Mercado` de 400.000
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente, en este orden, `CATEGORY_SPIKE` y `GOAL_MET`; el primero tiene `data` `{ categoryId: <id de Mercado>, name: 'Mercado', monthSpending: 600000, previousMonthSpending: 400000, increase: 200000, increasePercentage: 50 }` y `message` `Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.`

#### CA-RF46-47 — El gasto por categoría es el de `GET /reports/categories` de cada mes

- **Dado** el mes base con meta de 250.000 y `Mercado` de 400.000 en octubre; además, un `CARD_PAYMENT` de 900.000 en octubre y un `DEBT_PAYMENT` de 800.000 en noviembre (sin categoría)
- **Cuando** consulta `GET /reports/categories` de `2026-10` y de `2026-11`, y luego `GET /savings/recommendations?month=2026-11`
- **Entonces** `data.previousMonthSpending` (400.000) es el `total` de `Mercado` en el reporte de octubre y `data.monthSpending` (600.000) el de noviembre; los pagos de tarjeta y los abonos no son gasto por categoría (ADR-014) y no cambian el resultado. (Las compras con tarjeta dependen de E1: ver CA-RF46-57)

#### CA-RF46-48 — El umbral de 30 % es exacto en el endpoint

- **Dado** el mes base con meta de 250.000 al que se le suma un egreso ordinario de `Hogar` de 260.000 en noviembre (con un ingreso ordinario adicional del mismo monto, para que `monthSavings` siga en 300.000) y `Hogar` de 200.000 en octubre; y, en otro caso, lo mismo con `Hogar` de 259.999 en noviembre
- **Cuando** consulta `2026-11` en cada caso
- **Entonces** el primero incluye un `CATEGORY_SPIKE` con `increase` 60.000 y `increasePercentage` 30; el segundo responde exactamente `[ GOAL_MET ]` (un peso por debajo, no dispara)

#### CA-RF46-49 — Solo cuenta el mes calendario anterior

- **Dado** el mes base con meta de 250.000, `Mercado` de 1.000.000 en septiembre de 2026, sin gasto de `Mercado` en octubre y 600.000 en noviembre
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ GOAL_MET ]`: sin gasto en octubre no hay con qué comparar (D8, E4) y septiembre no se usa

#### CA-RF46-50 — En enero el mes anterior es diciembre del año previo

- **Dado** la categoría `Mercado` con 1.000.000 en noviembre de 2026, 400.000 en diciembre de 2026 y 600.000 en enero de 2027, sin meta
- **Cuando** consulta `GET /savings/recommendations?month=2027-01`
- **Entonces** incluye un `CATEGORY_SPIKE` de `Mercado` con `previousMonthSpending` 400.000, `monthSpending` 600.000 y `increasePercentage` 50 (E4)

#### CA-RF46-51 — Los extremos de fin de mes y febrero bisiesto

- **Dado** la categoría `Mercado` con egresos de 100.000 el 1 de febrero de 2028 y 300.000 el 29 de febrero de 2028 (400.000 en el mes), y de 600.000 el 31 de marzo de 2028, sin meta
- **Cuando** consulta `GET /savings/recommendations?month=2028-03`
- **Entonces** incluye un `CATEGORY_SPIKE` de `Mercado` con `previousMonthSpending` 400.000 y `monthSpending` 600.000 (los días 1 y 29 de febrero y 31 de marzo cuentan en su mes; el mes anterior de marzo es febrero aunque febrero no tenga día 31)

#### CA-RF46-52 — Una categoría nueva o una que dejó de gastarse no disparan

- **Dado** el mes base con meta de 250.000, `Mercado` de 600.000 en noviembre y sin gasto en octubre, y `Salud` con 300.000 en octubre y sin gasto en noviembre
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ GOAL_MET ]`, sin error (D8: la categoría nueva no tiene con qué compararse; la que bajó a 0 no sube)

#### CA-RF46-53 — El gasto «Sin categoría» no genera aviso de categoría

- **Dado** el mes base con meta de 250.000 y gasto de una categoría que ya no se encuentra de 100.000 en octubre y de 300.000 en noviembre (el reporte por categoría lo reúne en `Sin categoría`), con un ingreso ordinario adicional de 300.000 en noviembre para que `monthSavings` siga en 300.000
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ GOAL_MET ]`: ningún `CATEGORY_SPIKE` con nombre `Sin categoría` ni con `categoryId` `null` (E2)

#### CA-RF46-54 — Si varias se disparan, solo se avisa la de mayor aumento en pesos

- **Dado** el mes base con meta de 250.000, en octubre `Mercado` de 400.000 y `Arriendo` de 800.000 (noviembre: `Mercado` 600.000, +200.000, 50 %; `Arriendo` 1.200.000, +400.000, 50 %)
- **Cuando** consulta `2026-11`
- **Entonces** hay un solo `CATEGORY_SPIKE` y es el de `Arriendo` (`increase` 400.000)

#### CA-RF46-55 — Con empate en pesos el resultado es estable: gana la de mayor gasto del mes, luego la de nombre primero

- **Dado** el mes `2026-11` con meta de 250.000 y dos categorías con el mismo aumento de 100.000: `Salud` de 300.000 a 400.000 y `Mercado` de 100.000 a 200.000; y, en otro caso, `Mercado` y `Alimentación` ambas de 100.000 a 200.000
- **Cuando** consulta el mes varias veces en cada caso, creando las categorías y los movimientos en distinto orden
- **Entonces** el primer caso avisa siempre `Salud` (mayor gasto del mes); el segundo avisa siempre `Alimentación` (mismo gasto, nombre primero en orden alfabético del español); nunca depende del orden de creación (E5, D10)

#### CA-RF46-56 — Varios avisos a la vez salen en el orden de 4.2.1

- **Dado** `2026-11` con un ingreso ordinario de 1.000.000, egresos de 1.200.000 de los cuales `Mercado` es 200.000 (100.000 en octubre) y ninguna meta
- **Cuando** consulta el mes
- **Entonces** responde exactamente, en este orden, `NO_GOAL`, `EXPENSES_EXCEED_INCOME` y `CATEGORY_SPIKE` (`Mercado`, `increase` 100.000, `increasePercentage` 100), como en CA-RF46-25 (D4)

#### CA-RF46-57 — Las compras con tarjeta no cuentan en el gasto por categoría (E1)

- **Dado** el mes base con meta de 250.000, `Mercado` de 600.000 en octubre (igual al de noviembre, así que no sube) y, en noviembre, una compra con tarjeta de crédito de `Mercado` de 500.000 registrada en `creditpurchases`
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ GOAL_MET ]`: la compra con tarjeta no cuenta en el gasto por categoría, igual que en `GET /reports/categories` (ni en `expenses`, ADR-014); incluirla en ambos endpoints queda para un paquete aparte

> **Sin vigencia desde el paquete 3.1.5** (aprobado): ese paquete incluye las compras con tarjeta en el gasto por categoría de ambos endpoints. Lo reemplaza CA-RF46-64; su prueba se reescribió con ese ID.

#### CA-RF46-62 — En enero se lee exactamente diciembre del año previo, no el mes actual ni otro cercano

> Agregado en refuerzo, pendiente de aprobación. Complementa a CA-RF46-50, que usa 2027-01 y diciembre de 2026: con un reloj en diciembre de 2026 un `month` vacío (el mes actual) daba el mismo resultado.

- **Dado** la categoría `Mercado` con 1.000.000 en noviembre de 2098, 400.000 en diciembre de 2098, 600.000 en enero de 2099 y 900.000 en el mes actual real del servidor, sin meta
- **Cuando** consulta `GET /savings/recommendations?month=2099-01`
- **Entonces** incluye un `CATEGORY_SPIKE` de `Mercado` con `monthSpending` 600.000, `previousMonthSpending` 400.000 y `increasePercentage` 50 (solo diciembre del año previo cuenta como mes anterior)

#### CA-RF46-63 — El mes anterior de los meses con un solo dígito previo se resuelve bien

> Agregado en refuerzo, pendiente de aprobación.

- **Dado** `Mercado` con 600.000 en el mes consultado, 400.000 en el mes anterior calendario y 1.000.000 en el mes anterior a ese (caso `2027-03`: febrero y enero; caso `2027-10`: septiembre y agosto), sin meta
- **Cuando** consulta `GET /savings/recommendations?month=<month>`
- **Entonces** el `CATEGORY_SPIKE` de `Mercado` trae `monthSpending` 600.000 y `previousMonthSpending` 400.000 en ambos casos

### Datos de otros usuarios y consistencia

#### CA-RF46-58 — Los datos de otro usuario nunca cuentan

- **Dado** el mes base del usuario A con meta de 250.000, y el usuario B con, en los mismos meses, ingresos de 9.000.000, egresos de 8.000.000 con gran aumento en una categoría suya y en una categoría general («Otros») y una meta de 5.000.000
- **Cuando** A consulta `2026-11`
- **Entonces** el resultado es el de CA-RF46-37 (nada de B); y un usuario C sin datos recibe exactamente `[ NO_GOAL ]` con `monthSavings` 0

#### CA-RF46-59 — El resultado refleja de inmediato los cambios

- **Dado** el mes base con una meta `PERCENTAGE` de 20 (en riesgo, `missing` 300.000)
- **Cuando** el usuario ajusta la meta a 5 con `PATCH /savings/goals/:id`, luego registra un egreso ordinario de `Mercado` de 1.000.000 y consulta tras cada cambio
- **Entonces** primero responde exactamente `[ GOAL_MET ]` (`goalAmount` 150.000); luego, con el nuevo egreso, `expenses` pasa a 3.700.000 y `monthSavings` a −700.000, y responde exactamente `[ EXPENSES_EXCEED_INCOME ]` con `excess` 700.000, sin `GOAL_AT_RISK` ni `GOAL_MET` (se calcula al consultar; no hay valores guardados que se queden viejos)

#### CA-RF46-60 — Consultar no modifica nada ni exige `Idempotency-Key`

- **Dado** el mes base con una meta cuyo `actualSavings` es 150.000, y la variable `IDEMPOTENCY_REQUIRED=true`
- **Cuando** consulta varias veces el mes, sin `Idempotency-Key`
- **Entonces** responde `200` siempre (el `GET` no pide la clave), la meta conserva `actualSavings` 150.000 y su `updatedAt` no cambia, y no se crea ni se edita ningún documento en ninguna colección (ADR-0015: se calcula al consultar, sin guardarse)

### Documentación Swagger

#### CA-RF46-61 — La ruta y su respuesta están documentadas con detalle

- **Dado** la documentación OpenAPI generada
- **Cuando** se revisa `GET /savings/recommendations`
- **Entonces** cumple lo siguiente. La prueba `src/savings/recommendations-swagger.spec.ts` comprueba la etiqueta `savings`, las respuestas 200, 400, 401 y 500, el parámetro `month`, el header `X-Time-Zone` (y ningún `Idempotency-Key`), que la descripción menciona `/savings/progress`, `/reports/categories`, ADR-014, el umbral «30 %», el mes anterior, la lista vacía y cada uno de los cinco `code`, y que `period`, `recommendations`, `code`, `message` y `data` tienen descripción y ejemplo, con `code` documentando los cinco valores de la enumeración.

`src/common/swagger.spec.ts` fallará si la ruta nueva o su DTO de respuesta no tiene etiqueta (`savings`), resumen, descripción detallada, respuestas de error (400, 401, 500) y `description` + `example` en cada propiedad; debe documentar además el header `X-Time-Zone` y el parámetro `month`. La descripción del endpoint debe explicar: de dónde salen las cifras (las mismas de `GET /savings/progress` y de `GET /reports/categories`, regla de flujo de caja de ADR-014), el mes anterior calendario, las cinco reglas con su umbral de 30 %, que solo se avisa la categoría de mayor aumento, que `meta en riesgo` no se suma a `gastos superan ingresos`, el orden fijo de la lista, que `[]` es una respuesta válida, y el significado de las cifras de `data` de cada `code` (el DTO documenta los cinco valores de `RecommendationCode` y un ejemplo de `data`). Si el cliente debe conocer reglas nuevas, se resume también en la descripción general de `src/common/swagger.ts`. No es una prueba de este paquete, pero su cumplimiento forma parte de darlo por terminado.

---

## Revisión por el paquete 3.1.5 — Compras con tarjeta en el gasto por categoría (RF-46)

Estado: **Aprobado** por el desarrollador (decisiones F1 a F4 en la opción (R)). No reescribe lo aprobado: propone qué cambia y agrega criterios nuevos (CA-RF46-64 a 75). El detalle de la regla y las decisiones F1 a F4 están en `criterios/03-reportes.md`, paquete 3.1.5 (en especial: la compra cuenta por su `value` completo en el mes de su `date`; los avances no cuentan; el contrato de las respuestas no cambia, F3).

### Qué se revisó y cómo queda

- **E1 (aprobada R):** «la regla usa exactamente las mismas cifras que `GET /reports/categories` … incluir las compras con tarjeta se resuelve en un paquete aparte para ambos endpoints a la vez». Ese paquete es el 3.1.5: la decisión **no cambia**, se cumple. Lo que deja de ser verdad es la frase «hoy sin compras con tarjeta» y el «costo de R» (quien gasta con tarjeta no recibía avisos): con 3.1.5, esos gastos sí avisan.
- **CA-RF46-47:** las aserciones **no cambian** (con mes base, pago de tarjeta y abono, sin compras). Su paréntesis final («las compras con tarjeta dependen de E1: ver CA-RF46-57») pasa a decir «ver CA-RF46-64 a 67».
- **CA-RF46-57 (propuesta de reemplazo, necesita tu aprobación):** hoy exige que una compra con tarjeta de Mercado de 500.000 **no** cuente (responde `[ GOAL_MET ]`). Con 3.1.5 la compra cuenta, así que con esos mismos datos (Mercado 600.000 en octubre; 600.000 en egresos más la compra de 500.000 en noviembre) el gasto de noviembre es 1.100.000, el aumento 500.000 (83,33 %) y la respuesta pasa a ser `[ CATEGORY_SPIKE, GOAL_MET ]`. Ese es exactamente CA-RF46-64, que **reemplaza** a CA-RF46-57: CA-RF46-57 queda sin vigencia y su prueba en `src/savings/recommendations-categories.integration.spec.ts` se reescribe como la de CA-RF46-64.
- **CA-RF46-61 (Swagger):** se agrega que la descripción de `GET /savings/recommendations` dice que el gasto por categoría incluye las compras con tarjeta (ver CA-RF46-75). La prueba `src/savings/recommendations-swagger.spec.ts` se amplía.
- **Criterios de 4.2.1 (función pura), D1 a D12, CA-RF46-01 a 31, CA-RF46-32 a 56 y 58 a 63:** sin cambio. La función ya recibe `spendingByCategory` sin saber de dónde sale; `ownIncome`, `expenses`, `goalAmount` y `monthSavings` **no** cambian (una compra no es una transacción, ADR-014).
- **Nota de CA-RF46-53 (E2):** «Sin categoría» sigue excluida; ahora también cuando viene de una compra (CA-RF46-70).

### Mes base y convenciones

Las del paquete 4.2.2 (mes base `2026-11` del usuario A; octubre sin movimientos; «con meta de 250.000» = meta `FIXED_AMOUNT`). Las compras son de la tarjeta «Visa» del usuario, `PURCHASE` salvo que digan `CASH_ADVANCE`; el monto que cuenta es el `value` y el mes el de su `date`. «Responde exactamente» significa `200` y que la lista no trae otra recomendación.

### Criterios nuevos

#### CA-RF46-64 — Una categoría que sube 30 % o más por compras con tarjeta se avisa (reemplaza a CA-RF46-57)

- **Dado** el mes base con meta de 250.000, `Mercado` de 600.000 en egresos ordinarios en octubre, y en noviembre, además de sus egresos de 600.000, una compra de `Mercado` de 500.000 (a 12 cuotas, registrada en `creditpurchases`)
- **Cuando** consulta `GET /savings/recommendations?month=2026-11`
- **Entonces** responde exactamente, en este orden, `CATEGORY_SPIKE` y `GOAL_MET`; el primero tiene `data` `{ categoryId: <id de Mercado>, name: 'Mercado', monthSpending: 1100000, previousMonthSpending: 600000, increase: 500000, increasePercentage: 83,33… }` (`toBeCloseTo(83.3333, 4)`) y `message` `Tu gasto en Mercado subió $500.000 (83 %) frente al mes anterior.`; la `GOAL_MET` sigue con `monthSavings` 300.000 (la compra no afecta el balance)

#### CA-RF46-65 — Una categoría que solo tiene compras con tarjeta también se compara

- **Dado** el mes base con meta de 250.000 y la categoría `Salud` con una compra de 100.000 en octubre y otra de 150.000 en noviembre, sin egresos ordinarios de `Salud`
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente un `CATEGORY_SPIKE` de `Salud` (`previousMonthSpending` 100.000, `monthSpending` 150.000, `increase` 50.000, `increasePercentage` 50) y un `GOAL_MET` con `monthSavings` 300.000

#### CA-RF46-66 — El mes anterior también suma las compras con tarjeta

- **Dado** el mes base con meta de 250.000, una compra de `Mercado` de 400.000 en octubre (sin egresos ordinarios de `Mercado` ese mes) y los 600.000 de egresos ordinarios de `Mercado` en noviembre
- **Cuando** consulta `2026-11`
- **Entonces** el `CATEGORY_SPIKE` de `Mercado` trae `previousMonthSpending` 400.000, `monthSpending` 600.000, `increase` 200.000 y `increasePercentage` 50 (igual que CA-RF46-46, con el mes anterior en compras)

#### CA-RF46-67 — El gasto por categoría es el de `GET /reports/categories` con compras presentes

- **Dado** el mes base con meta de 250.000, `Mercado` de 400.000 en egresos ordinarios y una compra de `Mercado` de 100.000 en octubre; en noviembre una compra de `Mercado` de 300.000, un `CARD_PAYMENT` de 900.000, un `DEBT_PAYMENT` de 800.000 y un avance de 700.000 (con su transacción `BORROWED_MONEY`)
- **Cuando** consulta `GET /reports/categories` de `2026-10` y de `2026-11`, y luego `GET /savings/recommendations?month=2026-11`
- **Entonces** `data.previousMonthSpending` (500.000) es el `total` de `Mercado` en el reporte de octubre y `data.monthSpending` (900.000) el de noviembre; el pago de tarjeta, el abono y el avance no cambian el resultado (CA-RF46-47, ahora con compras)

#### CA-RF46-68 — Un avance no genera aviso de categoría

- **Dado** el mes base con meta de 250.000, un avance en efectivo de 300.000 en octubre y otro de 900.000 en noviembre (cada uno con su transacción `BORROWED_MONEY` y su compra `CASH_ADVANCE` en la categoría de respaldo «Otros egresos»)
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ GOAL_MET ]`: ningún `CATEGORY_SPIKE` de «Otros egresos» (un avance es dinero recibido, no gasto: ADR-014)

#### CA-RF46-69 — Las compras no cambian el ingreso propio, los egresos ni la meta

- **Dado** el mes base con una meta `PERCENTAGE` de 20 (en riesgo, `missing` 300.000) y una compra de `Hogar` de 2.000.000 en noviembre
- **Cuando** consulta `GET /savings/recommendations?month=2026-11` y `GET /savings/progress?month=2026-11`
- **Entonces** `recommendations` incluye exactamente un `GOAL_AT_RISK` con `data` `{ goalAmount: 600000, monthSavings: 300000, missing: 300000 }` y ningún `EXPENSES_EXCEED_INCOME`; el progreso sigue con `expenses` 2.700.000 y `monthSavings` 300.000 (las compras no son egresos hasta que se paga la tarjeta)

#### CA-RF46-70 — Una compra cuya categoría no se encuentra no genera aviso de categoría

- **Dado** el mes base con meta de 250.000 y compras de 100.000 en octubre y de 300.000 en noviembre cuyo `categoryId` no corresponde a ninguna categoría (el reporte por categoría las reúne en `Sin categoría`)
- **Cuando** consulta `2026-11`
- **Entonces** responde exactamente `[ GOAL_MET ]`: ningún `CATEGORY_SPIKE` con nombre `Sin categoría` ni con `categoryId` `null` (E2)

#### CA-RF46-71 — Las compras de otro usuario no cuentan

- **Dado** el mes base del usuario A con meta de 250.000, y el usuario B con compras en octubre y noviembre con gran aumento en una categoría suya y en una categoría general (`Mercado`)
- **Cuando** A consulta `2026-11`
- **Entonces** responde lo de CA-RF46-37 (nada de B)

#### CA-RF46-72 — El umbral de 30 % es exacto con gasto de las dos fuentes

- **Dado** el mes base con meta de 250.000 al que se le suma, en noviembre, un egreso ordinario de `Hogar` de 100.000 y una compra de `Hogar` de 160.000 (con un ingreso ordinario adicional de 100.000 para que `monthSavings` siga en 300.000) y, en octubre, una compra de `Hogar` de 200.000; y, en otro caso, lo mismo con la compra de noviembre de 159.999
- **Cuando** consulta `2026-11` en cada caso
- **Entonces** el primero incluye un `CATEGORY_SPIKE` de `Hogar` con `monthSpending` 260.000, `increase` 60.000 y `increasePercentage` 30; el segundo responde exactamente `[ GOAL_MET ]` (como CA-RF46-48)

#### CA-RF46-73 — Con empate en pesos, el gasto del mes incluye las compras (E5)

- **Dado** el mes `2026-11` con meta de 250.000 y dos categorías con el mismo aumento de 100.000: `Salud` con una compra de 300.000 en octubre y otra de 400.000 en noviembre, y `Ocio` con egresos ordinarios de 100.000 en octubre y de 200.000 en noviembre (con un ingreso ordinario adicional de 200.000 en noviembre); y, en otro caso, `Ocio` y `Alimentación` ambas de 100.000 a 200.000, la primera con compras y la segunda con egresos ordinarios
- **Cuando** consulta el mes varias veces en cada caso, creando las categorías y los movimientos en distinto orden
- **Entonces** el primer caso avisa siempre `Salud` (mayor gasto del mes, contando compras); el segundo avisa siempre `Alimentación` (mismo gasto, nombre primero); nunca depende del orden de creación ni de la fuente del gasto

#### CA-RF46-74 — Registrar o eliminar una compra se refleja de inmediato

- **Dado** el mes base con meta de 250.000, `Mercado` de 600.000 en egresos ordinarios en octubre y noviembre (responde `[ GOAL_MET ]`)
- **Cuando** el usuario registra una compra de `Mercado` de 500.000 en noviembre con `POST /cards/:cardId/purchases` y consulta, y luego la elimina con `DELETE` y consulta de nuevo
- **Entonces** tras registrarla responde `[ CATEGORY_SPIKE, GOAL_MET ]` (`Mercado` de 600.000 a 1.100.000) y tras eliminarla vuelve a `[ GOAL_MET ]`, sin valores guardados que se queden viejos

#### CA-RF46-75 — La documentación menciona las compras con tarjeta

- **Dado** la documentación OpenAPI generada
- **Cuando** se revisa `GET /savings/recommendations` y la etiqueta `savings` (en `src/common/swagger.ts`)
- **Entonces** la descripción del endpoint dice que el gasto por categoría incluye las compras con tarjeta de crédito (por su valor completo, en el mes de su fecha; los avances no cuentan) porque usa las mismas cifras que `GET /reports/categories`, y que las compras no cambian `monthSavings`; y la descripción de la etiqueta `savings` (que hoy dice solo «el gasto por categoría de `/reports/categories`») lo recoge. La prueba `src/savings/recommendations-swagger.spec.ts` lo comprueba, ignorando mayúsculas y tildes (amplía CA-RF46-61)
