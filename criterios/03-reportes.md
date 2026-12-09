# Criterios de aceptación — 3 Reportes y visualización

> Identificadores en inglés desde el 2026-12-08 (ADR-0019, `coordinacion/contratos/glosario-ingles.md`): rutas, campos, enumeraciones, códigos, el header `X-Time-Zone` y los nombres de clases y métodos. Los `message` de validación siguen en español y empiezan por el nombre del campo en inglés (`from no puede ser posterior a to`); los textos de las recomendaciones y los nombres de las categorías del sistema también. Los valores del parámetro `type` de la comparación conservan el estilo en minúsculas (`balance`, `income-expenses`, `category`).

Estado: Aprobado (paquetes 3.1.1 y 3.1.2)

## Paquete 3.1.1 — Agregación por periodo (TDD)

Cubre RF-13, RF-14 y RF-20 (CU-07, "Consultar reporte del periodo"): el resumen numérico de un periodo. Servicio previsto: `ReportsService.getByPeriod(period)`. Reglas de ADR-014 (CLAUDE.md §5) y RNF-11 (precisión completa, el redondeo al peso es del frontend).

### Contrato propuesto (a aprobar)

Los RF y el Documento de Diseño no fijan el endpoint, así que las pruebas se escribirán contra este contrato. Si lo cambias, cambian los criterios.

- `GET /reports/period`, protegido con la sesión.
- Parámetros de consulta, todos opcionales: `month` (`YYYY-MM`) **o** el par `from` + `to` (`YYYY-MM-DD`, ambos incluidos). Sin ninguno, se usa el mes actual (RF-13).
- Respuesta 200:
  `{ from, to, income, expenses, cardPayments, debtPayments, borrowedMoney, balance, availableMoney }`
  - `availableMoney` = `balance + borrowedMoney` (préstamos y avances incluidos). Agregado por el paquete 6.1.2 (D1, aprobada el 2026-11-27, ver `06-deudas.md`); `balance` no cambia.
  - `from` y `to`: el periodo efectivo, `YYYY-MM-DD`.
  - `income`: suma de las transacciones `INCOME` con `flowType` `REGULAR` (ingreso propio).
  - `expenses`: suma de las transacciones `EXPENSE` `REGULAR` (gasto propio).
  - `cardPayments`: suma de las `CARD_PAYMENT`, por la fecha del pago.
  - `debtPayments`: suma de las `DEBT_PAYMENT`.
  - `borrowedMoney`: suma de las `BORROWED_MONEY` (préstamos y avances), informada aparte.
  - `balance` = `income − expenses − cardPayments − debtPayments`: el dinero que entró o salió de verdad.
- Los totales se calculan al consultar (no se guardan): crear, editar o eliminar un movimiento se refleja de inmediato.
- Las fechas se guardan a medianoche UTC del día indicado, así que un día `YYYY-MM-DD` se compara tal cual (sin desfase por zona horaria).

### Decisiones que necesito de ti antes de escribir las pruebas

> Pendiente de decisión (1): **`borrowedMoney` y el balance.** ADR-014 lista lo que cuenta en el balance (ordinarios, pagos de tarjeta y abonos) y no menciona los préstamos ni los avances, que "se muestran aparte". Lo leí literal: `borrowedMoney` **no** suma al balance. Si prefieres que sí sume (es dinero disponible), el balance pasa a ser `… + borrowedMoney` y cambian CA-RF20-05 y CA-RF20-06.

> Pendiente de decisión (2): **`expenses` frente a `cardPayments` y `debtPayments`.** Propongo campos separados para que "egresos" siga siendo gasto propio (simétrico con "ingreso propio") y el balance se pueda explicar sumando los campos. La alternativa es un solo `expenses` que ya incluya pagos y abonos (balance = ingresos − egresos). Cambia CA-RF20-04 a CA-RF20-06.

> Pendiente de decisión (3): **alcance de RF-15, RF-16 y RF-19.** La EDT define el 3.1.1 como "agregación por rangos de fecha" y el 3.1.2 como agregación por categoría. La comparación entre periodos (RF-15/RF-16, `ReportsService.comparePeriods`) y la evolución (RF-19, `getTrend`) no tienen paquete propio en el 3.1. Estos criterios no los cubren; propongo tratarlos como un paquete aparte, o como parte del 3.1.2 si prefieres.

> Pendiente de decisión (4): **zona horaria del "mes actual".** El servidor corre en UTC y el usuario está en Colombia (UTC−5): el 31 de octubre a las 8 p. m. en Bogotá ya es 1 de noviembre en UTC. Los criterios de RF-13 usan una fecha a mitad de mes, donde no hay ambigüedad. No escribiré la prueba del cambio de mes hasta que decidas si "hoy" se calcula en UTC o en `America/Bogota`.

> Pendiente de decisión (5): las **compras con tarjeta** (`creditpurchases`, módulo 5) no afectan el balance el día de la compra (ADR-014) y cuentan en el gasto por categoría (3.1.2), así que no aparecen en este resumen. Se anota por si debe mostrarse algún total aparte más adelante.

---

## RF-13 — Reporte del mes actual por defecto

### CA-RF13-01 — Sin parámetros se usa el mes actual

- **Dado** que hoy es el 15 de octubre de 2026 y el usuario tiene movimientos del 1 al 31 de octubre y del mes anterior
- **Cuando** consulta `GET /reports/period` sin parámetros
- **Entonces** responde 200 con `from` `2026-10-01` y `to` `2026-10-31`, y los totales cuentan solo los movimientos de octubre

### CA-RF13-02 — El mes actual sin movimientos es un reporte en cero, no un error

- **Dado** un usuario que tiene movimientos en meses anteriores pero ninguno en el mes actual
- **Cuando** consulta `GET /reports/period` sin parámetros
- **Entonces** responde 200 con `income`, `expenses`, `cardPayments`, `debtPayments`, `borrowedMoney`, `balance` y `availableMoney` en `0` (CU-07, flujo 3a)

> Modificado por 6.1.2 (D1, 2026-11-27): se agrega `availableMoney`.

---

## RF-14 — Seleccionar otro periodo

### CA-RF14-01 — Un mes concreto

- **Dado** un usuario con movimientos en septiembre y octubre de 2026
- **Cuando** consulta `GET /reports/period?month=2026-09`
- **Entonces** responde 200 con `from` `2026-09-01` y `to` `2026-09-30`, y los totales cuentan solo los movimientos de septiembre

### CA-RF14-02 — Los bordes del mes están incluidos y los vecinos no

- **Dado** movimientos de $1.000 el 31 de agosto, el 1 de septiembre, el 30 de septiembre y el 1 de octubre de 2026
- **Cuando** consulta `?month=2026-09`
- **Entonces** cuenta solo los del 1 y el 30 de septiembre (total $2.000)

### CA-RF14-03 — Febrero de un año común

- **Dado** movimientos de $1.000 el 28 de febrero y el 1 de marzo de 2026
- **Cuando** consulta `?month=2026-02`
- **Entonces** `to` es `2026-02-28` y cuenta solo el del 28 de febrero

### CA-RF14-04 — Febrero de un año bisiesto

- **Dado** movimientos de $1.000 el 29 de febrero y el 1 de marzo de 2028
- **Cuando** consulta `?month=2028-02`
- **Entonces** `to` es `2028-02-29` y cuenta solo el del 29 de febrero

