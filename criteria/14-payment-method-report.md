# Criterios de aceptación — 14. Reporte de gastos por medio de pago (issue #132)

Estado: Aprobado (2027-01-02), con las opciones recomendadas en las decisiones P1 y P3 a P9, la opción (B) en P2 (cambio del mismo día) y el cambio de `TYPE_MESSAGE`.

Fuentes: RF-18 (parte «por método de pago») y RF-16 (comparar por método de pago) de la Especificación de Requisitos, `CLAUDE.md` §5 (ADR-014), `criteria/03-reports.md`, `criteria/03-reports-comparison-trend.md`, `coordination/contracts/deudas.md` y `reportes-comparacion-evolucion.md`, y la propuesta de pantalla del front (aequo-frontend#177).

Salvo que se diga otra cosa, «A» es el usuario con sesión y «B» es otro usuario. Los criterios siguen las decisiones aprobadas de abajo.

## Contrato

**`GET /reports/payment-methods`** (con sesión, solo lectura). Mismos parámetros, reglas, mensajes y header `X-Time-Zone` que `GET /reports/categories`: `month=YYYY-MM`, o `from` + `to` (`YYYY-MM-DD`, ambos incluidos), o nada (mes actual).

```json
{
  "from": "2026-10-01",
  "to": "2026-10-31",
  "total": 2700000,
  "paymentMethods": [
    {
      "paymentMethod": "CREDIT_CARD",
      "total": 1754700,
      "percentage": 64.988888,
      "cards": [
        { "cardId": "665f…", "name": "Visa", "total": 1254700, "percentage": 46.470370 },
        { "cardId": "665f…", "name": "Nu", "total": 500000, "percentage": 18.518518 }
      ]
    },
    { "paymentMethod": "DEBIT", "total": 400000, "percentage": 14.814814 },
    { "paymentMethod": "TRANSFER", "total": 395300, "percentage": 14.640740 },
    { "paymentMethod": "CASH", "total": 150000, "percentage": 5.555555 }
  ]
}
```

**`GET /reports/comparison?type=payment-method[&from=YYYY-MM][&to=YYYY-MM]`**: cada elemento de `periods` es `{ period, total, paymentMethods }`, con `paymentMethods` igual al del reporte de ese mes.

Si hay que partir el trabajo: primero la distribución (CA-RF18, CA-RF13, CA-RF14) y después la comparación (CA-RF16).

## Decisiones aprobadas (2027-01-02)

En todas se tomó la opción (A), salvo P2, que pasó a (B).

> Decisión aprobada (P1): **¿la compra con tarjeta cuenta al hacerla o al pagarla?**
> - (A, **recomendada**, y la que propone el front) Al hacerla: valor completo, en el mes de su `date`; los pagos de tarjeta no cuentan. Es la regla de gasto por categoría de ADR-014 (sin abonos, el `total` coincide con el de `GET /reports/categories`) y se sabe **con qué tarjeta** se gastó. Consecuencia: no es el dinero que salió del bolsillo ese mes.
> - (B) Al pagarla: suman los `CARD_PAYMENT` con el medio con que se pagó. Consecuencia: `CREDIT_CARD` nunca aparecería (un pago es efectivo, débito o transferencia), no se cumple «tarjeta de crédito y cuál» y el total no coincide con el de categorías.
> - (C) Dos vistas (gasto y dinero que salió). Consecuencia: el doble de contrato y de criterios, y dos totales distintos que explicar en la pantalla.

> Decisión aprobada (P2): **préstamos y abonos.** (B), decidida por el desarrollador el 2027-01-02 (reemplaza la (A) aprobada antes ese mismo día).
> - (A, descartada) No cuenta ninguno.
> - (B, **elegida**) Cuentan los abonos (`DEBT_PAYMENT`) con su `paymentMethod` y por su valor completo, intereses incluidos; los préstamos no: son dinero que entra (`BORROWED_MONEY`), no un gasto. Consecuencia: responde «por dónde sale el dinero», pero el `total` no coincide con el de `GET /reports/categories` cuando hay abonos, y el abono cuenta mientras el pago de tarjeta no (la compra ya contó).
> - (C, descartada) Cuentan préstamos y abonos.
>
> Los abonos anteriores al PR #128, y los enviados después sin `paymentMethod`, están guardados como `CASH`: salen como efectivo y no se distinguen de los que la persona sí marcó como efectivo; no hay migración. No existe «sin medio» (`paymentMethod` es obligatorio en la transacción), así que no hay `paymentMethod: null`.

> Decisión aprobada (P3): **cargos fijos de la tarjeta (`recurringcharges`, como la cuota de manejo) e intereses.**
> - (A, **elegida**) No cuentan los cargos fijos ni los intereses de las cuotas de la tarjeta: tampoco cuentan en el gasto por categoría. Consecuencia: lo gastado «con la tarjeta» es menor que lo que se termina pagando.
> - (B, descartada) Los cargos fijos suman a su tarjeta en cada mes que aplican.
>
> Los intereses de **préstamos** sí cuentan: van dentro del abono, que suma por su valor completo (P2 (B)).

> Decisión aprobada (P4): **endpoint.**
> - (A, **recomendada**) Los dos: `GET /reports/payment-methods` (RF-18) y `type=payment-method` en la comparación (RF-16), con una sola agregación.
> - (B) Solo la comparación, pidiendo `from` = `to`. Consecuencia: la distribución no admite un rango por días ni «mes actual», a diferencia de la de categorías.
> - (C) Solo el endpoint nuevo: RF-16 queda sin cumplir.

> Decisión aprobada (P5): **desglose por tarjeta.**
> - (A, **recomendada**) Con desglose: `cards` **solo** en `CREDIT_CARD`, y el `percentage` de cada tarjeta es sobre el total general (las tarjetas suman el porcentaje de `CREDIT_CARD`). Cumple «tarjeta de crédito y cuál».
> - (B) Sin desglose: solo el total de `CREDIT_CARD`. Consecuencia: más simple, pero no se ve con qué tarjeta; desaparecen P8 y CA-RF18-43 a 45, y CA-RF18-34, 36 a 40, 48 y CA-RF16-20 y 28 pierden lo que afirman de `cards`.
> - (C) Lista plana, una entrada por medio y tarjeta. Consecuencia: el front agrupa para pintar la gráfica.

> Decisión aprobada (P6): **nombres de los campos.**
> - (A, **recomendada**) `paymentMethods[].paymentMethod`, como el glosario y el resto de la API. El valor es el código; el front traduce el nombre. El front ajusta su propuesta.
> - (B) `methods[].method`, como propuso el front. Consecuencia: más corto, pero es el mismo dato con otro nombre que en transacciones, préstamos y pagos.

> Decisión aprobada (P7): **orden y medios sin gasto.** El RF no lo fija.
> - (A, **recomendada**) Solo los medios y tarjetas con gasto, de mayor a menor `total`; en empate, `CASH`, `DEBIT`, `TRANSFER`, `CREDIT_CARD`, y las tarjetas por nombre de la A a la Z. Igual que en categorías.
> - (B) Siempre los cuatro medios, en orden fijo, con 0. Consecuencia: colores y posiciones estables en el front, pero entradas vacías que filtrar en la gráfica.

> Decisión aprobada (P8): **compra cuya tarjeta no se encuentra** (dato inconsistente: la API no deja borrar una tarjeta con compras o pagos).
> - (A, **recomendada**) No se pierde: va en `cards` con `cardId` `null` y `name` `Sin tarjeta`, como `Sin categoría`.
> - (B) Suma a `CREDIT_CARD` pero sin entrada en `cards`. Consecuencia: las tarjetas no suman el total del medio.

> Decisión aprobada (P9): **meses de la comparación.**
> - (A, **recomendada**) Los mismos que `type=category`: los meses con movimientos **o** con compras con tarjeta (F1 del paquete 3.1.5).
> - (B) Solo los meses con transacciones, como `balance`. Consecuencia: se pierde el gasto de un mes con solo compras y la comparación contradice la distribución de ese mes.

## Cambios sobre criterios y pruebas ya aprobados (aprobados el 2027-01-02)

- **CA-RF16-06:** `payment-method` pasa a ser válido y el mensaje queda `type debe ser uno de: balance, income-expenses, category, payment-method`. La prueba aprobada `src/reports/reports-comparison.integration.spec.ts` compara el mensaje exacto (constante `TYPE_MESSAGE`, línea 17), así que hay que cambiar esa constante. `metodo-pago` sigue respondiendo 400.
- **CA-RF16-07:** `type=payment-method` devuelve los mismos meses que `type=category`.

## Datos base

Tarjetas de A: «Visa» (29,21 % E.A.) y «Nu». Octubre de 2026:

| Día | Registro | Medio | Valor |
|---|---|---|---|
| 02 | Egreso `REGULAR` | `CASH` | 100.000 |
| 03 | Egreso `REGULAR` | `CASH` | 50.000 |
| 05 | Egreso `REGULAR` | `DEBIT` | 200.000 |
| 08 | Egreso `REGULAR` | `TRANSFER` | 395.300 |
| 10 | Compra con Visa, 12 cuotas, `firstPayment` 2026-11 | `CREDIT_CARD` | 1.254.700 |
| 12 | Compra con Nu, 1 cuota | `CREDIT_CARD` | 500.000 |
| 15 | Ingreso `REGULAR` | `TRANSFER` | 3.000.000 |
| 16 | Préstamo (`BORROWED_MONEY`) | `CASH` | 1.000.000 |
| 17 | Avance en efectivo con Visa (transacción y compra `CASH_ADVANCE`) | `CASH` | 500.000 |
| 20 | Pago de la Visa (`CARD_PAYMENT`) | `TRANSFER` | 119.802,13 |
| 22 | Abono a deuda (`DEBT_PAYMENT`) | `DEBIT` | 200.000 |

Gasto de octubre: egresos 745.300 (150.000 + 200.000 + 395.300), abono 200.000 y compras 1.754.700 (1.254.700 + 500.000) = **2.700.000**.

---

## RF-18 — Distribución del gasto por medio de pago

Salvo que se diga otra cosa, los casos usan `?month=2026-10`.

### CA-RF18-34 — Total y porcentaje por medio y por tarjeta

- **Given** los datos base
- **When** A consulta `GET /reports/payment-methods?month=2026-10`
- **Then** responde 200 con `from` `2026-10-01`, `to` `2026-10-31`, `total` 2.700.000 y `paymentMethods` en este orden: `CREDIT_CARD` 1.754.700 (64,9888… %), con `cards` Visa 1.254.700 (46,4703… %) y Nu 500.000 (18,5185… %); `DEBIT` 400.000 (14,8148… %, egreso de 200.000 más abono de 200.000); `TRANSFER` 395.300 (14,6407… %); `CASH` 150.000 (5,5555… %). Cada tarjeta trae su `cardId` y su `name`

### CA-RF18-35 — Cuentan los egresos y los abonos; no los ingresos, préstamos, avances ni pagos de tarjeta

> Depende de P2 (B).

- **Given** un mes con un ingreso, un préstamo, un avance en efectivo, un pago de tarjeta y un abono a deuda (las filas 15 a 22 de los datos base), y un egreso `REGULAR` en efectivo de $80.000
- **When** A consulta el reporte
- **Then** responde 200 con `total` 280.000: `DEBIT` 200.000 (el abono, 71,4285… %) y `CASH` 80.000 (28,5714… %). Lo demás no suma, ni como su medio ni como `CREDIT_CARD` (el avance es dinero recibido)

### CA-RF18-36 — La compra cuenta por su valor completo en el mes de su fecha

> Depende de P1 (A).

- **Given** solo una compra con Visa de $1.254.700 en 12 cuotas a 29,21 % E.A. (cuota $119.802,13) con `date` 2026-10-10 y `firstPayment` 2026-11, y un pago de tarjeta de $119.802,13 el 2026-11-05
- **When** A consulta `2026-10` y `2026-11`
- **Then** octubre trae `total` 1.254.700 en `CREDIT_CARD` (100 %), Visa (100 %), y no la cuota ni los intereses; noviembre trae `total` 0 y `paymentMethods` `[]`

### CA-RF18-37 — El total es `expenses` más `debtPayments` más las compras del mes

> Depende de P1 (A) y P2 (B).

- **Given** los datos base
- **When** A consulta `GET /reports/payment-methods`, `GET /reports/period` y `GET /reports/categories` del mismo mes
- **Then** `total` es 2.700.000 = `expenses` (745.300) + `debtPayments` (200.000) del resumen + compras `PURCHASE` del mes (1.754.700); no coincide con el `total` por categoría (2.500.000), sino con ese `total` más los abonos del mes; los `total` de `paymentMethods` suman `total`; y los `total` de `cards` suman el de `CREDIT_CARD`

### CA-RF18-38 — Varias compras de una tarjeta son una sola entrada, y los cargos fijos no cuentan

> Depende de P3 (A).

- **Given** solo dos compras con Visa en octubre ($40.000 y $60.000) y un cargo fijo de la Visa de $15.000 al mes
- **When** A consulta el reporte
- **Then** `total` es 100.000, hay un único medio `CREDIT_CARD` (100 %) y una única tarjeta, Visa, con 100.000 (100 %)

### CA-RF18-39 — Solo aparecen los medios con gasto y `cards` solo va en la tarjeta

> Depende de P5 (A) y P7 (A).

- **Given** solo un egreso en efectivo de $80.000
- **When** A consulta el reporte
- **Then** `paymentMethods` es `[{ paymentMethod: "CASH", total: 80000, percentage: 100 }]`, sin `cards` y sin los otros medios

### CA-RF18-40 — En empate el orden es fijo

> Depende de P7 (A).

- **Given** $100.000 en cada uno: egreso `TRANSFER`, egreso `CASH`, egreso `DEBIT`, y dos compras de $50.000, una con «Visa» y otra con «Nu»
- **When** A consulta el reporte
- **Then** `paymentMethods` sale en el orden `CASH`, `DEBIT`, `TRANSFER`, `CREDIT_CARD` (25 % cada uno) y `cards` en el orden Nu, Visa (12,5 % cada una)

### CA-RF18-41 — Periodo sin gasto

- **Given** un usuario sin egresos, abonos ni compras en octubre (los tiene en otros meses, o en ninguno)
- **When** consulta el reporte
- **Then** responde 200 con `total` 0 y `paymentMethods` `[]`, sin dividir por cero

### CA-RF18-42 — Precisión completa

- **Given** egresos en efectivo de $100,10 y $200,20; y, en otro caso, $100.000 en cada uno de `CASH`, `DEBIT` y `TRANSFER`
- **When** consulta el reporte
- **Then** `CASH` es 300,30; y en el segundo caso cada `percentage` es 33,333… sin redondear y suman 100 (RNF-11)

### CA-RF18-43 — El nombre de la tarjeta es el actual

> CA-RF18-43 a 45 dependen de P5 (A).

- **Given** compras con la Visa en octubre
- **When** A renombra la tarjeta a «Visa Oro» y consulta
- **Then** la entrada se llama «Visa Oro» con el mismo `cardId`

### CA-RF18-44 — Una tarjeta con compras no se puede borrar, así que conserva su nombre

- **Given** compras con la Visa en octubre
- **When** A intenta `DELETE /cards/:cardId` y consulta el reporte
- **Then** el borrado responde 409 (`CARD_HAS_PURCHASES`, ya existente) y el reporte sigue mostrando «Visa» con su total

### CA-RF18-45 — Una compra cuya tarjeta no se encuentra no se pierde ni muestra datos ajenos

> Depende de P8 (A).

- **Given** en octubre, una compra de A de $30.000 cuyo `cardId` no existe, otra de $20.000 cuyo `cardId` es una tarjeta de B llamada «Secreta», y un egreso en efectivo de $50.000
- **When** A consulta el reporte
- **Then** `total` es 100.000; `CREDIT_CARD` es 50.000 con una sola tarjeta `{ cardId: null, name: "Sin tarjeta", total: 50000, percentage: 50 }`; no aparecen «Secreta» ni el id de la tarjeta de B

### CA-RF18-46 — Solo cuenta lo del usuario de la sesión

- **Given** egresos, abonos y compras de B en el mismo mes, y un egreso en efectivo de A de $50.000
- **When** A consulta el reporte
- **Then** `total` es 50.000 y no aparece ningún medio ni tarjeta de B

### CA-RF18-47 — Los cambios se reflejan al consultar

- **Given** un egreso en efectivo de $45.000 y una compra con Visa de $5.000
- **When** A cambia el egreso a `DEBIT`, y después elimina la compra, consultando tras cada paso
- **Then** primero aparecen `DEBIT` 45.000 y `CREDIT_CARD` 5.000 (sin `CASH`); y luego solo `DEBIT` 45.000 (100 %)

### CA-RF18-48 — Forma estable de la respuesta

- **Given** cualquier consulta válida
- **When** responde 200
- **Then** el cuerpo tiene exactamente `from`, `to`, `total` y `paymentMethods`; cada medio exactamente `paymentMethod`, `total` y `percentage`, más `cards` solo en `CREDIT_CARD`; cada tarjeta exactamente `cardId`, `name`, `total` y `percentage`; `paymentMethod` es `CASH`, `DEBIT`, `TRANSFER` o `CREDIT_CARD`; importes y porcentajes son números

---

## RF-13 y RF-14 — Periodo del reporte por medio de pago

### CA-RF13-14 — Sin parámetros, el mes actual del usuario

- **Given** que en UTC son las 01:00 del 1 de noviembre de 2026 (en Bogotá, 31 de octubre), con un egreso de $10.000 el 20 de octubre y una compra de $20.000 el 5 de noviembre
- **When** consulta sin `month` ni rango, con `X-Time-Zone: America/Bogota` y sin el header
- **Then** con el header responde el periodo de octubre con `total` 10.000; sin él, el de noviembre con `total` 20.000

### CA-RF14-20 — Mes y rango con los extremos incluidos

- **Given** egresos, abonos y compras de $1.000 (uno de cada uno) el 31 de agosto, 1 y 30 de septiembre y 1 de octubre de 2026
- **When** consulta `?month=2026-09`, `?from=2026-08-31&to=2026-09-01` y `?from=2026-09-01&to=2026-09-01`
- **Then** los `total` son 6.000, 6.000 y 3.000, y `from`/`to` son los del periodo pedido

### CA-RF14-21 — Las mismas validaciones que el reporte por categoría

- **Given** `from` posterior a `to`, `month=2026-13`, `from=2026-02-30`, solo `from` o solo `to`, `month` junto con `from`, un parámetro desconocido (`cardId=…`, `paymentMethod=CASH`) o `X-Time-Zone: Marte/Olympus`
- **When** se envía
- **Then** responde 400 con el mismo `message` que `GET /reports/categories` en ese caso y no consulta la base

### CA-RF14-22 — Sin sesión válida

- **Given** una consulta sin sesión o con una sesión inválida
- **When** se envía
- **Then** responde 401

---

## RF-16 — Comparación entre meses por medio de pago

Datos de la comparación: los datos base de octubre, más julio de 2026 con un egreso en efectivo de $100.000, y septiembre con un egreso `DEBIT` de $300.000 y una compra con Visa de $100.000. Agosto no tiene nada.

### CA-RF16-20 — Cada mes con su total y sus medios

> Depende de P4 (A).

- **Given** los datos de la comparación
- **When** A consulta `GET /reports/comparison?type=payment-method`
- **Then** responde 200 con `type` `payment-method`, `from` `2026-07`, `to` `2026-10` y tres periodos: `2026-07` `total` 100.000 (`CASH` 100 %); `2026-09` `total` 400.000 (`DEBIT` 300.000, 75 %; `CREDIT_CARD` 100.000, 25 %, Visa 25 %); `2026-10` `total` 2.700.000 como en CA-RF18-34. Agosto no aparece

### CA-RF16-21 — Cada mes coincide con la distribución de ese mes

- **Given** los datos de la comparación
- **When** consulta `type=payment-method`, `type=category` y `GET /reports/payment-methods?month=<mes>` de cada periodo
- **Then** `total` y `paymentMethods` (valores, porcentajes, orden y tarjetas) son iguales a los de la distribución del mes; el `total` de `type=payment-method` (100.000, 400.000 y 2.700.000) solo difiere del de `type=category` (100.000, 400.000 y 2.500.000) en el mes con abonos, octubre

### CA-RF16-22 — Qué meses aparecen

> Depende de P9 (A).

- **Given** los datos de la comparación, más agosto con solo una compra de $200.000 y noviembre con solo un ingreso
- **When** consulta `type=payment-method` y `type=category`
- **Then** los dos devuelven los mismos `from`, `to` y meses (`2026-07` a `2026-11`, agosto incluido) con `total` 100.000, 200.000, 400.000, 2.700.000 y 0 en `payment-method` y 100.000, 200.000, 400.000, 2.500.000 y 0 en `category`; noviembre trae `paymentMethods` `[]`

### CA-RF16-23 — Rango y usuario sin datos

- **Given** los datos de la comparación; y, en otro caso, un usuario sin nada
- **When** consulta `from=2026-09&to=2026-10`; `from=2026-11&to=2026-12`; `from=2016-12&to=2026-12`; y el usuario sin datos, sin rango
- **Then** el primero trae septiembre y octubre; el segundo, `periods` `[]` con el `from` y `to` enviados; el tercero responde 400 (más de 120 meses, el mensaje de siempre); el cuarto, `periods` `[]`, `from` `null` y `to` `null`

### CA-RF16-24 — `payment-method` es un tipo válido (modifica CA-RF16-06)

- **Given** una consulta sin `type`, o con `type=metodo-pago` o `type=PAYMENT-METHOD`
- **When** se envía
- **Then** responde 400 con `type debe ser uno de: balance, income-expenses, category, payment-method` y no consulta la base

### CA-RF16-25 — Los datos de B no crean meses ni cifras

- **Given** egresos, abonos y compras de B en los meses de A y en `2026-05`
- **When** A consulta `type=payment-method`
- **Then** las cifras no cambian y `2026-05` no aparece. Y una compra de A cuya tarjeta es de B o no existe suma en `CREDIT_CARD` como «Sin tarjeta» (P8), sin mostrar el nombre ni el id de la tarjeta ajena

### CA-RF16-26 — Forma estable y sin cambios en los otros tipos

- **Given** los datos de la comparación
- **When** consulta los cuatro tipos
- **Then** todos responden los periodos `2026-07`, `2026-09` y `2026-10`; cada uno de `payment-method` tiene exactamente `period`, `total` y `paymentMethods` (como en CA-RF18-48); `balance` trae −100.000, −300.000 y 1.934.897,87; `income-expenses` trae `income` 0, 0 y 3.000.000 y `expenses` 100.000, 300.000 y 745.300; y `category` trae `total` 100.000, 400.000 y 2.500.000, mientras `payment-method` trae 100.000, 400.000 y 2.700.000

### CA-RF16-28 — Un usuario solo con compras ve su mes

> Depende de P9 (A).

- **Given** un usuario sin ninguna transacción, con una sola compra con Visa de $300.000 el 2026-10-10
- **When** consulta `type=payment-method` sin rango
- **Then** responde 200 con `from` y `to` `2026-10` y un periodo, `2026-10`, con `total` 300.000 y `CREDIT_CARD` 300.000 (100 %), Visa 300.000 (100 %)

### CA-RF16-29 — Un mes con solo un abono

> Depende de P2 (B).

- **Given** un usuario cuyo único movimiento es un abono de $150.000 en débito el 2026-11-10
- **When** consulta `type=payment-method` y `type=category`
- **Then** los dos traen el periodo `2026-11`: `payment-method` con `total` 150.000 y `DEBIT` 150.000 (100 %); `category` con `total` 0 y `categories` `[]`

---

## Documentación Swagger

### CA-RF18-49 — `GET /reports/payment-methods` explica las reglas

- **Given** el documento OpenAPI generado
- **When** se revisa la ruta
- **Then** exige sesión, documenta `month`, `from`, `to` y `X-Time-Zone`, las respuestas 200, 400, 401 y 500, y dice que las compras con tarjeta cuentan por su valor completo en el mes de la compra; que los abonos a deudas cuentan por su valor completo, intereses incluidos; que no cuentan los ingresos, préstamos, avances, pagos de tarjeta, cargos fijos de la tarjeta ni intereses de las cuotas; y que `total` es `expenses` más `debtPayments` de `GET /reports/period` más las compras del mes (no coincide con el del reporte por categoría cuando hay abonos)

### CA-RF18-50 — El tag `reports` y la descripción general lo reflejan

- **Given** el documento OpenAPI generado
- **When** se revisan la descripción del tag `reports` (`src/common/swagger.ts`) y la descripción general de la API
- **Then** la de `reports` menciona la distribución del gasto por medio de pago y la comparación por medio de pago, con las compras con tarjeta incluidas; y la general (reglas para el cliente) dice que el gasto por medio de pago cuenta las compras con tarjeta en el mes de la compra, mientras que el balance no las cuenta hasta el pago de la tarjeta; además, dice que el gasto por medio de pago incluye los abonos a deudas (a diferencia del gasto por categoría), y la lista de `type` de la comparación en la descripción general incluye `payment-method`

### CA-RF16-27 — La comparación documenta el cuarto tipo

- **Given** el documento OpenAPI generado
- **When** se revisa `GET /reports/comparison`
- **Then** `type` admite `payment-method`, la descripción explica qué trae cada periodo y los meses que aparecen, y ya no lo presenta como un valor que responde 400
