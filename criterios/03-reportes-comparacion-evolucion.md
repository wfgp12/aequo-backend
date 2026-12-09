# Criterios de aceptación — 3 Reportes: comparación entre periodos y evolución

> Identificadores en inglés desde el 2026-12-08 (ADR-0019, `coordinacion/contratos/glosario-ingles.md`): rutas, campos, enumeraciones, códigos, el header `X-Time-Zone` y los nombres de clases y métodos. Los `message` de validación siguen en español y empiezan por el nombre del campo en inglés (`from no puede ser posterior a to`); los textos de las recomendaciones y los nombres de las categorías del sistema también. Los valores del parámetro `type` de la comparación conservan el estilo en minúsculas (`balance`, `income-expenses`, `category`).

Estado: Aprobado (2026-11-11). La implementación y las pruebas van en dos paquetes: el 3.1.3 (evolución, RF-19) quedó mezclado (PR #40) y este es el 3.1.4 (comparación, RF-15 y RF-16).

Cubre RF-15 (comparar entre todos los periodos con movimientos), RF-16 (elegir el tipo de dato de la comparación) y RF-19 (evolución del balance mes a mes). Servicio previsto: `ReportsService.comparePeriods(type)` y `ReportsService.getTrend(rango)` (CLAUDE.md §4). Reglas de ADR-014 y RNF-11 (precisión completa; el redondeo es del frontend). Lo consumirán 3.2.4 (gráfica de evolución) y 3.3.1 (dashboard con comparaciones).

Se reutiliza lo que ya existe: los totales de cada mes son **los mismos** de `GET /reports/period` y `GET /reports/categories` de ese mes (se exige la coincidencia, para no duplicar ni contradecir reglas). Un «mes» es el mes calendario del día guardado (las fechas se guardan a medianoche UTC del día elegido, así que no hay desfase por zona).

## Contrato propuesto (a aprobar)

Los RF y el Documento de Diseño no fijan los endpoints; las pruebas se escribirán contra este contrato. Ambas rutas requieren sesión (`Authorization: Bearer`) y solo ven los datos del usuario del token. Son solo lectura (sin `@Idempotente()`).

**Parámetros de periodo (en las dos rutas, opcionales e independientes):** `from` y `to` en formato `YYYY-MM` (mes, ambos incluidos). Sin `from` empieza en el primer mes con movimientos del usuario; sin `to` termina en el último mes con movimientos. No se acepta `month` ni ningún otro parámetro desconocido (400). Máximo 120 meses de rango.

**`GET /reports/comparison?type=balance|income-expenses|category[&from=YYYY-MM][&to=YYYY-MM]`** — `type` es obligatorio. Responde `200`:

```json
{
  "type": "income-expenses",
  "from": "2026-07",
  "to": "2026-10",
  "periods": [
    { "period": "2026-07", "income": 3000000, "expenses": 1000000 },
    { "period": "2026-09", "income": 3000000, "expenses": 900000 }
  ]
}
```

- `periods`: **solo los meses con al menos un movimiento** (una transacción de cualquier clase), del más antiguo al más reciente. Los meses sin movimientos no aparecen. La lista de meses es la misma para los tres tipos.
- Por `type`, cada elemento trae `period` y: `balance` (`balance`); `income` y `expenses` (`income-expenses`, con el significado de `income` y `expenses` de `GET /reports/period`); o `total` y `categories` (`category`, con la misma forma y el mismo orden que `GET /reports/categories`: `categoryId`, `name`, `total`, `percentage`).
- `from` y `to`: el rango efectivo (`YYYY-MM`): lo enviado o, si se omitió, el primer/último mes con movimientos; `null` si se omitió y el usuario no tiene movimientos.

**`GET /reports/trend[?from=YYYY-MM][&to=YYYY-MM]`** — la evolución del **balance** mes a mes. Responde `200`:

```json
{
  "from": "2026-07",
  "to": "2026-10",
  "points": [
    { "period": "2026-07", "balance": 2000000 },
    { "period": "2026-08", "balance": 0 }
  ]
}
```

- `points`: **un punto por cada mes del rango**, también los meses sin movimientos (con `balance` 0), del más antiguo al más reciente (para la línea de tiempo del frontend). Si el rango no contiene ningún movimiento, `points` es `[]` (estado vacío).
- `balance` de cada mes = el `balance` de `GET /reports/period` de ese mes.

## Decisiones aprobadas (2026-11-11)

> Decisión aprobada (1): **método de pago (RF-16).** RF-16 lo lista, pero RF-18 (distribución del gasto por método de pago) quedó como paquete aparte, y el dato real depende del módulo de tarjetas (las compras con tarjeta son `CREDIT_CARD` y no son transacciones; además un `CARD_PAYMENT` guarda el método con que se pagó, no el de la compra). Propuesta: `type=metodo-pago` **queda fuera** de este paquete y entra junto con el de RF-18, compartiendo su agregación. Mientras tanto, el endpoint rechaza el valor como cualquier tipo no soportado (CA-RF16-06). Hay que avisarle al frontend que el selector de 3.3.1 muestre por ahora tres tipos.

> Decisión aprobada (2): **balance o ahorro (RF-19).** Propuesta: la evolución es solo del **balance**. La evolución del ahorro ya la da `GET /savings/cumulative` (ahorro real de cada meta mensual, mes a mes, ya implementado en 4.3.1), así que no se duplica ni se agrega un parámetro `medida`. Alternativa: `medida=balance|ahorro` en `/reports/trend`.

> Decisión aprobada (3): **rutas y nombres.** `/reports/comparison` y `/reports/trend`, `type` con valores `balance`, `income-expenses`, `category` (en minúsculas y exactos) y los nombres de campo de arriba. Cambiarlos solo cambia los criterios.

> Decisión aprobada (4): **meses sin movimientos.** Propuesta: la comparación los omite (RF-15: «los periodos en los que tenga movimientos»); la evolución los rellena con 0 (línea de tiempo continua, «un punto por mes del rango»). El rango sin datos en la evolución devuelve `points: []` para el estado vacío.

> Decisión aprobada (5): **extremos abiertos y «mes actual».** Propuesta: `from`/`to` son independientes y, si faltan, se toman del primer/último mes con movimientos; **la serie no se extiende hasta el mes actual**, así que estos endpoints no necesitan `X-Time-Zone` (no se usa ni se valida). Alternativa: que sin `to` la evolución termine en el mes actual según la zona (agregaría ceros finales).

> Decisión aprobada (6): **tope de rango.** Propuesta: 120 meses (10 años) por el relleno de meses en la evolución; aplica también cuando el rango efectivo (con extremos abiertos) lo supera, y el mensaje pide enviar `from`. Alternativa: sin tope en la comparación.

> Decisión aprobada (7): **balance acumulado.** Propuesta: cada punto trae solo el balance **del mes**, sin saldo acumulado. Si el front necesita la línea acumulada se agrega un campo `cumulative` (suma corrida; hay que decidir si cuenta los meses anteriores a `from`).

> Decisión aprobada (8): **mensajes de error.** Se propone `desde debe tener el formato YYYY-MM con un mes del 01 al 12` (ídem `to`), `desde no puede ser posterior a hasta`, `tipo debe ser uno de: balance, income-expenses, categoria` y `el rango no puede abarcar más de 120 meses`. Las pruebas exigen que el mensaje empiece por el nombre del parámetro (`from`, `to`, `type`, `el rango`) y, para el rango invertido, el texto exacto de `GET /reports/period`.

## Datos base de los ejemplos

Salvo que un criterio diga otra cosa, usuario A con estas transacciones (fechas dentro del mes):

| Mes | Movimiento | Clasificación | Monto | Categoría |
|---|---|---|---|---|
| 2026-07 | Ingreso | `REGULAR` | 3.000.000 | — |
| 2026-07 | Egreso | `REGULAR` | 1.000.000 | Hogar |
| 2026-08 | (sin movimientos) | | | |
| 2026-09 | Ingresos | `REGULAR` | 2.800.000 y 200.000 | — |
| 2026-09 | Egresos | `REGULAR` | 600.000 y 300.000 | Alimentación y Transporte |
| 2026-09 | Pago de tarjeta | `CARD_PAYMENT` | 119.802,13 | — |
| 2026-09 | Abono a deuda | `DEBT_PAYMENT` | 200.000 | — |
| 2026-09 | Préstamo recibido | `BORROWED_MONEY` | 500.000 | — |
| 2026-10 | Ingreso | `REGULAR` | 2.500.000 | — |
| 2026-10 | Egreso | `REGULAR` | 1.254.700 | Alimentación |

Balance por mes (ADR-014: `income − expenses − cardPayments − debtPayments`, el préstamo no suma): julio 2.000.000; agosto 0; septiembre 1.780.197,87 (3.000.000 − 900.000 − 119.802,13 − 200.000); octubre 1.245.300.

---

## RF-15 — Comparar entre todos los periodos con movimientos

Los casos usan `type=balance` salvo que se diga otra cosa.

### CA-RF15-01 — Sin parámetros: todos los meses con movimientos, del más antiguo al más reciente

- **Dado** los datos base
- **Cuando** consulta `GET /reports/comparison?type=balance`
- **Entonces** responde 200 con `from` `2026-07`, `to` `2026-10` y `periods` con tres elementos, en este orden: `2026-07` con `balance` 2.000.000, `2026-09` con 1.780.197,87 y `2026-10` con 1.245.300; agosto (sin movimientos) no aparece

### CA-RF15-02 — Usuario sin movimientos

- **Dado** un usuario sin ningún movimiento
- **Cuando** consulta la comparación sin rango
- **Entonces** responde 200 con `periods` `[]`, `from` `null` y `to` `null` (no un error)

### CA-RF15-03 — Un solo mes con movimientos

- **Dado** un usuario con movimientos solo en `2026-10`
- **Cuando** consulta la comparación sin rango
- **Entonces** `periods` tiene un solo elemento, `2026-10`, y `from` y `to` son `2026-10`

### CA-RF15-04 — Un mes con cualquier clase de movimiento cuenta como mes con movimientos

- **Dado** un usuario cuyo único movimiento de `2026-11` es un préstamo `BORROWED_MONEY` de 500.000 (y otro mes con un ingreso ordinario)
- **Cuando** consulta la comparación
- **Entonces** `2026-11` aparece con `balance` 0 (el préstamo no suma al balance); lo mismo con un mes cuyo único movimiento es un `CARD_PAYMENT` de 100.000 (`balance` −100.000)

### CA-RF15-05 — Un rango con ambos extremos incluidos

- **Dado** los datos base
- **Cuando** consulta `?type=balance&from=2026-09&to=2026-10`
- **Entonces** `from` `2026-09`, `to` `2026-10` y `periods` con `2026-09` y `2026-10` (julio no)

### CA-RF15-06 — Un extremo abierto

- **Dado** los datos base
- **Cuando** consulta solo `from=2026-09`, y en otra consulta solo `to=2026-09`
- **Entonces** la primera devuelve septiembre y octubre (`to` efectivo `2026-10`) y la segunda devuelve julio y septiembre (`from` efectivo `2026-07`)

### CA-RF15-07 — Un rango sin movimientos

- **Dado** los datos base
- **Cuando** consulta `?type=balance&from=2026-11&to=2026-12`
- **Entonces** responde 200 con `periods` `[]`, `from` `2026-11` y `to` `2026-12` (lo enviado)

### CA-RF15-08 — Los meses se separan por el día calendario

- **Dado** movimientos de 1.000 el 31 de agosto y el 1 de septiembre de 2026, el 29 de febrero y el 1 de marzo de 2028, y el 31 de diciembre de 2026 y el 1 de enero de 2027 (ingresos ordinarios)
- **Cuando** consulta `?type=balance`
- **Entonces** cada día cae en su mes: `2026-08` y `2026-09`, `2028-02` y `2028-03`, `2026-12` y `2027-01`, cada uno con `balance` 1.000 (febrero bisiesto incluido)

### CA-RF15-09 — Validación del rango

- **Dado** una consulta con `from=2026-10&to=2026-09`, con `from` `2026-13`, `2026-9`, `octubre` o `2026-10-01`, o con `to` con alguno de esos valores inválidos
- **Cuando** se envía
- **Entonces** responde 400: el rango invertido con `desde no puede ser posterior a hasta` y los formatos inválidos con un mensaje que empieza por `from` (o `to`); no consulta la base

### CA-RF15-10 — Un rango demasiado largo

- **Dado** una consulta con `from=2016-12&to=2026-12` (121 meses)
- **Cuando** se envía
- **Entonces** responde 400 con un mensaje que dice que el rango no puede abarcar más de 120 meses; con `from=2017-01&to=2026-12` (120 meses) responde 200

### CA-RF15-11 — Parámetros desconocidos

- **Dado** una consulta con `month=2026-10`, `timeZone=UTC` o `foo=1` además de `type`
- **Cuando** se envía
- **Entonces** responde 400 (no se ignoran en silencio)

### CA-RF15-12 — Solo cuenta lo del usuario de la sesión

- **Dado** movimientos de otro usuario en los mismos meses y en `2026-05` (mes en que el usuario A no tiene nada), con categorías personales de ese otro usuario
- **Cuando** el usuario A consulta la comparación (de cualquier tipo)
- **Entonces** las cifras no incluyen nada del otro usuario y `2026-05` no aparece

### CA-RF15-13 — Las cifras de cada mes coinciden con los reportes del mes

- **Dado** los datos base
- **Cuando** consulta la comparación de `balance`, `income-expenses` y `category`, y luego `GET /reports/period?month=<month>` y `GET /reports/categories?month=<month>` de cada mes
- **Entonces** el `balance`, los `income` y los `expenses`, y el `total` y las entradas de `categories` de cada mes son iguales a los de esos reportes

### CA-RF15-14 — Precisión completa, sin redondear

- **Dado** egresos ordinarios de 100,10 y 200,20 en `2026-10`, y un ingreso de 1.000
- **Cuando** consulta la comparación de `income-expenses`
- **Entonces** `expenses` de `2026-10` es 300,30 y `balance` (en la de balance) 699,70, sin redondear al peso (RNF-11)

### CA-RF15-15 — Los cambios se reflejan al consultar

- **Dado** un único egreso de 45.000 en `2026-10` y la comparación consultada
- **Cuando** el usuario crea un ingreso de 10.000 en `2026-12`, y luego elimina ese ingreso, y consulta después de cada paso
- **Entonces** `2026-12` aparece con `balance` 10.000 tras crearlo y desaparece tras eliminarlo (con `to` de vuelta en `2026-10`), sin datos guardados que se queden viejos

### CA-RF15-16 — Sin sesión válida

- **Dado** una consulta sin sesión, o con una sesión inválida
- **Cuando** se envía
- **Entonces** responde 401

---

## RF-16 — Tipo de dato de la comparación

### CA-RF16-01 — `balance`

- **Dado** los datos base
- **Cuando** consulta `?type=balance`
- **Entonces** `type` es `balance` y cada elemento tiene exactamente `period` y `balance` (2.000.000, 1.780.197,87 y 1.245.300; el pago de tarjeta y el abono restan, el préstamo no suma: ADR-014)

### CA-RF16-02 — `income-expenses`

- **Dado** los datos base
- **Cuando** consulta `?type=income-expenses`
- **Entonces** cada elemento tiene exactamente `period`, `income` y `expenses`: `2026-07` 3.000.000 y 1.000.000; `2026-09` 3.000.000 (el préstamo no es ingreso propio) y 900.000 (el pago de tarjeta y el abono no son egreso propio); `2026-10` 2.500.000 y 1.254.700

### CA-RF16-03 — `category`

- **Dado** los datos base
- **Cuando** consulta `?type=category`
- **Entonces** cada elemento tiene exactamente `period`, `total` y `categories`: `2026-07` con total 1.000.000 y Hogar 1.000.000 (`percentage` 100); `2026-09` con total 900.000, Alimentación 600.000 (`percentage` 66,666…) y Transporte 300.000 (33,333…), en ese orden; `2026-10` con total 1.254.700 y Alimentación 1.254.700 (100). Cada entrada trae `categoryId` y `name` actual (como `GET /reports/categories`); el pago de tarjeta, el abono y el préstamo no cuentan

### CA-RF16-04 — `category` en un mes con movimientos pero sin gastos

- **Dado** un mes (`2026-11`) cuyo único movimiento es un ingreso ordinario de 100.000
- **Cuando** consulta `?type=category`
- **Entonces** `2026-11` aparece con `total` 0 y `categories` `[]` (sin dividir entre cero)

### CA-RF16-05 — `category`: el gasto sin categoría encontrada no se pierde

- **Dado** un egreso ordinario de 30.000 cuyo `categoryId` no corresponde a ninguna categoría y otro de 70.000 en Hogar, en el mismo mes
- **Cuando** consulta `?type=category`
- **Entonces** ese mes tiene `total` 100.000 y una entrada con `categoryId` `null`, `name` `Sin categoría` y `total` 30.000, como en `GET /reports/categories`

### CA-RF16-06 — Tipo faltante o no soportado

- **Dado** una consulta sin `type`, con `type` vacío, o con `gastos`, `BALANCE` o `metodo-pago`
- **Cuando** se envía
- **Entonces** responde 400 con `tipo debe ser uno de: balance, income-expenses, categoria` y no consulta la base

> Nota (decisión 1 aprobada): `metodo-pago` queda fuera por ahora; cuando entre, este criterio deja de incluirlo y se agregan los de ese tipo.

### CA-RF16-07 — Cambiar el tipo no cambia los meses comparados

- **Dado** los datos base
- **Cuando** consulta los tres tipos con el mismo rango
- **Entonces** los tres devuelven los mismos `periods` (`2026-07`, `2026-09`, `2026-10`) en el mismo orden y el mismo `from` y `to`

> Modificado por 3.1.5 (aprobado, F1 (R)): con meses que solo tienen compras con tarjeta, `type=category` los incluye y los otros dos tipos no; ver «CA-RF16-07 (modificado)» en `criterios/03-reportes.md`. Sin compras sigue siendo cierto tal cual.

### CA-RF16-08 — Forma estable de la respuesta

- **Dado** cualquier consulta válida
- **Cuando** responde 200
- **Entonces** el cuerpo tiene exactamente `type`, `from`, `to` y `periods`; `period`, `from` y `to` son cadenas `YYYY-MM` (o `null` los dos últimos sin movimientos) y los montos son números (el Adapter del frontend depende de esta forma)

---

## RF-19 — Evolución del balance en el tiempo

### CA-RF19-01 — Un punto por mes del rango, con los meses vacíos en cero

- **Dado** los datos base
- **Cuando** consulta `GET /reports/trend`
- **Entonces** responde 200 con `from` `2026-07`, `to` `2026-10` y cuatro puntos, del más antiguo al más reciente: `2026-07` 2.000.000, `2026-08` 0 (aparece aunque no tenga movimientos), `2026-09` 1.780.197,87 y `2026-10` 1.245.300

### CA-RF19-02 — Un solo mes

- **Dado** un usuario con movimientos solo en `2026-10`
- **Cuando** consulta la evolución sin rango
- **Entonces** `points` tiene un solo punto, `2026-10`, y `from` y `to` son `2026-10`

### CA-RF19-03 — Un balance negativo no se trunca

- **Dado** un mes con un ingreso ordinario de 100.000 y un egreso ordinario de 350.000
- **Cuando** consulta la evolución
- **Entonces** el `balance` de ese mes es −250.000

### CA-RF19-04 — La serie cruza el cambio de año

- **Dado** movimientos en `2026-11` y `2027-02` y ninguno en diciembre ni enero
- **Cuando** consulta la evolución
- **Entonces** hay cuatro puntos: `2026-11`, `2026-12` (0), `2027-01` (0) y `2027-02`

### CA-RF19-05 — Un rango explícito más amplio que los datos

- **Dado** los datos base
- **Cuando** consulta `?from=2026-05&to=2026-11`
- **Entonces** hay siete puntos de `2026-05` a `2026-11`, con 0 en mayo, junio, agosto y noviembre

### CA-RF19-06 — Extremos abiertos

- **Dado** los datos base
- **Cuando** consulta solo `from=2026-09`, y en otra consulta solo `to=2026-08`
- **Entonces** la primera devuelve `2026-09` y `2026-10` (`to` efectivo `2026-10`) y la segunda devuelve `2026-07` y `2026-08` (`from` efectivo `2026-07`)

### CA-RF19-07 — Un rango sin movimientos es un estado vacío, no un error

- **Dado** los datos base
- **Cuando** consulta `?from=2026-11&to=2026-12`, o `?from=2025-01&to=2025-06`
- **Entonces** responde 200 con `points` `[]` (no seis meses en cero), `from` y `to` los enviados

### CA-RF19-08 — Usuario sin movimientos

- **Dado** un usuario sin ningún movimiento
- **Cuando** consulta la evolución sin rango
- **Entonces** responde 200 con `points` `[]`, `from` `null` y `to` `null`

### CA-RF19-09 — El mes actual no se agrega a la serie

- **Dado** que hoy es el 15 de noviembre de 2026 y el último movimiento del usuario es de octubre
- **Cuando** consulta la evolución sin rango, con `X-Time-Zone: America/Bogota` y sin el header
- **Entonces** en ambos casos la serie termina en `2026-10` (`to` `2026-10`), sin un punto de noviembre

> Nota: depende de la decisión 5 (aprobada).

### CA-RF19-10 — El balance de cada mes coincide con el resumen del mes

- **Dado** los datos base
- **Cuando** consulta la evolución y `GET /reports/period?month=<month>` de cada mes del rango
- **Entonces** el `balance` de cada punto es igual al `balance` de ese reporte (incluido agosto, 0), con las reglas de ADR-014: el pago de tarjeta y el abono restan, el préstamo no suma, y septiembre vale 1.780.197,87

### CA-RF19-11 — Los meses se separan por el día calendario

- **Dado** ingresos de 1.000 el 31 de agosto y el 1 de septiembre de 2026, y el 29 de febrero y el 1 de marzo de 2028
- **Cuando** consulta la evolución de `from=2026-08&to=2026-09` y de `from=2028-02&to=2028-03`
- **Entonces** cada día cuenta en su mes: 1.000 en cada uno de los cuatro meses

### CA-RF19-12 — Precisión completa, sin redondear

- **Dado** un ingreso de 1.000 y egresos ordinarios de 100,10 y 200,20 en el mismo mes
- **Cuando** consulta la evolución
- **Entonces** el `balance` es 699,70, sin redondear al peso (RNF-11)

### CA-RF19-13 — Validación del rango

- **Dado** una consulta con `from` posterior a `to`, con un `from` o `to` con formato inválido (`2026-13`, `2026-9`, `octubre`, `2026-10-01`), con un rango de 121 meses, o con un parámetro desconocido (`month`, `medida`, `foo`)
- **Cuando** se envía
- **Entonces** responde 400 (los mismos mensajes que CA-RF15-09 y CA-RF15-10); `from=2017-01&to=2026-12` (120 meses) responde 200

### CA-RF19-14 — Solo cuenta lo del usuario de la sesión

- **Dado** movimientos de otro usuario en los mismos meses y en meses en que el usuario A no tiene nada
- **Cuando** el usuario A consulta la evolución
- **Entonces** los balances no incluyen nada del otro usuario y el rango por defecto solo abarca los meses del usuario A

### CA-RF19-15 — Los cambios se reflejan al consultar

- **Dado** un único ingreso de 100.000 en `2026-10` y la evolución consultada (un punto)
- **Cuando** el usuario crea un egreso de 30.000 en `2026-10`, lo edita a 40.000 y crea un ingreso de 5.000 en `2026-12`, y consulta después de cada paso
- **Entonces** el balance de octubre es 70.000, luego 60.000, y aparecen `2026-11` (0) y `2026-12` (5.000), sin datos guardados que se queden viejos

### CA-RF19-16 — Sin sesión válida

- **Dado** una consulta sin sesión, o con una sesión inválida
- **Cuando** se envía
- **Entonces** responde 401

### CA-RF19-17 — Forma estable de la respuesta

- **Dado** cualquier consulta válida
- **Cuando** responde 200
- **Entonces** el cuerpo tiene exactamente `from`, `to` y `points`; cada punto tiene exactamente `period` (`YYYY-MM`) y `balance` (número)

---

## Partición en paquetes de implementación (propuesta)

Dos paquetes, en este orden (la EDT no tiene paquete para ellos: el número lo asigna el arquitecto, por ejemplo 3.1.3 y 3.1.4):

1. **Evolución (RF-19, CA-RF19-01..17).** Es el más pequeño y lo necesita primero el frontend (3.2.4). Crea las piezas compartidas: el DTO de rango por meses `from`/`to` `YYYY-MM` (validaciones y tope de 120 meses) y el agrupado mensual del balance.
2. **Comparación (RF-15 y RF-16, CA-RF15-01..16 y CA-RF16-01..08).** Reutiliza lo anterior y suma los tres tipos; lo consume 3.3.1. RF-15 y RF-16 van juntos porque el endpoint no tiene sentido sin `type`.

El tipo `metodo-pago` va con el paquete de RF-18 (decisión 1).