### CA-RF14-05 — Diciembre no se mezcla con enero del año siguiente

- **Dado** movimientos de $1.000 el 1 de diciembre y el 31 de diciembre de 2026, y el 1 de enero de 2027
- **Cuando** consulta `?month=2026-12`
- **Entonces** `from` es `2026-12-01`, `to` es `2026-12-31` y cuenta solo los dos de diciembre

### CA-RF14-06 — Un rango con `from` y `to`, ambos incluidos

- **Dado** movimientos de $1.000 el 9, el 10, el 15, el 20 y el 21 de octubre de 2026
- **Cuando** consulta `?from=2026-10-10&to=2026-10-20`
- **Entonces** responde con `from` `2026-10-10` y `to` `2026-10-20`, y cuenta los del 10, 15 y 20 (total $3.000)

### CA-RF14-07 — Un rango de un solo día

- **Dado** movimientos de $1.000 el 14, el 15 y el 16 de octubre de 2026
- **Cuando** consulta `?from=2026-10-15&to=2026-10-15`
- **Entonces** cuenta solo el del 15

### CA-RF14-08 — Un rango que cruza meses y años

- **Dado** movimientos de $1.000 el 30 de diciembre de 2026, el 2 de enero de 2027 y el 15 de febrero de 2027
- **Cuando** consulta `?from=2026-12-15&to=2027-01-15`
- **Entonces** cuenta solo los dos primeros

### CA-RF14-09 — `from` posterior a `to`

- **Dado** una consulta con `from=2026-10-20&to=2026-10-10`
- **Cuando** se envía
- **Entonces** responde 400 con el mensaje `desde no puede ser posterior a hasta`

### CA-RF14-10 — `month` con formato inválido

- **Dado** una consulta con `month` igual a `2026-13`, `2026-00`, `2026-9`, `octubre` o `2026-10-01`
- **Cuando** se envía
- **Entonces** responde 400 con un mensaje que empieza por `month` (`mes debe tener el formato YYYY-MM con un mes del 01 al 12`) y no calcula nada

> Pendiente de decisión: el texto exacto del mensaje no está definido; la prueba exigirá que empiece por `month`, como los demás mensajes de validación.

### CA-RF14-11 — Fechas del rango inválidas

- **Dado** una consulta con `from=2026-02-30` (día que no existe), o con `from=20-10-2026` (formato incorrecto)
- **Cuando** se envía
- **Entonces** responde 400 con el mismo mensaje del listado de transacciones (`desde debe ser una fecha real del calendario (YYYY-MM-DD)` o `desde debe tener el formato YYYY-MM-DD`), y lo mismo para `to`

### CA-RF14-12 — `month` no se mezcla con `from` o `to`

- **Dado** una consulta con `month=2026-10` y además `from` o `to`
- **Cuando** se envía
- **Entonces** responde 400 con un mensaje que explica que se elige un mes o un rango, no ambos

> Pendiente de decisión: confirmar que mezclarlos es un error y no que uno prevalece sobre el otro.

### CA-RF14-13 — `from` y `to` van juntos

- **Dado** una consulta con solo `from` o solo `to`
- **Cuando** se envía
- **Entonces** responde 400 con un mensaje que pide enviar ambos

> Pendiente de decisión: el listado de transacciones sí admite un rango abierto; para el reporte propongo exigir los dos extremos para que el resumen siempre tenga un periodo definido.

### CA-RF14-14 — El reporte es solo del usuario de la sesión

- **Dado** movimientos de otro usuario en el mismo periodo
- **Cuando** el usuario consulta su reporte
- **Entonces** los totales no incluyen nada del otro usuario

### CA-RF14-15 — Sin sesión válida

- **Dado** una consulta sin sesión o con una sesión inválida
- **Cuando** se envía
- **Entonces** responde 401

---

## RF-20 — Resumen numérico del periodo

Todos los casos usan `?month=2026-10`.

### CA-RF20-01 — Ingresos, egresos y balance

- **Dado** ingresos ordinarios de $2.500.000 y $300.000, y egresos ordinarios de $45.000, $80.000 y $1.254.700, todos en octubre de 2026
- **Cuando** consulta el reporte
- **Entonces** `income` es 2.800.000, `expenses` es 1.379.700, `balance` es 1.420.300 y `availableMoney` 1.420.300; `cardPayments`, `debtPayments` y `borrowedMoney` son 0

> Modificado por 6.1.2 (D1, 2026-11-27): la respuesta incluye `availableMoney`.

### CA-RF20-02 — Balance negativo

- **Dado** un ingreso ordinario de $100.000 y un egreso ordinario de $350.000
- **Cuando** consulta el reporte
- **Entonces** `balance` es −250.000 (no se trunca a cero)

### CA-RF20-03 — Solo ingresos o solo egresos

- **Dado** un periodo con un único ingreso ordinario de $500.000 (y, en otro caso, con un único egreso de $80.000)
- **Cuando** consulta el reporte
- **Entonces** el total que falta es 0 y el balance es 500.000 (o −80.000)

### CA-RF20-04 — Un pago de tarjeta sale del balance y no es un egreso propio

- **Dado** un ingreso ordinario de $3.000.000 y un `CARD_PAYMENT` de $119.802,13 con fecha en octubre
- **Cuando** consulta el reporte
- **Entonces** `cardPayments` es 119.802,13, `expenses` es 0 (no se cuenta dos veces el gasto de la compra) y `balance` es 2.880.197,87

> Pendiente de decisión: depende de las decisiones (1) y (2) de arriba.

### CA-RF20-05 — Un abono a una deuda sale del balance y no es un egreso propio

- **Dado** un ingreso ordinario de $3.000.000 y un `DEBT_PAYMENT` de $200.000 en octubre
- **Cuando** consulta el reporte
- **Entonces** `debtPayments` es 200.000, `expenses` es 0 y `balance` es 2.800.000

### CA-RF20-06 — El dinero recibido no es ingreso propio

- **Dado** un ingreso ordinario de $3.000.000 y un `BORROWED_MONEY` (préstamo) de $1.000.000 en octubre
- **Cuando** consulta el reporte
- **Entonces** `income` es 3.000.000 (excluye el préstamo), `borrowedMoney` es 1.000.000 y `balance` es 3.000.000

> Pendiente de decisión: depende de la decisión (1) de arriba.

### CA-RF20-07 — El pago de tarjeta cuenta en el mes en que se hace, no en el de la compra

- **Dado** un `CARD_PAYMENT` de $100.000 con fecha el 5 de noviembre de 2026
- **Cuando** consulta `?month=2026-10` y luego `?month=2026-11`
- **Entonces** `cardPayments` es 0 en octubre y 100.000 en noviembre

### CA-RF20-08 — Los totales no dependen de la categoría ni del método de pago

- **Dado** movimientos de distintas categorías y métodos (efectivo, débito, transferencia) y pagos de tarjeta y abonos sin categoría
- **Cuando** consulta el reporte
- **Entonces** todos cuentan en sus totales

### CA-RF20-09 — Precisión completa, sin redondear

- **Dado** egresos ordinarios de $100,10 y $200,20 en octubre
- **Cuando** consulta el reporte
- **Entonces** `expenses` es 300,30 (con la precisión de la suma, sin redondear al peso; RNF-11)

### CA-RF20-10 — Periodo sin movimientos

- **Dado** un usuario sin movimientos en el periodo consultado, aunque los tenga en otros meses o no tenga ninguno
- **Cuando** consulta el reporte
- **Entonces** responde 200 con todos los totales en `0` y no un error (CU-07, flujo 3a)

### CA-RF20-11 — Los cambios se reflejan al consultar

- **Dado** un único egreso de $45.000 en octubre, y el reporte consultado con `expenses` en 45.000
- **Cuando** el usuario, en este orden, crea otro egreso de $5.000, edita el primero a $40.000 y elimina el segundo, y consulta el reporte después de cada paso
- **Entonces** `expenses` vale 50.000, luego 45.000 y al final 40.000, sin datos guardados que se queden viejos

### CA-RF20-12 — Forma estable de la respuesta

- **Dado** cualquier consulta válida
- **Cuando** responde 200
- **Entonces** el cuerpo tiene exactamente las propiedades `from`, `to`, `income`, `expenses`, `cardPayments`, `debtPayments`, `borrowedMoney`, `balance` y `availableMoney`; las fechas son cadenas `YYYY-MM-DD` y los totales son números (el Adapter del frontend depende de esta forma)

> Modificado por 6.1.2 (D1, 2026-11-27): se agrega `availableMoney`.

---

## Paquete 3.1.2 — Agregación por categoría (TDD)

Cubre RF-18 (la mitad "por categoría": distribución de los gastos en una gráfica circular) y reutiliza la selección de periodo de RF-13 y RF-14. Servicio previsto: `ReportsService` (nuevo método de agregación por categoría). Reglas de ADR-014 (CLAUDE.md §5: "Gasto por categoría") y RNF-11 (precisión completa, el redondeo es del frontend).

### Contrato propuesto (a aprobar)

La Especificación y el Documento de Diseño no fijan el endpoint, así que las pruebas se escribirán contra este contrato. Si lo cambias, cambian los criterios.

- `GET /reports/categories`, protegido con la sesión.
- Parámetros de consulta: los mismos que `GET /reports/period` (`month`, o el par `from` + `to`, o ninguno = mes actual), con las mismas validaciones y los mismos mensajes de error.
- Respuesta 200:
  `{ from, to, total, categories: [{ categoryId, name, total, percentage }] }`
  - `from` y `to`: el periodo efectivo, `YYYY-MM-DD`.
  - `total`: el gasto propio del periodo, la suma de las transacciones `EXPENSE` con `flowType` `REGULAR`.
  - `categories`: una entrada por cada categoría con gasto en el periodo (las que suman 0 no aparecen), ordenadas por `total` de mayor a menor y, en empate, por `name` de la A a la Z.
  - Cada entrada: `categoryId` (texto), `name` actual de la categoría, `total` de esa categoría y `percentage` = `total` de la categoría ÷ `total` × 100, con la precisión completa (sin redondear).
  - Sin gastos en el periodo: `total` 0 y `categories` vacío.
- No cuentan: los ingresos de cualquier clase, los `CARD_PAYMENT` ni los `DEBT_PAYMENT` (ADR-014: se excluyen para no contar dos veces lo que ya se gastó).
- Se calcula al consultar, igual que el resumen del periodo.

### Decisiones que necesito de ti antes de escribir las pruebas

> Pendiente de decisión (1): **método de pago.** RF-18 pide la distribución "por categoría y por método de pago", pero la EDT titula este paquete solo "agregación por categoría". Propongo que la distribución por método de pago sea un paquete aparte (y que dependa del módulo de tarjetas, porque las compras con tarjeta son `CREDIT_CARD`). Estos criterios no lo cubren. Si prefieres que vaya en este paquete, lo agrego como un segundo endpoint o como un arreglo más en la misma respuesta.

> Pendiente de decisión (2): **compras con tarjeta.** ADR-014 dice que las compras de `creditpurchases` cuentan por su categoría en el mes de la compra. Esa colección llega con el módulo 5, así que por ahora este endpoint solo suma transacciones, y entonces `total` es igual al `expenses` del resumen del periodo (CA-RF18-08). Cuando exista el módulo de tarjetas se agregan los criterios de esa fuente (y CA-RF18-08 deja de cumplirse tal cual: el `total` incluirá también las compras con tarjeta). Dime si lo prefieres de otra forma.

> Pendiente de decisión (3): **gasto con una categoría que ya no se encuentra.** Eliminar una categoría reasigna sus movimientos a "Otros" (RF-12), así que no debería ocurrir. Si ocurre (dato inconsistente), propongo no perder el gasto: aparece en una entrada con `categoryId` `null` y `name` `Sin categoría`, así la suma de las entradas siempre es el `total`. La alternativa es omitirlo (y el `total` ya no cuadraría).

> Pendiente de decisión (4): **solo gastos.** RF-18 habla de la distribución de los gastos. Los ingresos por categoría no se piden, y no los incluyo (YAGNI).

> Pendiente de decisión (5): la zona horaria del "mes actual" sigue la decisión (4) del paquete 3.1.1 (hoy se toma en UTC).

---

## RF-13 y RF-14 — Periodo del reporte por categoría

### CA-RF13-03 — Sin parámetros se usa el mes actual

- **Dado** que hoy es el 15 de octubre de 2026 y el usuario tiene gastos del 1 al 31 de octubre y del mes anterior
- **Cuando** consulta `GET /reports/categories` sin parámetros
- **Entonces** responde 200 con `from` `2026-10-01` y `to` `2026-10-31`, y solo cuentan los gastos de octubre

### CA-RF14-16 — Un mes concreto, con sus bordes incluidos y los vecinos no

- **Dado** gastos de $1.000 en la misma categoría el 31 de agosto, el 1 de septiembre, el 30 de septiembre y el 1 de octubre de 2026
- **Cuando** consulta `?month=2026-09`
- **Entonces** responde con `from` `2026-09-01` y `to` `2026-09-30`, `total` 2.000, y cuenta solo los del 1 y el 30 de septiembre

### CA-RF14-17 — Un rango con `from` y `to`, ambos incluidos

- **Dado** gastos de $1.000 en la misma categoría el 9, el 10, el 15, el 20 y el 21 de octubre de 2026
- **Cuando** consulta `?from=2026-10-10&to=2026-10-20`
- **Entonces** `total` es 3.000 y cuenta los del 10, 15 y 20; y con `from` igual a `to` (`2026-10-15`) cuenta solo el del 15

### CA-RF14-18 — Las mismas validaciones y los mismos mensajes que el resumen del periodo

- **Dado** una consulta con `from` posterior a `to`, un `month` inválido (`2026-13`), un `from` con un día que no existe (`2026-02-30`), solo `from` o solo `to`, o `month` junto con `from` o `to`
- **Cuando** se envía
- **Entonces** responde 400 con el mismo mensaje que da `GET /reports/period` para ese caso (CA-RF14-09 a CA-RF14-13), y no consulta la base

### CA-RF14-19 — Sin sesión válida

- **Dado** una consulta sin sesión o con una sesión inválida
- **Cuando** se envía
- **Entonces** responde 401

---

## RF-18 — Distribución de los gastos por categoría

Todos los casos usan `?month=2026-10`, salvo que se diga otra cosa.

### CA-RF18-01 — Total y porcentaje por categoría

- **Dado** gastos ordinarios de octubre de 2026 de $600.000 en Alimentación, $300.000 en Transporte y $100.000 en Hogar
- **Cuando** consulta el reporte por categoría
- **Entonces** responde 200 con `total` 1.000.000 y tres entradas: Alimentación con `total` 600.000 y `percentage` 60, Transporte con 300.000 y 30, y Hogar con 100.000 y 10; cada una con su `categoryId` y su `name`

### CA-RF18-02 — Varios gastos de la misma categoría se suman

- **Dado** gastos ordinarios de $45.000, $80.000 y $1.254.700 en Alimentación, y uno de $20.000 en Salud
- **Cuando** consulta el reporte
- **Entonces** hay una sola entrada de Alimentación con `total` 1.379.700 y una de Salud con 20.000

### CA-RF18-03 — Orden: de mayor a menor y, en empate, por nombre

- **Dado** gastos de $100.000 en Salud y en Hogar, $500.000 en Transporte y $50.000 en Alimentación
- **Cuando** consulta el reporte
- **Entonces** las entradas salen en este orden: Transporte, Hogar, Salud, Alimentación

### CA-RF18-04 — Una sola categoría es el 100 %

- **Dado** gastos ordinarios solo en Transporte, por $80.000
- **Cuando** consulta el reporte
- **Entonces** hay una entrada con `total` 80.000 y `percentage` 100

### CA-RF18-05 — Las categorías sin gasto en el periodo no aparecen

- **Dado** un usuario con una categoría personal "Mascotas" y las generales, y gastos en octubre solo en Hogar; y en septiembre un gasto en Mascotas
- **Cuando** consulta `?month=2026-10`
- **Entonces** `categories` tiene únicamente la entrada de Hogar

### CA-RF18-06 — Las categorías personalizadas y las generales cuentan igual

- **Dado** gastos en la categoría general Alimentación y en la categoría personal "Mascotas" del usuario
- **Cuando** consulta el reporte
- **Entonces** ambas aparecen, cada una con su `categoryId` y su `name`

### CA-RF18-07 — Solo cuenta el gasto propio

- **Dado** en octubre: un egreso ordinario de $50.000 en Hogar, un ingreso ordinario de $3.000.000, un `BORROWED_MONEY` (préstamo) de $1.000.000, un `CARD_PAYMENT` de $119.802,13 y un `DEBT_PAYMENT` de $200.000
- **Cuando** consulta el reporte
- **Entonces** `total` es 50.000 y la única entrada es Hogar con 50.000 (los ingresos, el dinero recibido, el pago de tarjeta y el abono no cuentan: ADR-014)

### CA-RF18-08 — El total coincide con los egresos del resumen y con la suma de las entradas

- **Dado** gastos en varias categorías y los demás movimientos del caso anterior
- **Cuando** consulta el reporte por categoría y el resumen `GET /reports/period` del mismo periodo
- **Entonces** `total` es igual a `expenses` del resumen y a la suma de los `total` de las entradas

> Modificado por 3.1.5 (aprobado): con compras con tarjeta en el mes este criterio cambia; vale el texto «CA-RF18-08 (modificado)» de la sección del paquete 3.1.5. Sin compras sigue siendo cierto tal cual.

### CA-RF18-09 — Precisión completa, sin redondear

- **Dado** gastos de $100,10 y $200,20 en Alimentación; y, en otro caso, gastos de $100.000 en cada una de tres categorías
- **Cuando** consulta el reporte
- **Entonces** `total` de Alimentación es 300,30 (con la precisión de la suma); y con las tres categorías iguales, cada `percentage` es 33,333… (sin redondear) y los tres suman 100 (RNF-11)

### CA-RF18-10 — El nombre es el actual de la categoría

- **Dado** un gasto en la categoría personal "Mascotas", y el reporte consultado
- **Cuando** el usuario renombra la categoría a "Animales" y consulta de nuevo
- **Entonces** la entrada se llama "Animales" y conserva el mismo `categoryId`

### CA-RF18-11 — Un gasto cuya categoría no se encuentra no se pierde

- **Dado** un gasto ordinario de $30.000 cuyo `categoryId` no corresponde a ninguna categoría, y otro de $70.000 en Hogar
- **Cuando** consulta el reporte
- **Entonces** `total` es 100.000 y hay una entrada con `categoryId` `null`, `name` `Sin categoría` y `total` 30.000, además de la de Hogar

> Pendiente de decisión: depende de la decisión (3) de arriba.

### CA-RF18-12 — Un periodo sin gastos es un reporte vacío, no un error

- **Dado** un usuario sin gastos en el periodo (con otros movimientos, o con ninguno), aunque tenga gastos en otros meses
- **Cuando** consulta el reporte
- **Entonces** responde 200 con `total` 0 y `categories` `[]` (sin dividir entre cero)

### CA-RF18-13 — Solo cuenta lo del usuario de la sesión

- **Dado** gastos de otro usuario en el mismo periodo y categorías personales de ese otro usuario
- **Cuando** el usuario consulta su reporte
- **Entonces** `total` y las entradas no incluyen nada del otro usuario

### CA-RF18-14 — Los cambios se reflejan al consultar

- **Dado** un único gasto de $45.000 en Hogar en octubre, y el reporte consultado con Hogar en 45.000
- **Cuando** el usuario, en este orden, crea un gasto de $5.000 en Salud, cambia el primero a la categoría Transporte y elimina el de Salud, y consulta después de cada paso
- **Entonces** el reporte muestra: Hogar 45.000 y Salud 5.000; luego Transporte 45.000 y Salud 5.000; y al final solo Transporte 45.000, sin datos guardados que se queden viejos

### CA-RF18-15 — Forma estable de la respuesta

- **Dado** cualquier consulta válida
- **Cuando** responde 200
- **Entonces** el cuerpo tiene exactamente las propiedades `from`, `to`, `total` y `categories`; cada entrada tiene exactamente `categoryId`, `name`, `total` y `percentage`; las fechas son cadenas `YYYY-MM-DD`, `categoryId` es texto (o `null`) y los totales y porcentajes son números (el Adapter del frontend depende de esta forma)

---

## Paquete 3.1.5 — Compras con tarjeta en el gasto por categoría (TDD)

Estado: **Aprobado** por el desarrollador, con las decisiones F1, F2, F3 y F4 en la opción (R) (paquete provisional pedido por el desarrollador; la EDT no lo numera).

Cierra la decisión (2) del paquete 3.1.2 y la decisión E1 de `criterios/04-recommendations.md`: ADR-014 dice que «las compras con tarjeta (`creditpurchases`) cuentan por su categoría en el mes de compra; los `CARD_PAYMENT` y `DEBT_PAYMENT` se excluyen para no contar dos veces». Hoy `GET /reports/categories` y `GET /reports/comparison?type=category` solo suman egresos ordinarios de `transactions`. `GET /savings/recommendations` toma el gasto por categoría de `GET /reports/categories` (E1), así que hereda el cambio (criterios CA-RF46-64 a 75 en `criterios/04-recommendations.md`).

### Qué cambia y qué no

- **Cambia:** el gasto por categoría de un mes = egresos ordinarios de `transactions` **más** las compras `PURCHASE` de `creditpurchases` de ese mes, cada una por su `value` completo, en su `categoryId` y en el mes de su `date`. Aplica a `GET /reports/categories`, a `GET /reports/comparison?type=category` y, por herencia, a `GET /savings/recommendations`.
- **No cambia (regresión, se prueba):** `GET /reports/period` (ingresos, egresos, cardPayments, debtPayments, borrowedMoney, balance, availableMoney), `GET /reports/comparison` con `type=balance` y `type=income-expenses`, `GET /reports/trend` y `GET /savings/progress`. Una compra no es una transacción: no afecta el balance el día de la compra, lo afecta el pago de la tarjeta (ADR-014).
- **No entra:** la distribución por método de pago (sigue siendo un paquete aparte, decisión (1) de 3.1.2), la cuota ni los intereses de la compra como gasto, y ningún campo nuevo en las respuestas (decisión F3).
- **El monto es el valor completo.** Una compra de $1.254.700 a 12 cuotas con E.A. 29,21 % (cuota $119.802,13) suma $1.254.700 en su categoría, en el mes de su `date`: no suma la cuota ni los intereses, y no se reparte por mes de cada cuota ni por `firstPayment`.
- **Los avances (`type` `CASH_ADVANCE`) no cuentan:** son dinero recibido, no gasto (ADR-014). Un avance se guarda con la categoría general de respaldo de egresos (ver `criterios/05-tarjetas.md`), así que debe excluirse por su `type`, no por la categoría.

### Decisiones que necesito de ti antes de escribir las pruebas

> Decisión F1 — **mes que solo tiene compras con tarjeta en la comparación.** Hoy `periods` lista únicamente los meses con al menos una transacción, y CA-RF16-07 dice que los tres tipos devuelven los mismos meses. Con las compras, un mes de solo compras tiene gasto por categoría pero ninguna transacción. **Opciones:** (R) para `type=category`, un mes con al menos una compra `PURCHASE` cuenta como «mes con movimientos» (aparece con su `total` y sus `categories`, y entra en el rango efectivo de `from`/`to` abiertos y en el tope de 120 meses); para `balance` e `income-expenses` la lista no cambia (no hay transacciones, así que ese mes no aparece, y el balance sigue siendo flujo de caja). CA-RF16-07 pasa a decir «los mismos meses, salvo los meses con solo compras en `type=category`». (B) el mes con solo compras cuenta en los tres tipos: aparecería con `balance` 0 o `income` 0 y `expenses` 0; cambia el contrato de `balance` e `income-expenses` y la lista de meses vuelve a ser común a los tres tipos. (C) no cuenta en ninguno: el gasto de ese mes con tarjeta no aparece en la comparación y la comparación contradice a `GET /reports/categories?month=<month>`. Los criterios abajo siguen (R). Afecta a CA-RF15-17 a 19, CA-RF16-10 y 11, y modifica CA-RF16-07.

> Decisión F2 — **`GET /reports/period` y la coincidencia con `expenses`.** CA-RF18-08 dice que el `total` por categoría es igual a `expenses` del resumen; con compras deja de cumplirse. **Opciones:** (R) no se toca el resumen: no se agrega ningún campo (ni `comprasTarjeta` ni nada parecido); el `total` por categoría pasa a ser `expenses` + el valor de las compras `PURCHASE` del mes (que se calcula con las propias compras), y el resumen conserva sus 9 campos y su significado. (B) agregar un campo al resumen (por ejemplo `comprasTarjeta`: suma de las compras del periodo) para que el frontend pueda explicar la diferencia; amplía el contrato de `GET /reports/period`, del que depende el Adapter, y obliga a cambiar CA-RF20-12 (forma estable). Los criterios siguen (R). Afecta a CA-RF18-08 (modificado), CA-RF20-13 (regresión) y CA-RF20-12 (sin cambio).

> Decisión F3 — **contrato de las respuestas.** **Opciones:** (R) ninguna respuesta recibe campos nuevos: `GET /reports/categories`, `GET /reports/comparison` y `GET /savings/recommendations` conservan exactamente las propiedades de CA-RF18-15, CA-RF16-08 y CA-RF46-32; solo cambian las cifras. La entrada de una categoría no distingue qué parte vino de compras con tarjeta. (B) agregar a cada entrada de categoría un desglose (por ejemplo `conTarjeta`); es más informativo, pero amplía el contrato en tres endpoints y en el Adapter del frontend, y hay que decidir qué incluye (compras brutas, sin avances). Los criterios siguen (R). Afecta a CA-RF18-31, CA-RF16-18 y CA-RF46-32 (este último sin cambio).

> Decisión F4 — **meses de la evolución.** Que un mes solo con compras no aparezca en `GET /reports/comparison?type=balance` ni en `GET /reports/trend` (ni extienda su rango por defecto) es consecuencia de F1 (R) y de que el balance es flujo de caja. No es una decisión nueva, pero se anota porque el frontend verá meses con gasto por categoría que no aparecen en la serie de balance. Si prefieres lo contrario, es la opción (B) de F1 y se reabre CA-RF19.

### Criterios nuevos

Todos los casos de compras usan la tarjeta «Visa» del usuario con `appliedEffectiveAnnualRate` 0,2921 y `installments` 12, salvo que digan otra cosa; el monto que cuenta es siempre `value`. «Categorías» son las generales del sistema (Hogar, Alimentación, Transporte, Salud, «Otros egresos» de respaldo) y las personales del usuario. Los casos usan `?month=2026-10`, salvo que se diga otra cosa.

#### RF-18 — `GET /reports/categories` con compras

##### CA-RF18-16 — Una compra suma por su categoría con su valor completo

- **Dado** una compra `PURCHASE` de Hogar de $1.254.700 a 12 cuotas con E.A. 29,21 % (cuota $119.802,13) con `date` el 10 de octubre de 2026 y `firstPayment` `2026-11`, y ningún otro movimiento
- **Cuando** consulta el reporte por categoría
- **Entonces** responde 200 con `total` 1.254.700 y una sola entrada, Hogar, con `total` 1.254.700 y `percentage` 100; no aparece la cuota de 119.802,13 ni los intereses

##### CA-RF18-17 — El gasto directo y las compras de la misma categoría son una sola entrada

- **Dado** egresos ordinarios de Alimentación de $45.000 y $80.000, una compra de Alimentación de $75.000 y un egreso ordinario de Transporte de $50.000, todos en octubre de 2026
- **Cuando** consulta el reporte
- **Entonces** `total` es 250.000 y hay una sola entrada de Alimentación con `total` 200.000 (`percentage` 80) y una de Transporte con 50.000 (20); no hay dos entradas de Alimentación

##### CA-RF18-18 — El orden y los porcentajes consideran las dos fuentes

- **Dado** un egreso ordinario de Hogar de $100.000, una compra de Salud de $300.000 y una compra de Transporte de $100.000
- **Cuando** consulta el reporte
- **Entonces** `total` es 500.000 y las entradas salen en este orden: Salud (300.000, 60), Hogar (100.000, 20) y Transporte (100.000, 20): mayor `total` primero y, en empate, por `name` de la A a la Z, también cuando la categoría solo tiene compras

##### CA-RF18-19 — Varias compras, de varias tarjetas, se suman

- **Dado** tres compras de Alimentación en octubre de 2026: $40.000 y $60.000 con la tarjeta «Visa» y $100.000 con otra tarjeta del usuario
- **Cuando** consulta el reporte
- **Entonces** hay una sola entrada de Alimentación con `total` 200.000

##### CA-RF18-20 — Un mes con solo compras responde con ellas

- **Dado** un usuario sin ninguna transacción, con una compra de Hogar de $300.000 y otra de Salud de $100.000 en octubre de 2026
- **Cuando** consulta el reporte
- **Entonces** responde 200 con `total` 400.000 y las entradas Hogar (300.000, 75) y Salud (100.000, 25); no responde vacío ni da error

##### CA-RF18-21 — Los avances no cuentan

- **Dado** en octubre de 2026 un avance en efectivo de $500.000 (con su transacción `BORROWED_MONEY` y su compra `CASH_ADVANCE` en la categoría de respaldo «Otros egresos») y una compra `PURCHASE` de Hogar de $80.000
- **Cuando** consulta el reporte
- **Entonces** `total` es 80.000 y la única entrada es Hogar (no aparece «Otros egresos» con 500.000: ADR-014, un avance es dinero recibido, no gasto); y con el avance como único movimiento, `total` es 0 y `categories` es `[]`

##### CA-RF18-22 — El pago de la tarjeta y el abono siguen sin contar, sin contar dos veces

- **Dado** una compra de Hogar de $1.254.700 en octubre de 2026 y, en el mismo mes, un `CARD_PAYMENT` de $119.802,13, un `DEBT_PAYMENT` de $200.000, un ingreso ordinario de $3.000.000 y un `BORROWED_MONEY` de $1.000.000
- **Cuando** consulta el reporte de octubre y el de noviembre (con un `CARD_PAYMENT` de $119.802,13 el 5 de noviembre)
- **Entonces** octubre responde `total` 1.254.700 con la entrada Hogar 1.254.700 (el pago, el abono, el ingreso y el préstamo no suman) y noviembre responde `total` 0 y `categories` `[]` (la cuota pagada en noviembre no es gasto por categoría: la compra ya contó entera en octubre)

##### CA-RF18-23 — La compra cuenta en el mes de su `date`, no en el de `firstPayment`

- **Dado** una compra de Hogar de $1.200.000 a 12 cuotas con `date` el 10 de noviembre de 2026 y `firstPayment` `2026-12`
- **Cuando** consulta los meses `2026-10`, `2026-11`, `2026-12` y `2027-01`
- **Entonces** solo `2026-11` trae gasto (Hogar 1.200.000); los otros tres responden `total` 0 y `categories` `[]` (no se reparte por cuota ni por el mes del primer pago)

##### CA-RF18-24 — Una compra cuya categoría no se encuentra no se pierde

- **Dado** una compra de $30.000 cuyo `categoryId` no corresponde a ninguna categoría y un egreso ordinario de $70.000 en Hogar
- **Cuando** consulta el reporte
- **Entonces** `total` es 100.000 y hay una entrada con `categoryId` `null`, `name` `Sin categoría` y `total` 30.000, además de la de Hogar (igual que CA-RF18-11)

##### CA-RF18-25 — El gasto sin categoría de las dos fuentes es una sola entrada

- **Dado** una compra de $20.000 y un egreso ordinario de $10.000, cada uno con una categoría distinta que no se encuentra
- **Cuando** consulta el reporte
- **Entonces** hay una sola entrada `Sin categoría` con `total` 30.000 y `total` general 30.000

##### CA-RF18-26 — Las compras de otro usuario no cuentan

- **Dado** compras de otro usuario en el mismo mes, en categorías generales (Hogar) y en categorías personales de ese otro usuario, y una compra propia de Hogar de $50.000
- **Cuando** el usuario consulta su reporte
- **Entonces** `total` es 50.000 y la única entrada es Hogar con 50.000; nada de la categoría personal del otro usuario

##### CA-RF18-27 — Los bordes del mes con compras

- **Dado** compras de $1.000 en Hogar el 31 de agosto, el 1 de septiembre, el 30 de septiembre y el 1 de octubre de 2026
- **Cuando** consulta `?month=2026-09`
- **Entonces** `from` es `2026-09-01`, `to` es `2026-09-30` y `total` es 2.000 (cuentan solo las del 1 y el 30 de septiembre); y, con compras de $1.000 el 29 de febrero y el 1 de marzo de 2028, `?month=2028-02` tiene `to` `2028-02-29` y `total` 1.000

##### CA-RF18-28 — Un rango `from`/`to` con compras, ambos extremos incluidos

- **Dado** compras de $1.000 en Hogar el 9, el 10, el 15, el 20 y el 21 de octubre de 2026, y un egreso ordinario de $1.000 el 20 de octubre
- **Cuando** consulta `?from=2026-10-10&to=2026-10-20`
- **Entonces** `total` es 4.000 (compras del 10, 15 y 20 más el egreso del 20) y con `from` igual a `to` (`2026-10-15`) cuenta solo la del 15

##### CA-RF13-13 — El mes actual por defecto, con compras, sigue la zona horaria

- **Dado** que en UTC es el 1 de noviembre de 2026, 01:00 (en Bogotá es el 31 de octubre, 8:00 p. m.) y el usuario tiene una compra de Hogar de $10.000 el 20 de octubre y otra de $20.000 el 5 de noviembre
- **Cuando** consulta sin `month` ni rango, con `X-Time-Zone: America/Bogota`, y luego sin el header
- **Entonces** con el header `from` es `2026-10-01` y `total` 10.000; sin él (UTC) `from` es `2026-11-01` y `total` 20.000, como en CA-RF13-04 y CA-RF13-05 con transacciones

##### CA-RF18-29 — Precisión completa con las dos fuentes

- **Dado** un egreso ordinario de Alimentación de $100,10 y una compra de Alimentación de $200,20; y, en otro caso, $100.000 en cada una de tres categorías (una por compra, una por egreso y una con una compra y un egreso de $50.000)
- **Cuando** consulta el reporte
- **Entonces** Alimentación tiene `total` 300,30 (sin redondear) y, en el segundo caso, cada `percentage` es 33,333… y los tres suman 100 (RNF-11)

##### CA-RF18-30 — Los cambios en las compras se reflejan al consultar

- **Dado** una compra de Hogar de $45.000 en octubre y el reporte consultado con Hogar en 45.000
- **Cuando** el usuario, en este orden, registra una compra de Salud de $5.000, cambia la primera a la categoría Transporte, cambia el valor de la segunda a $8.000 y elimina la de Salud (con `POST`, `PATCH` y `DELETE` de `/cards/:cardId/purchases`), y consulta después de cada paso
- **Entonces** el reporte muestra: Hogar 45.000 y Salud 5.000; Transporte 45.000 y Salud 5.000; Transporte 45.000 y Salud 8.000; y al final solo Transporte 45.000, sin datos guardados que se queden viejos

##### CA-RF18-31 — Forma estable de la respuesta

- **Dado** una consulta con compras y transacciones en el mes
- **Cuando** responde 200
- **Entonces** el cuerpo tiene exactamente `from`, `to`, `total` y `categories`, y cada entrada exactamente `categoryId`, `name`, `total` y `percentage`, igual que CA-RF18-15; no aparecen `cardId`, `purchaseId`, `type` ni ningún campo que distinga la fuente (decisión F3)

##### CA-RF18-08 (modificado) — El total es la suma de las entradas y es `expenses` más las compras del mes

> Cambio aprobado de un criterio: reemplaza el texto de CA-RF18-08.

- **Dado** gastos en varias categorías y los demás movimientos del caso CA-RF18-07, con y sin compras `PURCHASE` en el mes (y un avance, que no cuenta)
- **Cuando** consulta el reporte por categoría y el resumen `GET /reports/period` del mismo periodo
- **Entonces** `total` es igual a la suma de los `total` de las entradas y a `expenses` del resumen **más** la suma del `value` de las compras `PURCHASE` del mes; sin compras ese término es 0 y `total` sigue siendo igual a `expenses`; el resumen no incluye las compras (decisión F2)

> Cambia en las pruebas existentes: la prueba de CA-RF18-08 en `src/reports/reports-categories.integration.spec.ts` no tiene compras, así que sigue cumpliéndose sin cambios; hay que **agregar** una prueba nueva con compras (y un avance) que verifique la nueva igualdad. No se reescribe la prueba aprobada.

#### RF-16 y RF-15 — `GET /reports/comparison` con compras

Los casos usan los datos base de `criterios/03-reportes-comparacion-evolucion.md` salvo que se diga otra cosa; las compras que se agregan son de la tarjeta «Visa».

##### CA-RF16-09 — `type=category` incluye las compras de cada mes

- **Dado** los datos base y una compra de Alimentación de $100.000 con `date` el 12 de septiembre de 2026, una de Hogar de $1.254.700 el 20 de octubre de 2026 y un avance de $500.000 el 3 de julio de 2026 (con su transacción `BORROWED_MONEY`)
- **Cuando** consulta `?type=category`
- **Entonces** `2026-07` sigue con `total` 1.000.000 y Hogar 1.000.000 (el avance no cuenta); `2026-09` pasa a `total` 1.000.000 con Alimentación 700.000 (70), Transporte 300.000 (30); y `2026-10` pasa a `total` 2.509.400 con Alimentación 1.254.700 (50) y Hogar 1.254.700 (50), en ese orden (empate: por nombre)

##### CA-RF16-10 — Las cifras de cada mes coinciden con `GET /reports/categories` del mes

- **Dado** los datos del caso anterior
- **Cuando** consulta `?type=category` y luego `GET /reports/categories?month=<month>` de cada mes
- **Entonces** el `total` y las entradas (`categoryId`, `name`, `total`, `percentage`, en el mismo orden) de cada mes son iguales (como CA-RF15-13, ahora con compras)

##### CA-RF15-17 — Un mes que solo tiene compras cuenta como mes con movimientos en `type=category`

> Depende de la decisión F1 (R).

- **Dado** los datos base y, además, una compra de Hogar de $200.000 el 15 de agosto de 2026 (agosto no tiene transacciones)
- **Cuando** consulta `?type=category`
- **Entonces** `periods` trae cuatro elementos, en este orden: `2026-07`, `2026-08` (con `total` 200.000 y Hogar 200.000, `percentage` 100), `2026-09` y `2026-10`; `from` `2026-07` y `to` `2026-10`

##### CA-RF15-18 — Los extremos abiertos incluyen los meses con solo compras

- **Dado** los datos base y una compra de Hogar de $200.000 el 15 de junio de 2026 y otra de $300.000 el 10 de diciembre de 2026 (meses sin transacciones)
- **Cuando** consulta `?type=category`, y por otro lado `?type=category&from=2026-09`
- **Entonces** la primera responde `from` `2026-06` y `to` `2026-12`, con los cinco meses con movimientos (`2026-06`, `2026-07`, `2026-09`, `2026-10`, `2026-12`); la segunda responde `from` `2026-09` y `to` `2026-12` con `2026-09`, `2026-10` y `2026-12`

##### CA-RF15-19 — Un usuario con solo compras: `category` las lista, los otros tipos siguen vacíos

- **Dado** un usuario sin ninguna transacción y con una compra de Hogar de $300.000 el 10 de octubre de 2026
- **Cuando** consulta la comparación sin rango con `type=category`, `type=balance` y `type=income-expenses`
- **Entonces** `category` responde `from` y `to` `2026-10` y `periods` con ese mes (total 300.000, Hogar 100 %); `balance` e `income-expenses` responden `periods` `[]`, `from` `null` y `to` `null` (no hay transacciones: F1)

##### CA-RF16-11 — Un rango explícito con meses de solo compras

- **Dado** una compra de Hogar de $200.000 el 15 de agosto de 2026 (mes sin transacciones) y los datos base
- **Cuando** consulta `?type=category&from=2026-08&to=2026-08`, y luego `?type=category&from=2026-10&to=2026-10`
- **Entonces** la primera responde un solo periodo, `2026-08` (total 200.000); la segunda no incluye agosto (solo `2026-10`)

##### CA-RF15-20 — El tope de 120 meses considera los meses con solo compras

- **Dado** una compra de Hogar de $1.000 el 15 de enero de 2016 (mes sin transacciones) y los datos base (primer mes con transacciones `2026-07`)
- **Cuando** consulta `?type=category` sin rango, y luego `?type=balance` sin rango
- **Entonces** la primera responde 400 con un mensaje que dice que el rango no puede abarcar más de 120 meses (de `2016-01` a `2026-10` hay 130 meses); la segunda responde 200 con `2026-07` a `2026-10` (la compra no cuenta en `balance`)

##### CA-RF16-12 — Un mes cuyo único movimiento es un avance aparece vacío

- **Dado** un mes (`2026-11`) cuyo único movimiento es un avance en efectivo de $500.000 (su transacción `BORROWED_MONEY` y su compra `CASH_ADVANCE`), y otro mes con un ingreso ordinario
- **Cuando** consulta `?type=category`
- **Entonces** `2026-11` aparece (por su transacción) con `total` 0 y `categories` `[]`, sin la categoría de respaldo (como CA-RF16-04)

##### CA-RF16-13 — Las compras de otro usuario no crean meses ni cifras

- **Dado** compras de otro usuario en los mismos meses y en `2026-05` (mes en que el usuario A no tiene nada), en categorías generales y personales de ese otro usuario
- **Cuando** el usuario A consulta `?type=category`
- **Entonces** las cifras no incluyen nada de esas compras y `2026-05` no aparece

##### CA-RF16-14 — Una compra con categoría que no se encuentra va a «Sin categoría» en la comparación

- **Dado** una compra de $30.000 cuyo `categoryId` no corresponde a ninguna categoría y un egreso de $70.000 en Hogar, en el mismo mes
- **Cuando** consulta `?type=category`
- **Entonces** ese mes tiene `total` 100.000 y una entrada `Sin categoría` con 30.000 (como CA-RF16-05)

##### CA-RF16-15 — Los meses se separan por el día calendario también con compras

- **Dado** compras de $1.000 en Hogar el 31 de agosto y el 1 de septiembre de 2026, el 29 de febrero y el 1 de marzo de 2028, y el 31 de diciembre de 2026 y el 1 de enero de 2027 (sin transacciones en esos meses)
- **Cuando** consulta `?type=category`
- **Entonces** cada día cae en su mes (`2026-08`, `2026-09`, `2026-12`, `2027-01`, `2028-02`, `2028-03`), con `total` 1.000 cada uno

##### CA-RF16-16 — Los cambios en las compras se reflejan al consultar

- **Dado** los datos base y la comparación `type=category` consultada
- **Cuando** el usuario registra una compra de Hogar de $200.000 el 15 de noviembre de 2026 (mes sin transacciones), la cambia al 15 de octubre y luego la elimina, y consulta después de cada paso
- **Entonces** `2026-11` aparece (con `to` `2026-11`); luego desaparece y `2026-10` suma 200.000 en Hogar; y al final todo vuelve a los datos base

##### CA-RF16-07 (modificado) — Cambiar el tipo no cambia los meses comparados, salvo los meses con solo compras

> Cambio aprobado de un criterio: agrega la salvedad de la decisión F1 (R). Su prueba aprobada no cambia (los datos base no tienen compras); la verificación con compras es una prueba nueva.

- **Dado** los datos base, con y sin meses que solo tienen compras
- **Cuando** consulta los tres tipos con el mismo rango
- **Entonces** `balance` e `income-expenses` devuelven siempre los mismos `periods`, `from` y `to`; `category` devuelve los mismos y, además, los meses que solo tienen compras

##### CA-RF16-17 — `balance` e `income-expenses` no cambian con compras presentes (regresión)

- **Dado** los datos base más compras de $1.254.700 el 20 de octubre y de $100.000 el 12 de septiembre de 2026, y una de $200.000 el 15 de agosto de 2026
- **Cuando** consulta `?type=balance` y `?type=income-expenses`
- **Entonces** responden exactamente lo de CA-RF16-01 y CA-RF16-02 (balance 2.000.000, 1.780.197,87 y 1.245.300; ingresos 3.000.000, 3.000.000 y 2.500.000; egresos 1.000.000, 900.000 y 1.254.700), sin el mes `2026-08` y con `from` `2026-07` y `to` `2026-10`

##### CA-RF16-18 — Forma estable de la comparación

- **Dado** cualquier consulta válida con compras
- **Cuando** responde 200
- **Entonces** la respuesta tiene exactamente las propiedades de CA-RF16-08, y cada elemento de `category` tiene exactamente `period`, `total` y `categories` (cada entrada con `categoryId`, `name`, `total` y `percentage`); ningún campo nuevo (decisión F3)

#### RF-19 y RF-20 — Regresión: la evolución y el resumen del periodo no cambian

##### CA-RF19-18 — La evolución no cambia con compras presentes

- **Dado** los datos base más compras de $1.254.700 el 20 de octubre, de $200.000 el 15 de agosto y de $300.000 el 10 de diciembre de 2026
- **Cuando** consulta `GET /reports/trend` sin rango y con `from=2026-05&to=2026-11`
- **Entonces** responde lo de CA-RF19-01 (cuatro puntos de `2026-07` a `2026-10`, con `2026-08` en 0, y `to` `2026-10`: la compra de diciembre no extiende la serie) y lo de CA-RF19-05 (siete puntos, con 0 en agosto: la compra de agosto no cambia su balance)

##### CA-RF20-13 — El resumen del periodo no cambia con compras presentes

> Depende de la decisión F2 (R).

- **Dado** un ingreso ordinario de $3.000.000 y un egreso ordinario de $50.000 en octubre de 2026, una compra de Hogar de $1.254.700 el 20 de octubre y, el 5 de noviembre, un `CARD_PAYMENT` de $119.802,13
- **Cuando** consulta `GET /reports/period?month=2026-10` y `?month=2026-11`
- **Entonces** octubre responde `income` 3.000.000, `expenses` 50.000, `cardPayments` 0, `debtPayments` 0, `borrowedMoney` 0, `balance` 2.950.000 y `availableMoney` 2.950.000 (la compra no afecta el balance el día de la compra) y noviembre responde `cardPayments` 119.802,13 y `balance` −119.802,13 (lo afecta el pago de la tarjeta); ambos con exactamente las nueve propiedades de CA-RF20-12

#### Documentación Swagger

La prueba nueva `src/reports/reports-swagger.spec.ts` (modelo: `src/savings/recommendations-swagger.spec.ts`) revisa el documento OpenAPI generado, ignorando mayúsculas y tildes. `src/common/swagger.spec.ts` sigue exigiendo etiqueta, resumen, descripción detallada, respuestas de error y `description` + `example` en cada propiedad de los DTO de esos endpoints.

##### CA-RF18-32 — La descripción de `GET /reports/categories` explica las compras con tarjeta

- **Dado** la documentación OpenAPI generada
- **Cuando** se revisa `GET /reports/categories`
- **Entonces** la descripción dice que el gasto por categoría incluye las compras con tarjeta de crédito por su valor completo (no la cuota) en el mes de su fecha, que los avances no cuentan (son dinero recibido), que los pagos de tarjeta y los abonos no cuentan (ADR-014) y que, por eso, el `total` ya no es igual a `expenses` de `GET /reports/period`; y la `description` de `total` y de `categories` en el DTO de respuesta menciona las compras con tarjeta

##### CA-RF16-19 — La descripción de `GET /reports/comparison` explica el tipo `category` con compras

- **Dado** la documentación OpenAPI generada
- **Cuando** se revisa `GET /reports/comparison`
- **Entonces** la descripción dice que `type=category` incluye las compras con tarjeta (no los avances), que un mes con solo compras aparece únicamente en `type=category` y que `balance` e `income-expenses` no las incluyen (regla de flujo de caja); y la descripción de `categories` y `total` del DTO de comparación lo menciona

##### CA-RF18-33 — La etiqueta `reports` y la descripción general lo recogen

- **Dado** la documentación OpenAPI generada
- **Cuando** se revisa la descripción de la etiqueta `reports` (en `src/common/swagger.ts`) y la descripción general de la API
- **Entonces** la de `reports` dice que la distribución por categoría y la comparación `category` incluyen las compras con tarjeta (no los avances) y deja de decir que solo cuenta egresos ordinarios; y la descripción general (sección de reglas para el cliente) dice que el gasto por categoría suma las compras con tarjeta mientras que el balance no las cuenta hasta el pago de la tarjeta

---

## Resumen de cambios sobre lo ya aprobado (paquete 3.1.5)

- **Criterios modificados (aprobado):** CA-RF18-08 (total = suma de las entradas = `expenses` + compras `PURCHASE` del mes), CA-RF16-07 (salvedad de los meses con solo compras en `type=category`). En `criterios/04-recommendations.md`: CA-RF46-57 deja de valer (la compra con tarjeta ahora cuenta; ver CA-RF46-64), la nota de CA-RF46-47, el texto de la decisión E1 y CA-RF46-61 (la descripción menciona las compras con tarjeta).
- **Criterios sin cambio de texto:** CA-RF18-07 (sigue cierto: solo transacciones), CA-RF20-12 (forma del resumen, decisión F2 (R)), CA-RF15-13, CA-RF15-12 y CA-RF16-04/05 (valen sin compras).
- **Pruebas existentes que cambian:** `src/savings/recommendations-categories.integration.spec.ts`, la prueba de CA-RF46-57 (hoy afirma lo contrario); `src/savings/recommendations-swagger.spec.ts` (nuevo texto exigido en la descripción). Las de `reportes-categories.integration.spec.ts` (CA-RF18-08 incluida) y `reportes-comparacion.integration.spec.ts` (CA-RF16-07 incluida) siguen cumpliéndose sin cambios: sus datos no tienen compras. Cualquier cambio en una prueba aprobada necesita aprobación del desarrollador.
