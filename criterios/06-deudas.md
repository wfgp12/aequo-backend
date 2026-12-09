# Criterios de aceptación — 6. Deudas

Estado: 6.1.1 Aprobado (2026-11-26) · 6.1.2 Aprobado (2026-11-27) · 6.1.3 Aprobado (2026-11-28) · 6.2.1 Aprobado (2026-12-04)

## Paquete 6.1.1 — Modelar entidad Deuda (RF-34, RF-36)

Aprobado por el desarrollador el 2026-11-26.

### Alcance

Entra **solo la entidad** (esquema Mongoose) `Deuda`, colección `deudas`, y su registro en un `DeudasModule` importado por la aplicación. Criterio del tablero: «El monto prestado y lo abonado se obtienen de las transacciones asociadas, no de campos duplicados (ADR-014)».

**No** entran: los endpoints de deudas y el registro de préstamos (6.1.2, incluido sumar montos, RF-35), el cálculo de intereses y saldo (6.1.3) ni los abonos y la consulta del estado (6.2.x, RF-37 y RF-38). Como no hay endpoints, los casos 400, 404 (datos de otro usuario) y 409 son de 6.1.2. Los criterios se prueban sin base de datos (`validateSync()` o `validate()` sobre un modelo creado con el esquema y lectura de `schema.indexes()`, como en 5.1.1 y 5.2.1).

### Fuentes

- RF-34: «registrar un préstamo recibido indicando a quién se le debe, el monto y la fecha, reflejándolo como dinero disponible sin contarlo como ingreso propio». El monto y la fecha son de la transacción, no de la deuda.
- RF-36: «indicar si un préstamo es sin intereses o si genera intereses, ya sea mediante una tasa o un monto fijo».
- RF-35 y CU-19 (paso 2 y alternativo 2a: «Ya existe una deuda con esa persona: el monto se suma a la deuda existente»). CU-20 alternativo 3a: «El abono deja el saldo en cero: el sistema marca la deuda como saldada».
- Modelo lógico y diagrama de clases (Documento de Diseño Técnico): `deudas` = `usuarioId` (FK, index), `acreedor: String`, `tipoInteres: TipoInteres`, `valorInteres: Number`, `saldada: Boolean`. `TipoInteres` = `SIN_INTERES`, `TASA`, `MONTO_FIJO`. `transacciones.deudaId` (FK opcional).
- ADR-014: «acreedor (texto libre), tipo de interés (sin interés, tasa o monto fijo), su valor y estado. El monto prestado y lo abonado no se guardan: se calculan a partir de las transacciones asociadas». Montos en pesos colombianos, precisión completa (RNF-11).
- ADR-001 (referencias por `ObjectId`), `CLAUDE.md` (campo `usuarioId`, entidades anémicas, enumeraciones cerradas en el esquema).

### Contrato de nombres (aprobado, D1)

- Entidad `Deuda` y esquema `DeudaSchema` en `src/deudas/deuda.schema.ts`; colección `deudas`; `timestamps: true`.
- Enumeración `TipoInteres` en `src/deudas/deuda.enums.ts`. Las pruebas usan los textos, no importan la enumeración.
- `DeudasModule` en `src/deudas/deudas.module.ts`, que registra el modelo con el nombre `Deuda` (el mismo `ref` que ya declara `transacciones.deudaId`); `AppModule` lo importa.

| Campo | Tipo | Obligatorio | Por defecto | Reglas |
|---|---|---|---|---|
| `usuarioId` | ObjectId, ref `Usuario` | sí | — | |
| `acreedor` | String | sí | — | recorta espacios, de 1 a 50 (D3) |
| `tipoInteres` | `TipoInteres` | sí | `SIN_INTERES` (D5) | enumeración cerrada |
| `valorInteres` | Number | sí | `0` | depende de `tipoInteres` (D6 a D8) |
| `saldada` | Boolean | sí | `false` (D10) | |

### Decisiones aprobadas por el desarrollador (2026-11-26)

El desarrollador aprobó la opción recomendada en D1 a D11; los criterios de abajo ya la reflejan. Ninguna está definida del todo en un RF ni en un ADR.

> **D7 queda por confirmar con la hoja de cálculo antes del paquete 6.1.3.** No afecta este esquema.

- **D1 — Nombres, archivos y módulo.** (a) **Recomendada:** los del contrato de arriba, un módulo propio `deudas`, como `tarjetas`. (b) Registrar el modelo en `TarjetasModule` o `TransaccionesModule` (mezcla responsabilidades).
- **D2 — Campos.** (a) **Recomendada:** exactamente los cinco del modelo lógico; sin fecha, monto, descripción, saldo ni intereses (la fecha y la descripción están en cada transacción). (b) Agregar `descripcion` o una fecha de la deuda: ningún RF los pide.
- **D3 — `acreedor`.** (a) **Recomendada:** obligatorio, con recorte, máximo 50 (el tope del nombre de la tarjeta). (b) Máximo 100. (c) Sin tope. No hay fuente para el tope.
- **D4 — Deudas repetidas con la misma persona.** (a) **Recomendada:** como máximo **una deuda activa** (`saldada: false`) por usuario y acreedor, sin distinguir mayúsculas, con un índice único parcial; las saldadas no estorban. Cumple CU-19 2a sin ambigüedad. Costo: no permite a la vez dos préstamos de la misma persona con condiciones de interés distintas, y reabrir una saldada cuando ya hay otra activa chocaría con el índice (lo debe resolver 6.1.2 o 6.2.1). (b) Única siempre por usuario y acreedor: un préstamo nuevo reabre la deuda vieja y hereda su interés. (c) Sin unicidad: el usuario elige a qué deuda sumar (CU-19 paso 2) y se permiten condiciones distintas; 2a quedaría como sugerencia de la pantalla. En (a) y (b), «José» y «Jose» siguen siendo distintos (se distinguen tildes, como en las tarjetas).
- **D5 — `tipoInteres` sin indicar.** (a) **Recomendada:** `SIN_INTERES` por defecto; `null` se rechaza. Olvidar copiarlo cuando sí hay interés no pasa en silencio, porque un valor distinto de 0 se rechaza (D8). (b) Obligatorio sin valor por defecto.
- **D6 — Cómo se guarda el valor de una tasa.** (a) **Recomendada:** fracción (2 % = `0,02`), mayor que 0 y hasta 1 inclusive, igual que `tasaEA` de la tarjeta; el tope atrapa el error de enviar `2` por 2 %. La tasa 0 se rechaza: «sin interés» ya tiene su tipo (la tarjeta sí admite 0). (b) Porcentaje de 0 a 100. (c) Igual que (a) pero admitiendo 0.
- **D7 — Qué significa la tasa (periodo y fórmula).** No cambia el esquema con ninguna opción de fracción, pero fija lo que se pide al usuario y bloquea 6.1.3. (a) **Recomendada:** tasa **mensual** simple sobre el saldo de capital, como se suele pactar un préstamo entre personas. (b) Efectiva anual, como las tarjetas (reutiliza `i = (1 + EA)^(1/12) − 1`). (c) Porcentaje único sobre lo prestado, sin tiempo. **El desarrollador debe confirmarlo contra su hoja de cálculo** (no está en `../docs`). Tampoco está definido desde qué fecha corre el interés, si es simple o compuesto, ni si el monto fijo es total o por mes.
- **D8 — `valorInteres` según el tipo.** (a) **Recomendada:** `SIN_INTERES` exige exactamente `0`; `MONTO_FIJO` exige un número finito mayor que 0, en pesos, sin tope y con decimales; `TASA` según D6. Por defecto `0`, `null` se rechaza. (b) `null` cuando no hay interés. (c) Ignorar el valor cuando no hay interés (permite datos basura).
- **D9 — Dónde se valida la relación entre tipo y valor.** (a) **Recomendada:** en el esquema, porque el rango de un campo de dinero depende del otro y así ningún escritor futuro la salta; también al cambiar solo el tipo de una deuda guardada. (b) En el servicio (6.1.2), como las reglas entre campos de `Transaccion`; el esquema solo exigiría `valorInteres >= 0` y los criterios CA-RF36-04 a 07 y 09 pasarían a 6.1.2.
- **D10 — Estado de la deuda.** (a) **Recomendada:** `saldada` lógico guardado (modelo lógico, CU-20 3a), obligatorio, `false` por defecto, `null` rechazado (un `null` se saldría del índice de D4). Quién lo cambia es de 6.1.2 y 6.2.1. (b) No guardarlo y calcularlo del saldo: no puede desincronizarse, pero contradice el modelo lógico y hace imposible el índice parcial de D4 (a).
- **D11 — Índices.** (a) **Recomendada:** en `deudas`, un índice por `usuarioId` (listar todas) y el único parcial de D4; **no** agregar índice a `transacciones.deudaId` (el modelo lógico no lo marca y las consultas ya filtran por usuario). (b) Agregar además `{ deudaId: 1 }` en `transacciones` para el saldo de 6.1.3.

---

## RF-34 — Registrar préstamos recibidos

### CA-RF34-01 — Una deuda válida se acepta y conserva sus valores

- **Dado** un `usuarioId` válido
- **Cuando** se crea una deuda con `acreedor` «Juan Pérez», sin indicar tipo de interés, valor ni estado
- **Entonces** la validación no reporta errores y el documento tiene ese usuario y acreedor, `tipoInteres` `SIN_INTERES`, `valorInteres` 0 y `saldada` `false`

### CA-RF34-02 — La deuda no guarda montos calculables

- **Dado** el esquema de la deuda
- **Cuando** se listan sus campos y se crea una deuda enviando además `monto`, `montoPrestado`, `abonado`, `saldo`, `intereses` y `fecha`
- **Entonces** los campos son exactamente `usuarioId`, `acreedor`, `tipoInteres`, `valorInteres` y `saldada` (más `_id`, `__v`, `createdAt` y `updatedAt`) y los datos de más no quedan en el documento (ADR-014)

> Decisión aprobada: D2.

### CA-RF34-03 — Colección y fechas de creación y modificación

- **Dado** el esquema de la deuda
- **Cuando** se leen sus opciones
- **Entonces** la colección es `deudas` y `timestamps` está activo

### CA-RF34-04 — `usuarioId` es una referencia a usuario, llamada exactamente así

- **Dado** el esquema de la deuda
- **Cuando** se inspecciona `usuarioId`
- **Entonces** es `ObjectId` con referencia a `Usuario` (ADR-001, RF-04)

### CA-RF34-05 — Sin usuario no hay deuda

- **Dado** una deuda con lo demás válido
- **Cuando** `usuarioId` falta, es `null` o es `no-es-un-id`
- **Entonces** la validación falla solo en `usuarioId`

### CA-RF34-06 — El acreedor es obligatorio y se recorta

- **Dado** una deuda con lo demás válido
- **Cuando** `acreedor` falta, es `null`, vacío o solo espacios
- **Entonces** la validación falla solo en `acreedor`; y con «  Juan Pérez  » se acepta y queda «Juan Pérez»

### CA-RF34-07 — Largo máximo del acreedor

- **Dado** una deuda con lo demás válido
- **Cuando** `acreedor` tiene 50 caracteres, 50 rodeados de espacios, o 51
- **Entonces** los dos primeros se aceptan y el de 51 falla solo en `acreedor`

> Decisión aprobada: D3.

### CA-RF34-08 — Estado saldada

- **Dado** una deuda con lo demás válido
- **Cuando** `saldada` no se indica, es `true`, es `null` o es el texto `quizás`
- **Entonces** sin indicarla vale `false`, `true` se acepta, y `null` y `quizás` fallan solo en `saldada`

> Decisión aprobada: D10.

### CA-RF34-09 — Índice para listar las deudas del usuario

- **Dado** el esquema de la deuda
- **Cuando** se leen sus índices
- **Entonces** hay un índice no único `{ usuarioId: 1 }`

> Decisión aprobada: D11.

### CA-RF34-10 — Una sola deuda activa por persona (RF-35, CU-19 2a)

- **Dado** el esquema de la deuda
- **Cuando** se leen sus índices
- **Entonces** hay un índice único `{ usuarioId: 1, acreedor: 1 }`, con filtro parcial `{ saldada: false }` e intercalación `{ locale: 'es', strength: 2 }`: «juan» y «Juan» son la misma persona, otro usuario puede tener su propio «Juan» y una deuda saldada no impide una nueva

> Decisión aprobada: D4.

### CA-RF34-11 — Los préstamos y abonos se asocian a la deuda desde la transacción

- **Dado** el modelo `Transaccion` que ya existe
- **Cuando** se validan un préstamo (`INGRESO`, `DINERO_RECIBIDO`, $500.000, sin categoría) y un abono (`EGRESO`, `ABONO_DEUDA`, $100.000, sin categoría) con el mismo `deudaId`
- **Entonces** ambos son válidos, conservan `deudaId`, y `deudaId` es un `ObjectId` con referencia a `Deuda`: de ahí salen lo prestado y lo abonado (su cálculo es de 6.1.3)

> Nota: esto ya se cumple en `develop`; la prueba nacerá en verde y protege el criterio del tablero.

### CA-RF34-12 — El módulo registra el modelo y la aplicación lo carga

- **Dado** `DeudasModule`
- **Cuando** se compila el módulo y se revisan las importaciones de `AppModule`
- **Entonces** `DeudasModule` registra el modelo `Deuda` y `AppModule` importa `DeudasModule` (sin esto, eliminar la cuenta dejaría las deudas huérfanas)

> Decisión aprobada: D1.

### CA-RF34-13 — Eliminar la cuenta borra las deudas del usuario (RF-04)

- **Dado** dos deudas del usuario (una activa y otra saldada) y una de otro usuario
- **Cuando** el usuario llama `DELETE /usuarios/me`
- **Entonces** responde 204, se borran sus dos deudas y la del otro usuario queda intacta

---

## RF-36 — Tipo de interés de un préstamo

### CA-RF36-01 — Las tres formas de interés se aceptan

- **Dado** una deuda con usuario y acreedor válidos
- **Cuando** se crea con `SIN_INTERES` y 0, con `TASA` y `0,02`, o con `MONTO_FIJO` y 150000
- **Entonces** las tres son válidas y conservan tipo y valor exactos, sin redondear

> Decisión aprobada: D6 y D7 (significado de `0,02`).

### CA-RF36-02 — Sin indicar interés, la deuda es sin intereses

- **Dado** una deuda sin `tipoInteres` ni `valorInteres`
- **Cuando** se crea
- **Entonces** es válida, con `SIN_INTERES` y 0

> Decisión aprobada: D5.

### CA-RF36-03 — `TipoInteres` es una enumeración cerrada

- **Dado** el esquema de la deuda
- **Cuando** se leen los valores permitidos y se prueba `PRESTAMO`, `tasa`, vacío, `null` y el número 1
- **Entonces** los permitidos son exactamente `SIN_INTERES`, `TASA` y `MONTO_FIJO`, y cada caso inválido falla en `tipoInteres`

### CA-RF36-04 — Sin intereses, el valor debe ser 0

- **Dado** una deuda `SIN_INTERES`
- **Cuando** `valorInteres` es `0,02`, 150000 o −1, o no se indica el tipo y el valor es `0,02`
- **Entonces** cada una falla solo en `valorInteres`

> Decisión aprobada: D8 y D9.

### CA-RF36-05 — Límites de la tasa

- **Dado** una deuda `TASA`
- **Cuando** el valor es `0,0001` o 1, y aparte 0, `−0,02`, `1,01` o 2
- **Entonces** `0,0001` y 1 se aceptan; los demás fallan solo en `valorInteres`

> Decisión aprobada: D6.

### CA-RF36-06 — La tasa y el monto fijo exigen un valor

- **Dado** una deuda `TASA` o `MONTO_FIJO`
- **Cuando** no se indica `valorInteres`
- **Entonces** falla solo en `valorInteres`

### CA-RF36-07 — Límites del monto fijo

- **Dado** una deuda `MONTO_FIJO`
- **Cuando** el valor es `0,01`, `150000,50` o 25000000, y aparte 0 o −1
- **Entonces** los tres primeros se aceptan sin redondear y 0 y −1 fallan solo en `valorInteres`

> Decisión aprobada: D8.

### CA-RF36-08 — El valor del interés debe ser un número finito

- **Dado** una deuda de cualquiera de los tres tipos
- **Cuando** `valorInteres` es `null`, el texto `abc` o infinito
- **Entonces** cada una falla solo en `valorInteres`

### CA-RF36-09 — Cambiar el tipo sin ajustar el valor se rechaza

- **Dado** una deuda ya guardada con `TASA` y `0,02`, y otra con `MONTO_FIJO` y 150000
- **Cuando** se cambia solo `tipoInteres` (la primera a `SIN_INTERES`, la segunda a `TASA`) y se valida el documento
- **Entonces** ambas fallan en `valorInteres`

> Decisión aprobada: D9.

---

## Lo que los paquetes siguientes necesitarán del modelo

- **6.1.2 (préstamos):** crear la deuda y su transacción `INGRESO` `DINERO_RECIBIDO` con `deudaId`; buscar la deuda activa del acreedor o elegirla por id (D4); decidir qué pasa si el interés del monto nuevo difiere del guardado y qué se hace al prestar sobre una deuda saldada; verificar dueño (404) y traducir el duplicado a 409; `@Idempotente()`.
- **6.1.3 (saldo):** las transacciones por `usuarioId` y `deudaId` (prestado = suma de `DINERO_RECIBIDO`, abonado = suma de `ABONO_DEUDA`), con sus fechas; D7 resuelta y casos de referencia de la hoja.
- **6.2.1 (abonos):** transacción `EGRESO` `ABONO_DEUDA` sin categoría; marcar `saldada`, y decidir si se puede abonar más que el saldo y cuándo se reabre.

## Índice de criterios del paquete 6.1.1

- **RF-34:** CA-RF34-01 a CA-RF34-13.
- **RF-36:** CA-RF36-01 a CA-RF36-09.
- **Total:** 22 criterios.

---

## Paquete 6.1.2 — Registro de préstamos recibidos (RF-34, RF-35, RF-36)

Estado: **Aprobado** por el desarrollador el 2026-11-27, con la opción recomendada en D1 a D11.

### Alcance

Entregable de la EDT: «Endpoints de deudas y préstamos». Criterio de la EDT: «Un préstamo aumenta el dinero disponible sin aumentar el ingreso propio del mes».

Entra: registrar un préstamo (crea la deuda o suma a la que ya existe), indicar su interés, consultar las deudas con sus préstamos y deshacer un préstamo mal registrado.

No entra: cálculo de intereses y saldo (6.1.3), abonos y cambio de `saldada` (6.2.1), montos prestado, abonado, saldo y total adeudado (RF-38) ni pantallas. No hay `PATCH` de deudas ni de préstamos, ni `GET /deudas/:id`.

### Fuentes

- RF-34, RF-35, RF-36; CU-19 (pasos 1 a 4 y alternativo 2a); ADR-014; decisiones D1 a D11 del 6.1.1.
- Convenciones del repo: avances y pagos de tarjeta (transacción sin categoría, compensación si falla la segunda escritura), `POST /transacciones` (montos y fechas), 404 sin distinguir datos ajenos, `@Idempotente()`, contrato estricto (campo desconocido → 400).

### Contrato (aprobado, D11)

Todas las rutas requieren sesión (JWT).

| Acción | Ruta | Éxito | Errores |
|---|---|---|---|
| Registrar préstamo | `POST /deudas/prestamos` (`@Idempotente()`) | `201` | 400, 401, 409, 422, 500 |
| Listar deudas | `GET /deudas` | `200` | 401, 500 |
| Eliminar un préstamo | `DELETE /deudas/:deudaId/prestamos/:prestamoId` | `204` | 400, 401, 404, 409, 500 |

Cuerpo de `POST /deudas/prestamos`:

| Campo | Obligatorio | Reglas |
|---|---|---|
| `acreedor` | sí | texto; se recortan espacios; 1 a 50 |
| `monto` | sí | número mayor que 0, máximo 2 decimales, hasta 999999999999 |
| `fecha` | sí (D8) | `YYYY-MM-DD`, día real; pasada o futura |
| `descripcion` | no (D9) | texto recortado, 1 a 200; sin ella «Préstamo recibido» |
| `tipoInteres` | no (D5) | `SIN_INTERES`, `TASA`, `MONTO_FIJO` |
| `valorInteres` | según el tipo (D5, D10) | `SIN_INTERES`: 0 u omitido. `TASA`: fracción mayor que 0 y hasta 1. `MONTO_FIJO`: pesos mayor que 0, máximo 2 decimales, hasta 999999999999 |

Respuesta `201`:

```json
{
  "deudaCreada": true,
  "deuda": { "id": "…", "acreedor": "Juan Pérez", "tipoInteres": "SIN_INTERES", "valorInteres": 0, "saldada": false, "creadaEn": "2026-11-27T15:00:00.000Z" },
  "prestamo": { "id": "…", "monto": 500000, "fecha": "2026-11-10", "descripcion": "Préstamo recibido", "creadaEn": "2026-11-27T15:00:00.000Z" }
}
```

`deudaCreada` es `false` cuando el monto se sumó a una deuda que ya existía. `prestamo.id` es el id de su transacción.

Respuesta `200` de `GET /deudas`: `{ "items": [ … ] }`, como los demás listados. Cada elemento de `items` es una deuda (los campos de `deuda` de arriba) con `prestamos`: un arreglo con los campos de `prestamo`. Sin deudas, `{ "items": [] }`.

Mensajes: 404 «Deuda no encontrada» o «Préstamo no encontrado». 409 «Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo», «Ya se está registrando un préstamo de esa persona: vuelve a intentarlo» y «No puedes eliminar el único préstamo de una deuda con abonos». Los mensajes 400 son un arreglo y empiezan por el nombre del campo.

### Decisiones aprobadas por el desarrollador (2026-11-27)

Se aprobó la opción recomendada en D1 a D11. En D10: la tasa es **mensual simple** (`0,02` = 2 % al mes) y el monto fijo es el interés **total** de la deuda, no por mes. D1 incluye ajustar las pruebas ya aprobadas de la forma exacta de `GET /reportes/periodo`. Son tres: CA-RF20-12, los casos «todo en cero» (CA-RF13-02 y CA-RF20-10) y CA-RF20-01, que compara el cuerpo completo.

> Decisión aprobada: **D1 — Qué es «dinero disponible» al recibir un préstamo.** Hoy `GET /reportes/periodo` no suma `DINERO_RECIBIDO` al balance (decisión 1 de `03-reportes.md`) y el disponible de ahorro (RF-22) parte del ingreso propio, pero los abonos sí restan. Ejemplo de un mes: sueldo $3.000.000, préstamo $1.000.000 y gastos $3.500.000 (en el bolsillo quedan $500.000).
> - (a) No cambiar nada: `ingresos` 3.000.000, `dineroRecibido` 1.000.000, `balance` −500.000 y disponible de ahorro −500.000. Cero código, pero ninguna cifra del backend dice que quedan $500.000 y el criterio de la EDT solo se ve en `dineroRecibido`.
> - (b) El balance suma el dinero recibido: `balance` 500.000. Cambian `/reportes/periodo`, `/reportes/evolucion` y `/reportes/comparacion` (balance), ADR-014, CA-RF20-06 y CA-RF28-08; además `ahorroDelMes` del progreso usa el balance, así que la deuda contaría como ahorro salvo que se separe ese cálculo.
> - (c) **Recomendada:** campo nuevo `dineroDisponible = balance + dineroRecibido` en `GET /reportes/periodo`: `balance` −500.000 y `dineroDisponible` 500.000. Es aditivo; balance, evolución, comparación y ahorro no cambian. Consecuencias: hay que **ajustar pruebas ya aprobadas** sobre la forma exacta de la respuesta (CA-RF20-12 y los casos «todo en cero», en `reportes-periodo.integration.spec.ts`); aplica también a los avances en efectivo; es por periodo (no arrastra lo no gastado de meses anteriores, como todo el reporte); y no es lo mismo que el `disponible` de ahorro (RF-22), que no cambia.
>
> Aprobada (c).

> Decisión aprobada: **D2 — Corregir un préstamo mal digitado.** Ningún RF pide editar ni eliminar, y `/transacciones` responde 409 a lo que no es `ORDINARIO`.
> - (a) Nada por ahora: un monto, fecha o nombre equivocado queda para siempre y falsea los reportes y el saldo.
> - (b) **Recomendada:** solo eliminar un préstamo (como los pagos de tarjeta); se corrige borrando y registrando de nuevo. Si era el único de la deuda, se borra también la deuda (así se corrigen nombre e interés). Si es el único y la deuda tiene abonos, `409`. Es un endpoint que ningún RF pide.
> - (c) Eliminar y además `PATCH` de la deuda y del préstamo: más cómodo, bastante más superficie.
>
> Aprobada (b). 6.2.1 debe decidir qué pasa si al borrar un préstamo lo abonado supera lo prestado.

> Decisión aprobada: **D3 — `metodoPago`**, obligatorio en `transacciones` y no pedido por RF-34.
> - (a) **Recomendada:** el servidor guarda `EFECTIVO`, como en los avances, y no se acepta en el cuerpo. Consecuencia: un préstamo recibido por transferencia aparece como efectivo en el listado de movimientos (ningún total depende de ello).
> - (b) Opcional en el cuerpo (`EFECTIVO`, `DEBITO`, `TRANSFERENCIA`), por defecto `EFECTIVO`. Se puede agregar después sin romper a nadie.
> - (c) Obligatorio: un campo más en un formulario para personas sin conocimientos contables.

> Decisión aprobada: **D4 — Cómo se agrega un monto (RF-35).**
> - (a) **Recomendada:** el mismo `POST /deudas/prestamos`: si el usuario tiene una deuda activa con ese `acreedor` (sin distinguir mayúsculas, sí tildes) se suma a ella; si no, se crea. «Elegir una deuda existente» (CU-19, paso 2) es enviar su nombre. La deuda conserva el nombre como se escribió la primera vez y `deudaCreada` avisa lo que pasó. Si dos peticiones distintas crean a la vez la misma deuda, la segunda recibe `409` y se reintenta. Consecuencia: un nombre escrito distinto («Juan» y «Juan P.») crea otra deuda; la pantalla debe sugerir las existentes.
> - (b) `POST /deudas` (crea; `409` si ya existe) y `POST /deudas/:deudaId/prestamos` (suma): más explícito, dos endpoints y el cliente decide cuál usar.

> Decisión aprobada: **D5 — Interés indicado al sumar un monto.** La deuda tiene un solo interés (también el monto fijo es uno por deuda: sumar un préstamo no agrega otro).
> - (a) **Recomendada:** sin `tipoInteres` ni `valorInteres` se conserva el de la deuda; si llegan y coinciden, se acepta; si difieren, `409` y no se guarda nada. Enviar cualquiera de los dos cuenta como indicar el interés (tipo omitido = `SIN_INTERES`, valor omitido = 0) y se valida igual que en una deuda nueva. Consecuencia: no se pueden tener dos préstamos activos de la misma persona con condiciones distintas (ya venía de D4 del 6.1.1).
> - (b) Ignorar el interés nuevo: nunca falla, pero el usuario cree que quedó con otras condiciones.
> - (c) Actualizar el de la deuda: cambia en silencio el interés de lo prestado antes.

> Decisión aprobada: **D6 — La deuda anterior con esa persona está saldada.**
> - (a) **Recomendada:** se crea una deuda nueva, con su propio interés; la saldada queda como historial.
> - (b) Reabrir la saldada: una sola deuda por persona, mezcla préstamos ya pagados con nuevos y obliga a decidir su interés.

> Decisión aprobada: **D7 — Consultar deudas.** RF-38 (montos y total) es de 6.2.
> - (a) **Recomendada:** `GET /deudas` mínimo, que responde `{ "items": [ … ] }`: todas las deudas (activas y saldadas) con sus préstamos, sin cifras calculadas, ordenadas por `acreedor` (sin distinguir mayúsculas, como las tarjetas) y, a igual nombre, la creada más recientemente primero; los préstamos, del más reciente al más antiguo. Permite elegir la deuda (CU-19) y saber qué id eliminar; 6.2 le agrega campos sin romper el contrato.
> - (b) Ningún `GET` hasta 6.2: el front no puede hacer el paso 2 de CU-19 ni eliminar. Se quitan CA-RF34-23 a CA-RF34-25.

> Decisión aprobada: **D8 — `fecha`.** (a) **Recomendada:** obligatoria, como la lista RF-34 y como `POST /transacciones`; así no se necesita `X-Zona-Horaria`. (b) Opcional, por defecto hoy en la zona de `X-Zona-Horaria`, como compras y pagos (un header más y un `400` por zona inválida).

> Decisión aprobada: **D9 — `descripcion`.** (a) **Recomendada:** opcional, por defecto «Préstamo recibido» (como los pagos; así el listado de movimientos no sale en blanco). (b) No aceptarla y usar siempre ese texto.

> Decisión aprobada: **D10 — Significado de la tasa y del monto fijo.** El front necesita saber qué pedir y Swagger qué explicar antes de que existan datos. (a) **Recomendada:** documentar lo que dejó D7 del 6.1.1: tasa **mensual** simple (`0,02` = 2 % al mes); el desarrollador lo confirma ahora contra su hoja, junto con si el monto fijo es total o por mes. (b) Dejarlo sin explicar hasta 6.1.3: los valores digitados antes podrían significar otra cosa.
>
> Aprobada (a), confirmada: tasa **mensual simple** (`0,02` = 2 % al mes) y monto fijo como interés **total** de la deuda (no por mes). Resuelve esa parte de D7 del 6.1.1; Swagger y la pantalla deben decirlo así. Las demás preguntas de D7 (desde cuándo corre el interés y sobre qué saldo) son de 6.1.3.

> Decisión aprobada: **D11 — Nombres de rutas y forma de la respuesta.** (a) **Recomendada:** el contrato de arriba, que el front revisa antes de implementarlo. (b) Otros nombres o formas que pida el front.
>
> Ajuste aprobado por el desarrollador (pedido por el front al revisar el contrato): `GET /deudas` responde `{ "items": [ … ] }` y no un arreglo suelto; sin deudas, `{ "items": [] }`. El resto de la forma y el orden no cambian.

### Escenario base

Usuario A con sesión. **Préstamo base:** `{ "acreedor": "Juan Pérez", "monto": 500000, "fecha": "2026-11-10" }`. Salvo que se diga otra cosa, A no tiene deudas. «No se guarda nada» significa ni deuda ni transacción nuevas, ni cambios en las existentes.

---

## RF-34 — Registrar el préstamo

### CA-RF34-14 — El primer préstamo de una persona crea la deuda

- **Dado** el escenario base
- **Cuando** A envía el préstamo base a `POST /deudas/prestamos`
- **Entonces** responde `201` con `deudaCreada` `true`, `deuda` (`acreedor` «Juan Pérez», `SIN_INTERES`, 0, `saldada` `false`) y `prestamo` (`monto` 500000, `fecha` `2026-11-10`, `descripcion` «Préstamo recibido»), con exactamente las propiedades del contrato; queda una deuda de A

> Decisiones D4, D9 y D11.

### CA-RF34-15 — El préstamo se guarda como dinero recibido asociado a la deuda

- **Dado** el préstamo base registrado
- **Cuando** se lee la colección de transacciones
- **Entonces** hay exactamente una, de A, con `tipo` `INGRESO`, `clasificacionFlujo` `DINERO_RECIBIDO`, `monto` 500000, `fecha` 2026-11-10T00:00:00.000Z, `metodoPago` `EFECTIVO`, `categoriaId` `null`, `tarjetaId` `null`, `deudaId` el de la deuda, y su `_id` es `prestamo.id`

> Decisión D3.

### CA-RF34-16 — Aumenta el dinero disponible sin aumentar el ingreso propio (criterio de la EDT)

- **Dado** en noviembre de 2026 un ingreso ordinario de $3.000.000 y un egreso ordinario de $3.500.000
- **Cuando** A registra un préstamo de $1.000.000 con fecha del 10 de noviembre y consulta `GET /reportes/periodo?mes=2026-11` antes y después
- **Entonces** `dineroDisponible` pasa de −500.000 a 500.000 y `dineroRecibido` de 0 a 1.000.000; `ingresos` (3.000.000), `egresos` (3.500.000) y `balance` (−500.000) no cambian; en un mes sin movimientos `dineroDisponible` es 0; y `GET /reportes/categorias?mes=2026-11` no cambia

> Decisión D1.

### CA-RF34-17 — No cuenta para el ahorro

- **Dado** un ingreso ordinario de $3.000.000 en noviembre y una meta `PORCENTAJE` de 20
- **Cuando** A registra el préstamo base y consulta `GET /ahorro/progreso?mes=2026-11`
- **Entonces** `ingresoPropio` es 3.000.000, `meta.montoMeta` 600.000, `ahorroDelMes` 3.000.000 y `disponible` 2.400.000, igual que antes del préstamo

### CA-RF34-18 — Límites del monto

- **Dado** el escenario base
- **Cuando** `monto` es 0,01, 1254700,55 o 999999999999; y aparte falta, es `null`, 0, −1, 10,001, 1000000000000 o el texto `"500000"`
- **Entonces** los tres primeros responden `201` y conservan el valor exacto; los demás `400` con un mensaje que empieza por `monto` y no se guarda nada

### CA-RF34-19 — Fecha del préstamo

- **Dado** el escenario base
- **Cuando** `fecha` es `2020-01-31`, `2028-02-29` o `2030-12-31`; y aparte falta, es `null`, `2026-02-30`, `10-11-2026` o `2026-11-10T15:00:00Z`
- **Entonces** las tres primeras responden `201` y se guardan a medianoche UTC de ese día; las demás `400` con un mensaje que empieza por `fecha` y no se guarda nada

> Decisión D8.

### CA-RF34-20 — El acreedor es obligatorio, se recorta y tiene tope

- **Dado** el escenario base
- **Cuando** `acreedor` falta, es `null`, vacío, solo espacios, un número o tiene 51 caracteres; y aparte tiene 50, o es «  Juan Pérez  »
- **Entonces** los primeros responden `400` con un mensaje que empieza por `acreedor` y no se guarda nada; los dos últimos responden `201`, con el nombre sin espacios en los extremos

### CA-RF34-21 — Descripción opcional

- **Dado** el escenario base
- **Cuando** `descripcion` es «  Para el arriendo  » o de 200 caracteres; y aparte `null`, vacía, solo espacios, un número o de 201
- **Entonces** las dos primeras responden `201` (la primera se guarda «Para el arriendo»); las demás `400` con un mensaje que empieza por `descripcion` y no se guarda nada

> Decisión D9.

### CA-RF34-22 — Lo que fija el servidor no se envía, y sin sesión no hay préstamo

- **Dado** el préstamo base
- **Cuando** se le agrega `metodoPago`, `tipo`, `clasificacionFlujo`, `categoriaId`, `deudaId`, `usuarioId` o `saldada`; y aparte se envía sin sesión o con una inválida
- **Entonces** cada campo de más responde `400` y la falta de sesión `401`; no se guarda nada

> Decisión D3.

### CA-RF34-23 — Listar las deudas con sus préstamos

- **Dado** A con préstamos de «pedro» (uno), de «Ana» (dos: 5 y 20 de noviembre) y una deuda saldada de «Zoe» con un préstamo
- **Cuando** consulta `GET /deudas`
- **Entonces** responde `200` con exactamente la propiedad `items`, y en ella Ana, pedro y Zoe en ese orden, cada una con exactamente las propiedades del contrato (sin montos calculados); los préstamos de Ana salen con el del 20 primero; Zoe tiene `saldada` `true`

> Decisión D7.
>
> Cambiado por la decisión D1 del 6.1.3 (2026-11-28): la respuesta gana `totalAdeudado` y cada deuda `prestado`, `intereses`, `abonado` y `saldo` (CA-RF38-04).

### CA-RF34-24 — Solo se ven las deudas y préstamos propios

- **Dado** el usuario B con una deuda y su préstamo, y A con un préstamo, un abono a la deuda de ese préstamo y un avance en efectivo (`DINERO_RECIBIDO` sin `deudaId`)
- **Cuando** A consulta `GET /deudas`
- **Entonces** en `items` solo aparece la deuda de A, y en `prestamos` solo su préstamo (ni el avance, ni el abono, ni nada de B)

> Decisión D7.

### CA-RF34-25 — Sin deudas, y sin sesión

- **Dado** un usuario sin deudas
- **Cuando** consulta `GET /deudas`; y aparte se consulta sin sesión
- **Entonces** responde `200` con `{ "items": [] }`; sin sesión, `401`

> Decisión D7.
>
> Cambiado por la decisión D1 del 6.1.3 (2026-11-28): sin deudas responde `{ "totalAdeudado": 0, "items": [] }`.

### CA-RF34-26 — El préstamo no se toca desde `/transacciones`

- **Dado** el préstamo base registrado
- **Cuando** A lista `GET /transacciones` y luego intenta `PATCH` y `DELETE /transacciones/<prestamo.id>`
- **Entonces** el listado lo trae con `clasificacionFlujo` `DINERO_RECIBIDO`; ambos responden `409` y nada cambia

### CA-RF34-27 — Eliminar un préstamo de una deuda con varios

- **Dado** una deuda de A con préstamos de $500.000 y $200.000 en noviembre
- **Cuando** A llama `DELETE /deudas/:deudaId/prestamos/:prestamoId` del de $200.000, y repite la petición
- **Entonces** la primera responde `204`, quedan la deuda y el préstamo de $500.000 y `dineroRecibido` de noviembre es 500.000; la repetición responde `404`

> Decisión D2.

### CA-RF34-28 — Eliminar el único préstamo elimina la deuda

- **Dado** una deuda de A con un solo préstamo y sin abonos, registrada con `TASA` `0,02`
- **Cuando** A elimina ese préstamo y registra otro de la misma persona sin indicar interés
- **Entonces** el borrado responde `204` y no queda la deuda ni la transacción; el nuevo responde `201` con `deudaCreada` `true` y `SIN_INTERES`

> Decisión D2.

### CA-RF34-29 — No se elimina el único préstamo de una deuda con abonos

- **Dado** una deuda de A con un préstamo y un abono (`ABONO_DEUDA` guardado directamente en la base)
- **Cuando** A elimina el préstamo
- **Entonces** responde `409` y no se borra nada

> Decisión D2.

### CA-RF34-30 — Eliminar: datos ajenos, inexistentes o inválidos

- **Dado** una deuda de A con un préstamo, otra de A con préstamo y abono, un egreso ordinario de A y una deuda de B con su préstamo
- **Cuando** A intenta eliminar: el préstamo de B en la deuda de B; el préstamo de B bajo una deuda de A; en una deuda inexistente; bajo la primera deuda el préstamo de la segunda; el id del abono; el id del egreso ordinario; con ids `abc`; y se intenta sin sesión
- **Entonces** deuda ajena o inexistente → `404` «Deuda no encontrada»; lo que no es un préstamo de esa deuda → `404` «Préstamo no encontrado»; ids inválidos → `400`; sin sesión → `401`. No se borra nada

> Decisión D2.

### CA-RF34-31 — El registro no se duplica (idempotencia)

- **Dado** el préstamo base enviado con una `Idempotency-Key`
- **Cuando** se repite con la misma clave y cuerpo; con la misma clave y otro monto; y, con `IDEMPOTENCIA_OBLIGATORIA=true`, sin header
- **Entonces** la repetición devuelve la misma respuesta con `Idempotent-Replayed: true` y sigue habiendo una deuda y una transacción; otro cuerpo → `422`; sin header → `400`

### CA-RF34-32 — Si falla el guardado no queda una deuda a medias

- **Dado** que guardar la transacción falla, una vez para una persona nueva y otra para una con deuda activa
- **Cuando** A registra el préstamo
- **Entonces** responde `500`; en el primer caso no queda ninguna deuda nueva y en el segundo la deuda existente y sus préstamos siguen intactos

### CA-RF34-33 — Los endpoints quedan documentados

- **Dado** la documentación Swagger
- **Cuando** se genera y la revisa `src/common/swagger.spec.ts`
- **Entonces** los tres endpoints cumplen las reglas de la sección 7 de `CLAUDE.md`: etiqueta `deudas`, resumen, descripción detallada, respuestas de éxito y error, ejemplos en cada campo y header de idempotencia en el `POST`

---

## RF-35 — Agregar montos a un préstamo existente

### CA-RF35-01 — Otro préstamo de la misma persona se suma a su deuda

- **Dado** el préstamo base registrado
- **Cuando** A registra otro de $200.000 con `acreedor` «Juan Pérez»
- **Entonces** responde `201` con `deudaCreada` `false` y la misma `deuda.id`; hay una sola deuda y dos transacciones con ese `deudaId`

> Decisión D4.

### CA-RF35-02 — El nombre se compara sin mayúsculas ni espacios de los extremos, y con tildes

- **Dado** el préstamo base registrado
- **Cuando** A registra préstamos con «  JUAN PÉREZ  » y luego con «Juan Perez»
- **Entonces** el primero se suma a la deuda existente, que sigue llamándose «Juan Pérez»; el segundo crea otra deuda

> Decisión D4.

### CA-RF35-03 — La deuda de otro usuario no cuenta

- **Dado** el usuario B con una deuda activa con «Juan Pérez»
- **Cuando** A registra el préstamo base
- **Entonces** responde `201` con `deudaCreada` `true`: A tiene su propia deuda, y la de B y sus préstamos no cambian

### CA-RF35-04 — Una deuda saldada no recibe montos nuevos

- **Dado** una deuda de A con «Juan Pérez» con `saldada` `true` (guardada así en la base)
- **Cuando** A registra el préstamo base y después otro de $200.000
- **Entonces** el primero responde `deudaCreada` `true` con una deuda nueva y `saldada` `false`; el segundo se suma a esa deuda nueva; la saldada no cambia

> Decisión D6.

### CA-RF35-05 — Dos creaciones a la vez de la misma deuda

> Cambio aprobado por el desarrollador el 2026-12-07 (opción A). Reemplaza al comportamiento anterior, en el que el préstamo que chocaba con la clave duplicada respondía `409` `DEUDA_REGISTRO_SIMULTANEO` y no guardaba nada.

- **Dado** que A no tiene deuda activa con «Juan Pérez»
- **Cuando** A registra a la vez dos préstamos de «Juan Pérez» y ambos buscan la deuda activa antes de que exista: uno la crea y el otro, al crearla, recibe de la base clave duplicada (código 11000)
- **Entonces** los dos responden `201`: el que creó la deuda con `deudaCreada` `true` y el otro con `deudaCreada` `false` y la misma `deuda.id`; queda una sola deuda activa de «Juan Pérez» con los dos préstamos y ningún préstamo sin deuda; al listarla (`GET /deudas`), su `prestado` es la suma de los dos (500000 + 200000 = 700000)
- Lo mismo si el que choca escribe el acreedor distinto en mayúsculas o espacios de los extremos (`  juan pérez  `), como en CA-RF35-02: se suma a la misma deuda, que conserva el nombre `Juan Pérez`

Dentro de esa deuda siguen las reglas de siempre:

- **Dado** el mismo cruce, donde la deuda la crea el préstamo con `TASA` `0,02`
- **Cuando** el que choca no indica interés
- **Entonces** responde `201` con `deudaCreada` `false` y la deuda conserva `TASA` `0,02` (CA-RF36-13)

- **Dado** el mismo cruce, donde la deuda la crea el préstamo con `TASA` `0,02` y el que choca indica `TASA` `0,03`
- **Cuando** el que choca se suma a la deuda creada
- **Entonces** responde `409` `DEUDA_INTERES_DISTINTO` (CA-RF36-14) y no guarda su préstamo; la deuda queda en `TASA` `0,02` con un solo préstamo

Último recurso:

- **Dado** que crear la deuda responde clave duplicada **siempre** y la deuda activa nunca aparece al buscarla (el choque se repite sin fin)
- **Cuando** A registra el préstamo
- **Entonces** la petición termina (el servicio reintenta un número acotado de veces) y responde `409` `DEUDA_REGISTRO_SIMULTANEO` (no `500`), sin guardar nada

> Decisión D4, modificada el 2026-12-07 (opción A).

---

## RF-36 — Interés del préstamo

### CA-RF36-10 — Las tres formas de interés al registrar

- **Dado** tres personas sin deuda
- **Cuando** A registra un préstamo de cada una con `SIN_INTERES`, con `TASA` y `0,02`, y con `MONTO_FIJO` y 150000,50
- **Entonces** las tres responden `201` y la deuda guardada y devuelta conserva tipo y valor exactos; el `monto` del préstamo no incluye intereses

> Decisión D10.

### CA-RF36-11 — Sin indicar interés

- **Dado** el escenario base
- **Cuando** A registra sin `tipoInteres` ni `valorInteres`
- **Entonces** la deuda queda `SIN_INTERES` y 0

### CA-RF36-12 — Un interés inválido es 400, nunca 500

- **Dado** el escenario base, y aparte A con una deuda activa de la misma persona
- **Cuando** se envía: `tipoInteres` `PRESTAMO` o `null`; `valorInteres` `null` o texto; `TASA` sin valor, o con 0, −0,02 o 2; `MONTO_FIJO` sin valor, o con 0, −1, 10,001 o 1000000000000; `SIN_INTERES` con 150000; o `valorInteres` 0,02 sin tipo
- **Entonces** cada uno responde `400` con un mensaje que empieza por `tipoInteres` o `valorInteres` y no se guarda nada

### CA-RF36-13 — Al sumar sin indicar interés, o con el mismo, se conserva el de la deuda

- **Dado** una deuda activa de A con «Juan Pérez», `TASA` `0,02`
- **Cuando** A registra un préstamo sin `tipoInteres` ni `valorInteres`, y otro con `TASA` y `0,02`
- **Entonces** ambos responden `201`, se suman a la deuda y esta sigue en `TASA` `0,02`

> Decisión D5.

### CA-RF36-14 — Al sumar con un interés distinto se rechaza

- **Dado** una deuda activa de A con «Juan Pérez», `TASA` `0,02`
- **Cuando** A registra otro préstamo con `TASA` `0,03`, con `MONTO_FIJO` 150000, con `SIN_INTERES`, o solo con `valorInteres` 0
- **Entonces** cada uno responde `409` y no se guarda nada: la deuda conserva `TASA` `0,02` y sus préstamos

> Decisión D5.

---

## Refuerzo del 6.1.2

> Agregado en refuerzo. Aprobado por el desarrollador el 2026-11-27.

Las pruebas de estos criterios ya están en `develop` y conservan en su nombre el ID del criterio del que nacieron, que se indica en cada uno.

### CA-RF34-34 — Si falla el borrado de la deuda no se pierde el préstamo

- **Dado** una deuda de A con un solo préstamo y sin abonos, y que el borrado de la deuda falla
- **Cuando** A elimina ese préstamo
- **Entonces** responde `500` y la deuda y el préstamo siguen como estaban

Prueba: `deudas-listar-eliminar.integration.spec.ts`, «CA-RF34-28 si falla el borrado de la deuda…».

### CA-RF34-35 — Escrituras simultáneas sobre la misma deuda

- **Dado** una deuda activa de A
- **Cuando** a la vez se le suma un préstamo y se elimina el que tenía (en cualquier orden de llegada), o se eliminan a la vez sus dos préstamos
- **Entonces** ambas peticiones responden con éxito (`201` y `204`, o `204` y `204`) y no queda ningún préstamo sin deuda ni deuda sin préstamos

Prueba: `deudas-concurrencia.integration.spec.ts`, las tres «CA-RF34-28 …».

### CA-RF35-06 — Un fallo al crear la deuda que no es un duplicado

- **Dado** que crear la deuda falla con un error distinto de clave duplicada (por ejemplo, código 121)
- **Cuando** A registra el préstamo
- **Entonces** responde `500` (no `409`) y no se guarda nada

Prueba: `prestamos-acreedor-interes.integration.spec.ts`, «CA-RF35-05 otro error al crear la deuda…».

## Índice de criterios del paquete 6.1.2

- **RF-34:** CA-RF34-14 a CA-RF34-35.
- **RF-35:** CA-RF35-01 a CA-RF35-06.
- **RF-36:** CA-RF36-10 a CA-RF36-14.
- **Total:** 33 criterios.

---

## Paquete 6.1.3 — Cálculo de intereses y saldo (RF-36, RF-38)

Estado: **Aprobado** por el desarrollador el 2026-11-28, con la opción recomendada en D1 a D13.

### Alcance

Criterio de la EDT: «El saldo es igual a prestado más intereses menos abonado en todos los casos de prueba».

Entra: calcular de cada deuda lo prestado, los intereses (sin interés, tasa o monto fijo), lo abonado y el saldo; el total adeudado; y entregarlos en `GET /deudas` (D1).

No entra: registrar o borrar abonos, cambiar `saldada` ni limitar cuánto se abona (6.2.1); número de cuotas o cuota estimada (el frontend confirmó que no hay); consultar el saldo a una fecha elegida; pantallas. Como todavía no hay endpoint de abonos, las pruebas siembran las transacciones directamente.

### Fuentes

- RF-36, RF-38 y CU-21 («El sistema muestra por deuda el monto prestado, los intereses, lo abonado y el saldo» y «el total adeudado»); CU-20 (el abono reduce el saldo; si queda en cero se marca saldada).
- RNF-11: cálculos en el backend con precisión completa; se redondea al peso solo al presentar.
- ADR-014: la deuda no guarda montos. Prestado = transacciones `DINERO_RECIBIDO` con su `deudaId`; abonado = transacciones `ABONO_DEUDA` con su `deudaId`.
- D10 del 6.1.2: la tasa es **mensual simple** (`0,02` = 2 % al mes) y el monto fijo es el interés **total** de la deuda, no por mes.

### Ya decidido (no son decisiones)

- Nada se redondea en el backend.
- Interés simple: los intereses sin pagar no generan más intereses.
- Un solo interés por deuda; sumar montos no agrega otro monto fijo.
- Solo cuentan las transacciones del usuario con el `deudaId` de la deuda: un avance en efectivo (sin `deudaId`) no entra.

### Decisiones aprobadas por el desarrollador (2026-11-28)

Se aprobó la opción (a), la recomendada, en D1 a D13. La aprobación de D1 incluye ajustar las pruebas ya aprobadas que se citan allí, y ninguna otra.

Ejemplo común, salvo que se diga otra cosa: préstamo de $1.000.000 el 10 de enero de 2026 con tasa de 2 % al mes ($20.000 por mes).

> Decisión aprobada: **D1 — ¿Se muestran las cifras en `GET /deudas` o solo se hace el cálculo?** Ningún otro paquete de backend cubre RF-38 (6.2.1 es registrar abonos) y la pantalla 6.2.2 espera el saldo.
> - (a) **Recomendada:** `GET /deudas` agrega a cada deuda `prestado`, `intereses`, `abonado` y `saldo`, y a la respuesta `totalAdeudado` (contrato abajo). La pantalla muestra «Debes $1.020.000» sin calcular nada.
> - (b) Solo el cálculo, sin API: `GET /deudas` sigue igual y habría que abrir otro paquete para RF-38; el frontend no puede mostrar los $1.020.000.
> - Consecuencia de (a): hay que **ajustar pruebas ya aprobadas** que exigen la forma anterior: CA-RF34-23 y CA-RF34-25 (`deudas-listar-eliminar.integration.spec.ts`) y la lista de propiedades de `test/deudas/arnes-deudas.ts`. Además, la descripción de Swagger deja de decir «sin cifras calculadas» y el contrato `contratos/deudas.md` necesita la conformidad del frontend.

> Decisión aprobada: **D2 — ¿Desde qué fecha corre el interés?** Ejemplo: $1.000.000 el 10 de enero, otros $500.000 el 25 de febrero; se consulta el 10 de abril.
> - (a) **Recomendada:** cada monto desde su propia fecha: $60.000 (3 meses) + $10.000 (1 mes) = **$70.000** de interés.
> - (b) Todo desde el primer préstamo: $1.500.000 × 2 % × 3 = **$90.000** (cobra interés de dinero que aún no se había recibido).
> - (c) Desde el día en que se anotó en la app: si ambos se anotan el 10 de abril, **$0**.

> Decisión aprobada: **D3 — ¿Cómo se cuentan los meses?** Ejemplo: préstamo el 25 de enero, se consulta el 10 de marzo (44 días).
> - (a) **Recomendada:** meses **cumplidos**: el interés de un mes se suma el día en que se completa (aquí el 25 de febrero): **$20.000**.
> - (b) Proporcional por días (mes de 30): 44/30 × $20.000 = **$29.333,33**.
> - (c) Cada cambio de mes del calendario (febrero y marzo): **$40.000** (un préstamo del 31 de enero ya cobraría un mes el 1 de febrero).
> - (d) Mes empezado cuenta completo: **$40.000** (y $20.000 desde el mismo día del préstamo).

> Decisión aprobada: **D4 — ¿Cuándo se cumple el mes si el día no existe?** (solo con D3 (a)). Ejemplo: préstamo el 31 de enero de 2026, se consulta el 28 de febrero.
> - (a) **Recomendada:** el último día de ese mes, sin correr el día de los meses siguientes (28 de febrero, 31 de marzo, 30 de abril): **$20.000**.
> - (b) El día siguiente (1 de marzo): **$0**.
> - (c) Cada 30 días (2 de marzo, 1 de abril…): **$0**.

> Decisión aprobada: **D5 — ¿Sobre qué saldo se calcula la tasa?** (parte abierta de D7 del 6.1.1). Ejemplo: se abonan $520.000 el 10 de febrero y se consulta el 10 de agosto.
> - (a) **Recomendada:** sobre el **capital pendiente** (lo prestado que falta por pagar): después del abono quedan $500.000 y el mes cuesta $10.000. Intereses **$80.000**, saldo **$560.000**.
> - (b) Sobre lo prestado originalmente: siempre $20.000 al mes. Intereses **$140.000**, saldo **$620.000**. Es más simple (D6 a D8 desaparecen), pero una deuda ya pagada por completo seguiría generando intereses para siempre.

> Decisión aprobada: **D6 — Si se abona dentro del mes, ¿sobre qué capital se cobra ese mes?** Ejemplo: se abonan $500.000 el 25 de enero y se consulta el 10 de febrero.
> - (a) **Recomendada:** sobre lo que se debe el día en que se cumple el mes: $500.000 × 2 % = **$10.000**, saldo **$510.000**. Y si el abono cae **el mismo día** en que se cumple el mes, primero se suma el interés y luego se aplica el abono (así puede pagarlo).
> - (b) Sobre lo que se debía al empezar el mes: **$20.000**, saldo **$520.000**.
> - Sobre el mismo día: abonando $520.000 el 10 de febrero y consultando el 10 de marzo, con (a) el saldo es **$510.000**; si el abono se aplicara antes de sumar el interés, **$499.200**.

> Decisión aprobada: **D7 — ¿El abono paga primero los intereses o la deuda?** Ejemplo: se abonan $520.000 el 10 de febrero (ya hay $20.000 de interés) y se consulta el 10 de agosto.
> - (a) **Recomendada:** primero los intereses acumulados y lo que sobre al capital: capital $500.000, saldo **$560.000**. Es lo usual (creo que es la regla del artículo 1653 del Código Civil colombiano; no está en `../docs`).
> - (b) Primero al capital: capital $480.000 y quedan $20.000 de interés sin pagar, saldo **$557.600** (favorece al deudor).

> Decisión aprobada: **D8 — Con varios montos, ¿cuál se paga primero?** Importa porque cada uno cumple mes en un día distinto. Ejemplo: $1.000.000 el 10 de enero y $500.000 el 25 de enero; se abonan $500.000 el 28 de enero y se consulta el 10 de marzo.
> - (a) **Recomendada:** el más antiguo: saldo **$1.030.000**.
> - (b) El más reciente: **$1.040.000**.
> - (c) Repartido en proporción: **$1.033.333,33**.

> Decisión aprobada: **D9 — ¿Qué pasa si lo abonado supera lo debido?** Puede ocurrir al borrar un préstamo, aunque 6.2.1 rechace abonar de más. Ejemplo: se deben $1.020.000 el 10 de febrero y se abonan $1.100.000; además se le deben $550.000 a otra persona.
> - (a) **Recomendada:** el saldo queda en **−$80.000** (a favor), así siempre se cumple prestado + intereses − abonado; el total adeudado solo suma saldos positivos: **$550.000**. Si después la misma deuda recibe otro monto, el sobrante lo reduce desde su fecha.
> - (b) El saldo se muestra **$0** y total $550.000: más limpio, pero los $80.000 desaparecen de la vista y no se cumple el criterio de la EDT en ese caso.
> - (c) Saldo negativo y total que también resta: total **$470.000** (lo que me deben unos tapa lo que debo a otros).

> Decisión aprobada: **D10 — Fechas futuras y qué es «hoy».** Ejemplo: préstamo del 10 de enero; el 27 de noviembre se anota un abono de $100.000 con fecha 1 de diciembre.
> - (a) **Recomendada:** cuenta **todo lo registrado**, tenga la fecha que tenga (como los reportes de su mes); el tiempo solo afecta el interés, que corre por meses cumplidos hasta hoy. Saldo: $1.000.000 + $200.000 − $100.000 = **$1.100.000**. «Hoy» es el día en la zona de `X-Zona-Horaria` (UTC sin el header; inválida → `400`). Ejemplo de zona: el 10 de febrero a las 03:00 UTC, en Bogotá es todavía 9 de febrero: interés **$0** en Bogotá y **$20.000** sin el header.
> - (b) Ignorar lo que tiene fecha futura hasta que llegue: saldo **$1.200.000** (lo anotado no se ve).

> Decisión aprobada: **D11 — ¿Una deuda `saldada` sigue generando interés?**
> - (a) **Recomendada:** el cálculo no mira `saldada`: sale solo de las transacciones. Una deuda pagada (abono de $1.020.000 el 10 de febrero) no tiene capital y el 10 de julio sigue con saldo **$0**. Marcarla solo con saldo cero es de 6.2.1. Si en la base hubiera una marcada saldada sin pagar, seguiría mostrando (y sumando) lo que debe.
> - (b) Si está saldada, el saldo se fuerza a **$0** y se congela el interés: una marcada por error con $1.000.000 pendientes mostraría $0.

> Decisión aprobada: **D12 — ¿Cuándo se cobra el monto fijo?** Ejemplo: $1.000.000 prestados hoy con interés fijo de $150.000.
> - (a) **Recomendada:** completo desde que existe la deuda: hoy debes **$1.150.000** (así se pactó; no hay plazo).
> - (b) Al cumplir el primer mes: hoy **$1.000.000** y dentro de un mes $1.150.000.
> - Repartirlo por meses no es posible: no hay número de cuotas.

> Decisión aprobada: **D13 — Dónde vive el cálculo (nombres).**
> - (a) **Recomendada:** una función pura, como `cuota-credito.ts`: `calcularSaldoDeuda(deuda, hoy)` en `src/deudas/saldo-deuda.ts`, donde `deuda` es `{ tipoInteres, valorInteres, prestamos: { monto, fecha: Date }[], abonos: { monto, fecha: Date }[] }` y `hoy` es `YYYY-MM-DD`; devuelve `{ prestado, intereses, abonado, saldo }`. El día de cada `fecha` es el de UTC y el orden de los arreglos no importa. `DeudasService` la usa al listar; el método `calcularSaldo(deudaId)` de `CLAUDE.md` se agrega en 6.2.1, cuando alguien lo necesite.
> - (b) Crear ya `DeudasService.calcularSaldo(usuarioId, deudaId, hoy)`: un método sin quién lo llame. Sería necesario si se elige D1 (b).

### Contrato (aprobado, D1)

`GET /deudas`, con header opcional `X-Zona-Horaria`. Ejemplo del 10 de abril de 2026 (caso M1). `POST /deudas/prestamos` y el `DELETE` no cambian.

```json
{
  "totalAdeudado": 1570000,
  "items": [
    {
      "id": "…", "acreedor": "Juan Pérez", "tipoInteres": "TASA", "valorInteres": 0.02, "saldada": false, "creadaEn": "…",
      "prestado": 1500000,
      "intereses": 70000,
      "abonado": 0,
      "saldo": 1570000,
      "prestamos": [{ "id": "…", "monto": 500000, "fecha": "2026-02-25", "descripcion": "Préstamo recibido", "creadaEn": "…" }]
    }
  ]
}
```

(El ejemplo muestra solo uno de los dos préstamos.) Los abonos no se listan (6.2.1). No hay errores nuevos: solo el `400` de zona horaria inválida, que ya sale con `code` `VALIDACION` y `action`.

### Casos de referencia

Cifras en pesos, calculadas a mano; se comparan con `toBeCloseTo(valor, 6)`. `TASA` es 0,02 salvo que se indique. Las fechas sin año son de 2026. «—» = no depende de ninguna decisión (fuera de D13, los nombres).

| Caso | Interés | Préstamos | Abonos | Hoy | Prestado | Intereses | Abonado | Saldo | Depende de |
|---|---|---|---|---|---|---|---|---|---|
| S1 | sin interés | 500.000 el 10-ene | — | 27-nov | 500.000 | 0 | 0 | 500.000 | — |
| S2 | sin interés | 500.000 el 10-ene; 200.000 el 25-feb | 150.000 el 10-mar | 27-nov | 700.000 | 0 | 150.000 | 550.000 | — |
| F1 | fijo 150.000 | 1.000.000 el 27-nov | — | 27-nov | 1.000.000 | 150.000 | 0 | 1.150.000 | D12 |
| F2 | fijo 150.000 | 1.000.000 el 10-ene; 500.000 el 25-feb | 400.000 el 10-mar | 27-nov | 1.500.000 | 150.000 | 400.000 | 1.250.000 | — |
| F3 | fijo 150.000,50 | 1.254.700,55 el 10-ene | — | 27-nov | 1.254.700,55 | 150.000,50 | 0 | 1.404.701,05 | — |
| T1 | tasa | 1.000.000 el 10-ene | — | 10-ene | 1.000.000 | 0 | 0 | 1.000.000 | D3 |
| T2 | tasa | igual | — | 9-feb | 1.000.000 | 0 | 0 | 1.000.000 | D3 |
| T3 | tasa | igual | — | 10-feb | 1.000.000 | 20.000 | 0 | 1.020.000 | D3 |
| T4 | tasa | igual | — | 10-abr | 1.000.000 | 60.000 | 0 | 1.060.000 | D3 |
| T5 | tasa | igual | — | 10-ene-2027 | 1.000.000 | 240.000 | 0 | 1.240.000 | D3 (compuesto daría 1.268.241,79) |
| T6 | tasa | 1.254.700 el 15-ene | — | 15-ene-2027 | 1.254.700 | 301.128 | 0 | 1.555.828 | D3 |
| T7 | tasa 0,015 | 333.333 el 15-ene | — | 15-abr | 333.333 | 14.999,985 | 0 | 348.332,985 | D3 (sin redondear) |
| C1 | tasa | 1.000.000 el 31-ene | — | 27-feb / 28-feb | 1.000.000 | 0 / 20.000 | 0 | 1.000.000 / 1.020.000 | D3, D4 |
| C2 | tasa | igual | — | 30-mar / 31-mar / 30-abr | 1.000.000 | 20.000 / 40.000 / 60.000 | 0 | 1.020.000 / 1.040.000 / 1.060.000 | D3, D4 |
| C3 | tasa | 1.000.000 el 31-ene-2028 | — | 28-feb-2028 / 29-feb-2028 | 1.000.000 | 0 / 20.000 | 0 | 1.000.000 / 1.020.000 | D4 (bisiesto) |
| C4 | tasa | 1.000.000 el 28-feb | — | 27-mar / 28-mar | 1.000.000 | 0 / 20.000 | 0 | 1.000.000 / 1.020.000 | D4 |
| C5 | tasa | 1.000.000 el 30-nov | — | 28-feb-2027 | 1.000.000 | 60.000 | 0 | 1.060.000 | D4 (cambio de año) |
| C6 | tasa | 1.000.000 el 29-feb-2028 | — | 28-feb-2029 | 1.000.000 | 240.000 | 0 | 1.240.000 | D4 |
| M1 | tasa | 1.000.000 el 10-ene; 500.000 el 25-feb | — | 10-abr | 1.500.000 | 70.000 | 0 | 1.570.000 | D2, D3 |
| A1 | tasa | 1.000.000 el 10-ene | 520.000 el 10-feb | 10-mar | 1.000.000 | 30.000 | 520.000 | 510.000 | D5, D6, D7 |
| A2 | tasa | igual | igual | 10-ago | 1.000.000 | 80.000 | 520.000 | 560.000 | D5, D6, D7 |
| A3 | tasa | igual | 10.000 el 10-feb | 10-mar | 1.000.000 | 40.000 | 10.000 | 1.030.000 | D5, D6, D7 (el interés sin pagar no genera interés) |
| A4 | tasa | igual | 500.000 el 25-ene | 10-feb | 1.000.000 | 10.000 | 500.000 | 510.000 | D5, D6 |
| A5 | tasa | igual | 1.000.000 el 25-ene | 10-jul | 1.000.000 | 0 | 1.000.000 | 0 | D5, D6 |
| A6 | tasa | igual | 1.020.000 el 10-feb | 10-jul | 1.000.000 | 20.000 | 1.020.000 | 0 | D5, D6, D11 |
| A7 | tasa | 1.000.000 el 10-ene; 500.000 el 25-ene | 500.000 el 28-ene | 10-mar | 1.500.000 | 30.000 | 500.000 | 1.030.000 | D5, D8 |
| A8 | tasa | 1.000.000 el 10-ene; 500.000 el 25-feb | 1.230.000 el 10-abr | 10-may | 1.500.000 | 76.800 | 1.230.000 | 346.800 | D5, D6, D7, D8 |
| E1 | sin interés | 500.000 el 10-ene | 600.000 el 10-feb | 27-nov | 500.000 | 0 | 600.000 | −100.000 | D9 |
| E2 | tasa | 1.000.000 el 10-ene | 1.100.000 el 10-feb | 10-jun | 1.000.000 | 20.000 | 1.100.000 | −80.000 | D5, D6, D9 |
| E3 | tasa | 1.000.000 el 10-ene; 200.000 el 5-mar | 1.100.000 el 10-feb | 5-abr | 1.200.000 | 22.400 | 1.100.000 | 122.400 | D5, D6, D9 |
| V1 | tasa | 1.000.000 el 15-dic | — | 27-nov | 1.000.000 | 0 | 0 | 1.000.000 | D10 |
| V2 | tasa | 1.000.000 el 10-ene | 100.000 el 1-dic | 27-nov | 1.000.000 | 200.000 | 100.000 | 1.100.000 | D10 |

### CA-RF36-15 — Sin intereses

- **Dado** una deuda `SIN_INTERES`
- **Cuando** se calcula su saldo (S1, S2)
- **Entonces** `intereses` es 0 sin importar el tiempo transcurrido y el saldo es el de la tabla

### CA-RF36-16 — Monto fijo

- **Dado** una deuda `MONTO_FIJO`
- **Cuando** se calcula su saldo (F1 a F3)
- **Entonces** `intereses` es el monto fijo una sola vez, sin importar cuántos préstamos haya, el tiempo ni los abonos

> Decisión aprobada: D12.

### CA-RF36-17 — Tasa mensual simple por meses cumplidos

- **Dado** una deuda `TASA`
- **Cuando** se calcula su saldo (T1 a T7)
- **Entonces** cada mes cumplido suma capital × tasa, sin interés sobre intereses y sin redondear

> Decisión aprobada: D3.

### CA-RF36-18 — Fin de mes, bisiestos y cambio de año

- **Dado** préstamos de los días 28 a 31
- **Cuando** se calcula su saldo (C1 a C6)
- **Entonces** el mes se cumple el mismo día del mes siguiente o, si no existe, el último día de ese mes, sin correr el día de los meses posteriores

> Decisión aprobada: D4.

### CA-RF36-19 — Cada préstamo corre desde su fecha

- **Dado** una deuda `TASA` con dos préstamos de fechas distintas
- **Cuando** se calcula su saldo (M1)
- **Entonces** cada monto genera interés desde su propia fecha

> Decisión aprobada: D2.

### CA-RF36-20 — Cómo actúan los abonos sobre el interés

- **Dado** una deuda `TASA` con abonos
- **Cuando** se calcula su saldo (A1 a A8)
- **Entonces** cada abono paga primero los intereses acumulados y luego el capital del préstamo más antiguo; cada mes se cobra sobre el capital pendiente el día en que se cumple (el interés de ese día se suma antes de aplicar el abono)

> Decisión aprobada: D5 a D8.

### CA-RF38-01 — El saldo es prestado más intereses menos abonado (criterio de la EDT)

- **Dado** cada caso de la tabla, y A8 con los arreglos de préstamos y abonos en orden inverso
- **Cuando** se calcula su saldo
- **Entonces** `prestado` es la suma de los préstamos, `abonado` la de los abonos, `saldo` = `prestado` + `intereses` − `abonado`, y el orden en que llegan no cambia nada

> Decisión aprobada: D13.

### CA-RF38-02 — Abonado por encima de lo debido

- **Dado** una deuda con más abonado que prestado más intereses
- **Cuando** se calcula su saldo (E1 a E3)
- **Entonces** el saldo es negativo, no genera interés y el sobrante reduce un préstamo posterior desde su fecha

> Decisión aprobada: D9.

### CA-RF38-03 — Movimientos con fecha futura

- **Dado** un préstamo o un abono con fecha posterior a hoy
- **Cuando** se calcula el saldo (V1, V2)
- **Entonces** cuenta en `prestado` o `abonado`, y el interés solo incluye los meses cumplidos hasta hoy

> Decisión aprobada: D10.

### CA-RF38-04 — `GET /deudas` trae las cifras de cada deuda

- **Dado** A con tres deudas, consultadas el 10 de abril de 2026: «Ana» (los préstamos de M1), «Pedro» (los préstamos y el abono de S2) y «Zoe» (los de E2, marcada `saldada`)
- **Cuando** consulta `GET /deudas`
- **Entonces** responde `200` con `totalAdeudado` e `items`; cada deuda tiene las propiedades de antes más `prestado`, `intereses`, `abonado` y `saldo`: Ana 1.500.000 / 70.000 / 0 / 1.570.000, Pedro 700.000 / 0 / 150.000 / 550.000 y Zoe 1.000.000 / 20.000 / 1.100.000 / −80.000. El cálculo no escribe nada en la base (ni cambia `saldada`)

> Decisión aprobada: D1, D9 y D11.

### CA-RF38-05 — Total adeudado

- **Dado** las tres deudas de CA-RF38-04, y aparte un usuario sin deudas
- **Cuando** consulta `GET /deudas`
- **Entonces** `totalAdeudado` es 2.120.000 (suma de los saldos positivos, sin restar el de Zoe); sin deudas la respuesta es `{ "totalAdeudado": 0, "items": [] }`

> Decisión aprobada: D1 y D9.

### CA-RF38-06 — Solo cuentan las transacciones propias de cada deuda

- **Dado** una deuda de A con un préstamo y un abono; además un avance en efectivo de A sin `deudaId`, otra deuda de A, y una transacción de B que (sembrada así en la base) apunta a la primera deuda de A; B tiene su propia deuda
- **Cuando** A consulta `GET /deudas`
- **Entonces** las cifras de la primera deuda salen solo de su préstamo y su abono, `totalAdeudado` suma solo las dos deudas de A y nada de B aparece

### CA-RF38-07 — «Hoy» es el día del cliente

- **Dado** el préstamo de T1 y el instante 2026-02-10T03:00:00Z
- **Cuando** se consulta `GET /deudas` sin header, con `X-Zona-Horaria: America/Bogota` y con `Zona/Invalida`
- **Entonces** sin header `intereses` es 20.000; en Bogotá es 0; la zona inválida responde `400` (`code` `VALIDACION`)

> Decisión aprobada: D10.

### CA-RF38-08 — Documentación

- **Dado** la documentación Swagger
- **Cuando** se genera
- **Entonces** `GET /deudas` documenta el header `X-Zona-Horaria`, la respuesta `400`, y `totalAdeudado`, `prestado`, `intereses`, `abonado` y `saldo` con descripción y ejemplo

> Decisión aprobada: D1.

### Nota para 6.2.1

El saldo no se redondea, así que un abono de la cifra mostrada (al peso) puede dejar centavos: 6.2.1 debe decidir desde qué saldo se considera saldada, si se permite abonar de más y cuándo se reabre.

## Índice de criterios del paquete 6.1.3

- **RF-36:** CA-RF36-15 a CA-RF36-20.
- **RF-38:** CA-RF38-01 a CA-RF38-08.
- **Total:** 14 criterios.

---

## Corrección del 6.1.2 — Deshacer una deuda nueva no deja préstamos huérfanos (RF-34, RF-35)

Estado: Aprobado por el desarrollador el 2026-11-28 (opción A en todas las decisiones)

### El fallo

Llegan casi a la vez dos préstamos de un acreedor sin deuda. El primero crea la deuda; el segundo la encuentra y guarda su préstamo (`201`). Si falla el guardado del primero, su deshecha borra la deuda y el préstamo del segundo queda apuntando a una deuda que no existe.

**Regla:** la deuda recién creada solo se deshace si no quedó ningún préstamo de ella, sea cual sea el orden en que se crucen las dos peticiones. El caso de un único préstamo que falla ya lo cubre CA-RF34-32, que no cambia (como CA-RF34-35 y CA-RF35-05).

### Decisiones aprobadas por el desarrollador (2026-11-28)

> Decisión aprobada: **D1 — con qué datos queda la deuda que sobrevive.** (A) **Recomendada:** conserva el `acreedor` y el interés con que se creó, aunque esa petición haya fallado; la respuesta del segundo préstamo los muestra. (B) Reescribirla con los datos del segundo: una escritura más que también puede fallar.

> Decisión aprobada: **D2 — si el fallo ocurre antes de que el segundo guarde.** (A) **Recomendada:** no se fija si el segundo conserva la deuda que había encontrado o termina en una nueva (`deudaCreada`, `deuda.id`, y con ello el nombre o el interés, pueden salir de cualquiera de las dos peticiones); solo que responde `201` y su deuda existe. (B) Exigir uno de los dos resultados: ata las pruebas a cómo se resuelva el cruce.

> Decisión aprobada: **D3 — alcance de la garantía.** (A) **Recomendada:** con una sola instancia del servidor, como CA-RF34-35 (hoy Render corre una). (B) También con varias instancias o cortes entre las dos escrituras: exige transacciones de MongoDB, que es otro paquete.

Datos: usuario A sin deudas. **Primero:** `{ "acreedor": "Juan Pérez", "monto": 500000, "fecha": "2026-11-10" }`. **Segundo:** `{ "acreedor": "juan pérez", "monto": 200000, "fecha": "2026-11-11" }`.

### CA-RF34-36 — Falla el primero después de que el segundo guardó: la deuda se queda

- **Dado** el primero con `TASA` `0,02`, el segundo sin indicar interés, y que el segundo encuentra la deuda creada por el primero y guarda su préstamo antes de que falle el guardado del primero
- **Cuando** terminan las dos peticiones y A consulta `GET /deudas`
- **Entonces** el primero responde `500` y el segundo `201` con `deudaCreada` `false`; queda una sola deuda («Juan Pérez», `TASA` `0,02`) con un solo préstamo, el de 200000 (`prestado` 200000), y su `deudaId` es el de esa deuda

> Decisión D1.

### CA-RF34-37 — Falla el primero antes de que el segundo guarde: el segundo no queda huérfano

- **Dado** que el segundo ya encontró la deuda creada por el primero, y el guardado del primero falla antes de que el segundo guarde el suyo (ninguno indica interés)
- **Cuando** terminan las dos peticiones
- **Entonces** el primero responde `500` y el segundo `201`; hay exactamente una deuda de ese acreedor, es la `deuda.id` de la respuesta, y exactamente una transacción, la del segundo, con ese `deudaId`

> Decisión D2.

### CA-RF34-38 — Si fallan los dos, no queda nada

- **Dado** los dos préstamos cruzados como en CA-RF34-36 o CA-RF34-37 (el segundo encuentra la deuda del primero), y que fallan los dos guardados, en cualquier orden
- **Cuando** terminan las dos peticiones, y A registra después el primero sin fallos
- **Entonces** las dos responden `500` y no queda ninguna deuda ni transacción; el registro posterior responde `201` con `deudaCreada` `true`

### Índice de criterios de la corrección

- **RF-34:** CA-RF34-36 a CA-RF34-38. Total: 3 criterios.

---

## Paquete 6.2.1 — Registro de abonos a deudas (RF-37, RF-38)

Estado: **Aprobado** por el desarrollador el 2026-12-04, con la opción recomendada en D1 a D12 (incluidos los cambios a CA-RF34-29, CA-ERR-04, CA-ERR-11 y CA-ERR-12).

### Alcance

Entregable de la EDT: «Endpoint de abonos». Criterio de CU-20: «El abono reduce el saldo y afecta el balance del mes, sin aparecer como consumo por categoría».

Entra: registrar un abono a una deuda propia (egreso `ABONO_DEUDA` con `deudaId`), marcar la deuda `saldada` cuando el abono deja el saldo en cero (CU-20 3a), listar los abonos de una deuda (Figma «Historial de abonos»), deshacer un abono mal registrado y los errores nuevos con su `code` y `action`.

No entra: el cálculo de intereses y saldo (ya está en 6.1.3: se reutiliza `calcularSaldoDeuda`, sin reglas nuevas), editar un abono (no hay `PATCH`; se elimina y se registra de nuevo, como los préstamos y los pagos de tarjeta), abonar a un préstamo suelto dentro de la deuda (el abono es de la **deuda**: CU-20 dice «el usuario abre una deuda»; RF-37 habla de «un préstamo» en el sentido de la deuda con esa persona), el método `DeudasService.calcularSaldo` de `CLAUDE.md` (nadie lo necesita todavía) y pantallas.

### Fuentes

- RF-37: «registrar abonos a un préstamo como egresos asociados a él». RF-38: ver por deuda lo prestado, intereses, lo abonado y el saldo, y el total adeudado.
- CU-20 (valor y fecha; el sistema recalcula el saldo; 3a: si queda en cero, se marca saldada) y su postcondición. CU-21.
- ADR-014: el abono es una transacción `EGRESO` con `clasificacionFlujo` `ABONO_DEUDA` y `deudaId`; cuenta en el balance del mes (resta) y se excluye del gasto por categoría; la deuda no guarda lo abonado. El reporte del periodo ya lo separa en `abonosDeuda` (no es `egresos` propio).
- 6.1.3: D5 a D8 (el abono paga primero los intereses y luego el capital del préstamo más antiguo; el interés de un mes se cobra sobre el capital pendiente), D9 (saldo negativo si se abonó de más, «aunque 6.2.1 rechace abonar de más»), D10 («hoy» según `X-Zona-Horaria`; todo lo registrado cuenta, aunque su fecha sea futura) y la «Nota para 6.2.1» (los saldos no se redondean: hay que fijar desde qué saldo se considera saldada).
- 6.1.2: D2 (no hay edición, solo borrar y registrar de nuevo; «6.2.1 debe decidir qué pasa si al borrar un préstamo lo abonado supera lo prestado»), D3 (`metodoPago` fijado por el servidor en `EFECTIVO`), D6 (una deuda saldada no recibe préstamos), D8 (`fecha` obligatoria), índice único parcial `{ usuarioId, acreedor }` con `saldada: false` (CA-RF34-10).
- Convenciones del repo: `@Idempotente()`, errores con `code` y `action` (`conCodigo`; `contratos/errores.md`), 404 sin distinguir datos ajenos, contrato estricto (campo desconocido → `400`), las escrituras sobre una deuda pasan por la fila por deuda de `DeudasService`, Swagger detallado (`CLAUDE.md` §7).

### Ambigüedades del RF y lo que se supone

- RF-37 no dice si el abono puede superar el saldo, ni desde qué saldo se marca `saldada` (CU-20 3a dice «en cero» y el saldo no se redondea), ni si se pueden borrar abonos. Son D1, D2, D4 y D5.
- RF-37 no pide método de pago, pero `transacciones.metodoPago` es obligatorio (D3).
- CU-20 pide «valor y fecha»; los demás campos (`descripcion`) son una decisión de forma, igual que en los préstamos.
- «Egresos asociados a él»: se interpreta como egreso `ABONO_DEUDA` con el `deudaId` de la deuda, sin vínculo con un préstamo en particular.
- No hay RF para listar abonos; lo pide el front (Figma «Historial de abonos») y RF-38 («lo abonado») lo respalda (D11).

### Decisiones aprobadas (D1 a D12)

Cada una trae la opción recomendada y las alternativas. **Las cifras del cálculo del interés no están contrastadas con la hoja de cálculo del promotor** (ver D8); lo mismo vale para todo el paquete 6.1.3.

> **D1 — Desde qué saldo se considera saldada la deuda (y cuánto se puede pasar un abono).** Los saldos no se redondean (T7 da 348.332,985) y un abono tiene como mucho 2 decimales, así que el saldo casi nunca llega a 0 exacto y quien paga «la cifra que ve en pantalla» deja centavos.
> - (a) Exacto: saldada solo si el saldo es ≤ 0. Pagar el valor mostrado (348.333) dejaría la deuda abierta con 0,015 pendientes y pagar 348.332,99 la dejaría en −0,005; la deuda se volvería casi imposible de saldar.
> - (b) **Recomendada:** tolerancia de **medio peso**, lo que la pantalla muestra como $0 al redondear al peso. Tras el abono, el saldo restante `s`: si `−0,5 < s < 0,5`, la deuda queda saldada (aunque `saldo` siga siendo 0,495 en la respuesta: no se redondea ni se ajusta el abono); si `s ≥ 0,5`, sigue activa; si `s ≤ −0,5`, el abono se rechaza (D2). Es la misma tolerancia para saldar y para pasarse. Fronteras de las pruebas, con el saldo de T7 (348.332,985): abono 348.332,48 → 0,505 (activa); 348.332,49 → 0,495 (saldada); 348.333,48 → −0,495 (saldada, aceptado); 348.333,49 → −0,505 (rechazado).
> - (c) Tolerancia de un centavo: no cubre el redondeo al peso y obliga a digitar decimales.

> **D2 — ¿Puede un abono superar el saldo? ¿Y abonar a una deuda ya saldada?**
> - (a) **Recomendada:** no. Si el abono dejaría el saldo en `−0,5` o menos: `409` con código nuevo `ABONO_EXCEDE_SALDO` (action: «Abona como máximo el saldo pendiente»). Si la deuda ya está saldada (`saldada` `true`) o su saldo actual es menor que 0,5: `409` con código nuevo `DEUDA_SALDADA` (action: «Esta deuda ya está saldada: no necesita más abonos»). El orden es: validar el cuerpo (`400`), la deuda (`404`), saldada (`409`), exceso (`409`). 6.1.3 ya partió de que «6.2.1 rechace abonar de más»; el saldo negativo queda como situación defensiva (D9 de 6.1.3), no como camino normal.
> - (b) Permitirlo: saldo negativo («a favor»), `saldada` `true`. Cero código de rechazo, pero un dedo de más en el teclado se guarda en silencio y el abono sobrante falsea el balance.
> - (c) Recortar el abono al saldo: el balance no coincide con lo que el usuario digitó. Descartada.
>
> **Cambio por propuesta A (2026-12-06), paquete 6.2.4 (el detalle está en D1 de 6.2.4):** de D1 (b) y D2 (a) cambia solo la frontera inferior. El abono se rechaza con `ABONO_EXCEDE_SALDO` únicamente si el saldo resultante es **menor que −0,5** (estrictamente); con exactamente −0,5 se acepta y la deuda queda saldada. Donde arriba dice «`s ≤ −0,5` se rechaza» o «−0,5 o menos», léase «`s < −0,5`». Lo demás no cambia (`−0,5 < s < 0,5` o `s = −0,5` saldada; `s ≥ 0,5` activa; abonar con saldo menor que 0,5 es `DEUDA_SALDADA`).

> **D3 — `metodoPago` del abono.** Es obligatorio en `transacciones` y RF-37 no lo pide.
> - (a) **Recomendada:** el servidor guarda `EFECTIVO` y no se acepta en el cuerpo (`400`), igual que en los préstamos (D3 de 6.1.2). Ningún total depende de él.
> - (b) Opcional en el cuerpo (`EFECTIVO`, `DEBITO`, `TRANSFERENCIA`), por defecto `TRANSFERENCIA` como los pagos de tarjeta. Se puede agregar después sin romper a nadie.
> - (c) Obligatorio en el cuerpo: un campo más para personas sin conocimientos contables.

> **D4 — ¿Se pueden eliminar abonos, y qué pasa con `saldada`?** Ningún RF lo pide; el front dijo «si aplica». Sin esto, un abono con monto, fecha o deuda equivocados falsea el balance y el saldo para siempre.
> - (a) **Recomendada:** sí, `DELETE /deudas/:deudaId/abonos/:abonoId` (`204`). El saldo sube de nuevo. Si la deuda estaba `saldada` y tras borrar el saldo es `≥ 0,5`, **se reabre** (`saldada` `false`). Si al reabrirla ya existe otra deuda activa del mismo acreedor (se creó después de saldar esta, 6.1.2 D6), el índice único lo impide: `409` con código nuevo `DEUDA_ACTIVA_EXISTENTE` (action: «Ya tienes otra deuda activa con esa persona: salda o elimina primero esa deuda») y no se borra nada. Resuelve lo que 6.1.1 dejó para 6.2.1.
> - (b) Sí, pero una deuda saldada es historial inmutable: borrar un abono de una saldada responde `409 DEUDA_SALDADA`. Evita el caso del índice; no deja corregir el abono que la saldó (por ejemplo, registrado en la deuda equivocada).
> - (c) No se eliminan: nadie lo pide y el balance quedaría con errores sin arreglo.

> **D5 — ¿Se puede eliminar un préstamo de una deuda con abonos?** Hoy (6.1.2) solo se bloquea el **único** préstamo de una deuda con abonos; borrar otro puede dejar lo abonado por encima de lo prestado (saldo negativo, D9 de 6.1.3) o dejar una deuda activa con saldo 0 que ya no admite abonos (D2).
> - (a) **Recomendada:** bloquear **cualquier** préstamo de una deuda con abonos (`409 DEUDA_CON_ABONOS`): primero se eliminan los abonos (D4). Así nunca se llega a saldos negativos desde la API y `saldada` solo cambia al abonar o al borrar un abono. Cuesta un paso más al corregir un préstamo de una deuda con abonos. Cambia el texto de un criterio aprobado: CA-RF34-29 y la fila de `DEUDA_CON_ABONOS` en CA-ERR-04 (el mensaje deja de decir «el único préstamo»; ver CA-RF34-39).
> - (b) Dejar 6.1.2 como está y recalcular `saldada` al borrar un préstamo que no es el único: más lógica y casos (saldo negativo, reapertura) para evitar un paso en un caso raro.

> **D6 — `action` de `DEUDA_CON_ABONOS` y de los códigos nuevos.**
> - (a) **Recomendada:** `DEUDA_CON_ABONOS`: «Elimina primero sus abonos» (como `TARJETA_CON_PAGOS`: «Elimina primero sus pagos»); cambia CA-ERR-04 (D2 de 8.3.8 la dejó sin `action` «hasta 6.2»). Los códigos nuevos con `conCodigo` y su `action`: `ABONO_NO_ENCONTRADO` (404; «Actualiza la lista: puede que ya se haya eliminado»), `ABONO_EXCEDE_SALDO` (409), `DEUDA_SALDADA` (409), `DEUDA_ACTIVA_EXISTENTE` (409), con los textos de D2 y D4. Se agregan al catálogo, a `contratos/errores.md` y a la descripción de `swagger.ts`.
> - (b) Dejar `DEUDA_CON_ABONOS` sin `action`: el front muestra solo `message`.

> **D7 — Datos de otro usuario y ids que no corresponden.**
> - (a) **Recomendada:** como en préstamos: deuda ajena o inexistente → `404` `DEUDA_NO_ENCONTRADA` («Deuda no encontrada»), nunca `403`; en el `DELETE`, un id que no sea un abono de esa deuda (abono de otra deuda o de otro usuario, un préstamo, un egreso ordinario, ya eliminado) → `404` `ABONO_NO_ENCONTRADO` («Abono no encontrado»); ids mal formados → `400`.
> - (b) Un solo código `404`: pierde la diferencia que el front usa para recargar la lista correcta.

> **D8 — Regla de cálculo con interés.** (a) **Recomendada:** ninguna regla nueva. El saldo que se usa para saldar y para rechazar excesos es el de `calcularSaldoDeuda` de 6.1.3 (D5 a D8: el abono paga primero intereses y luego el capital del préstamo más antiguo; mes cumplido sobre el capital pendiente; el interés del día en que se cumple el mes se suma antes del abono; todo lo registrado cuenta, aunque su fecha sea futura), con «hoy» según `X-Zona-Horaria`. Los criterios reutilizan los casos A1, A2 y T7 de 6.1.3 de punta a punta. **Esas cifras siguen sin contrastarse con la hoja de cálculo del promotor** (el artículo 1653 del Código Civil colombiano citado en D7 de 6.1.3 tampoco está en `../docs`): si la hoja da otro valor, cambia 6.1.3 y no este paquete. (b) Esperar a contrastar la hoja antes de aprobar este paquete.

> **D9 — Rutas y forma de la respuesta.**
> - (a) **Recomendada:** abonos **anidados** en su deuda, como los pagos de tarjeta: `POST /deudas/:deudaId/abonos` (`@Idempotente()`, `201`), `GET /deudas/:deudaId/abonos` (`200`), `DELETE /deudas/:deudaId/abonos/:abonoId` (`204`). Cuerpo del `POST`: `{ monto, fecha, descripcion? }` (`monto` y no `valor`, como los préstamos). Respuesta del `POST`: `{ abono, deuda }`, donde `deuda` trae lo mismo que un elemento de `GET /deudas` sin `prestamos` (con `saldada`, `abonado`, `saldo` ya actualizados), para que la pantalla muestre el saldo nuevo sin otra llamada. `POST` y `DELETE` aceptan `X-Zona-Horaria` (deciden el «hoy» del saldo y de `saldada`).
> - (b) `POST /deudas/abonos` con `deudaId` en el cuerpo, como `POST /deudas/prestamos` con `acreedor`: el id en el cuerpo se puede falsificar y el listado queda sin ruta natural.
> - (c) Respuesta del `POST` solo con `abono`: el front debe pedir `GET /deudas` para ver el saldo.

> **D10 — `fecha` del abono.**
> - (a) **Recomendada:** obligatoria (`YYYY-MM-DD`, día real; pasada o futura), como los préstamos (D8 de 6.1.2) y como CU-20 («valor y fecha»). No se valida contra la fecha de los préstamos: un abono anterior al primer préstamo se acepta y el cálculo de 6.1.3 ya lo trata (reduce un préstamo posterior desde su fecha). Una fecha futura cuenta en lo abonado (D10 de 6.1.3).
> - (b) Opcional, por defecto hoy según `X-Zona-Horaria`, como los pagos de tarjeta. El front lo puede pedir por comodidad; se agrega después sin romper a nadie.
> - (c) No permitir fechas anteriores al primer préstamo ni futuras: un `400` más, sin fuente en los RF.

> **D11 — Dónde se listan los abonos.**
> - (a) **Recomendada:** endpoint propio `GET /deudas/:deudaId/abonos`, `{ "items": [ … ] }` con `id`, `monto`, `fecha`, `descripcion` y `creadaEn`, del más reciente al más antiguo (por `fecha`, luego creación). `GET /deudas` no cambia (6.1.3 dijo «los abonos no se listan»), así no crece con cada abono.
> - (b) Un arreglo `abonos` dentro de cada deuda de `GET /deudas`: una sola llamada para el front, pero la lista de deudas carga todos los abonos de todas las deudas.

> **D12 — Si falla la segunda escritura.** Registrar el abono son dos escrituras cuando lo salda (la transacción y `saldada`); borrarlo, dos cuando reabre la deuda.
> - (a) **Recomendada:** compensación, como los préstamos: si falla la segunda, se deshace la primera y se responde `500`, de modo que el estado y la respuesta coinciden y la clave de idempotencia se libera para reintentar. Límite conocido: un corte del proceso entre las dos deja el estado a medias (transacciones de MongoDB serían otro paquete).
> - (b) Dar el abono por registrado y responder `201` con `saldada` desactualizada: lo hace el pago de tarjeta con `comparacion: null`, pero aquí el dato incompleto es el estado de la deuda, que el cálculo no corrige.

### Contrato propuesto (con D9 (a))

Todas las rutas requieren sesión (JWT).

| Acción | Ruta | Éxito | Errores |
|---|---|---|---|
| Registrar abono | `POST /deudas/:deudaId/abonos` (`@Idempotente()`, `X-Zona-Horaria` opcional) | `201` | 400, 401, 404, 409, 422, 500 |
| Listar abonos | `GET /deudas/:deudaId/abonos` | `200` | 400, 401, 404, 500 |
| Eliminar abono | `DELETE /deudas/:deudaId/abonos/:abonoId` (`X-Zona-Horaria` opcional) | `204` | 400, 401, 404, 409, 500 |

Cuerpo de `POST`:

| Campo | Obligatorio | Reglas |
|---|---|---|
| `monto` | sí | número mayor que 0, máximo 2 decimales, hasta 999999999999 |
| `fecha` | sí (D10) | `YYYY-MM-DD`, día real; pasada o futura |
| `descripcion` | no | texto recortado, 1 a 200; sin ella «Abono a deuda» |

Respuesta `201`:

```json
{
  "abono": { "id": "…", "monto": 100000, "fecha": "2026-11-15", "descripcion": "Abono a deuda", "creadaEn": "2026-11-27T15:00:00.000Z" },
  "deuda": {
    "id": "…", "acreedor": "Juan Pérez", "tipoInteres": "SIN_INTERES", "valorInteres": 0, "saldada": false, "creadaEn": "…",
    "prestado": 500000, "intereses": 0, "abonado": 100000, "saldo": 400000
  }
}
```

`abono.id` es el id de su transacción. Respuesta `200` del listado: `{ "items": [ { "id", "monto", "fecha", "descripcion", "creadaEn" } ] }`; sin abonos, `{ "items": [] }`.

Errores nuevos (con `code` y `action`, D6): `404` `ABONO_NO_ENCONTRADO` «Abono no encontrado»; `409` `ABONO_EXCEDE_SALDO`, `DEUDA_SALDADA`, `DEUDA_ACTIVA_EXISTENTE`. `DEUDA_CON_ABONOS` gana `action`. Los mensajes `400` son un arreglo y empiezan por el nombre del campo.

Textos exactos (fijados al escribir las pruebas; los criterios no los daban): `ABONO_NO_ENCONTRADO` «Abono no encontrado»; `ABONO_EXCEDE_SALDO` «El abono supera el saldo de la deuda»; `DEUDA_SALDADA` «La deuda ya está saldada»; `DEUDA_ACTIVA_EXISTENTE` «Ya tienes otra deuda activa con esa persona: no se puede reabrir esta»; `DEUDA_CON_ABONOS` «No puedes eliminar un préstamo de una deuda con abonos» (antes «…el único préstamo…»). Las `action` son las de D2, D4 y D6.

### Escenario base

Usuario A con sesión. **Deuda base:** «Juan Pérez», `SIN_INTERES`, con un préstamo de $500.000 del 2026-11-10 (registrado por `POST /deudas/prestamos`). **Abono base:** `{ "monto": 100000, "fecha": "2026-11-15" }`. «Hoy» es el 2026-11-27 (reloj fijo, sin `X-Zona-Horaria`, es decir UTC). El saldo base es 500.000. «No se guarda nada» significa ni transacciones nuevas ni cambios en las existentes ni en la deuda (incluido `saldada`).

---

## RF-37 — Registrar abonos a una deuda

### CA-RF37-01 — Un abono válido se registra y devuelve el saldo nuevo

- **Dado** el escenario base
- **Cuando** A envía el abono base a `POST /deudas/<deuda>/abonos`
- **Entonces** responde `201` con exactamente las propiedades `abono` y `deuda` del contrato: `abono` con `monto` 100000, `fecha` `2026-11-15`, `descripcion` «Abono a deuda»; `deuda` con la misma `id`, «Juan Pérez», `saldada` `false`, `prestado` 500000, `intereses` 0, `abonado` 100000 y `saldo` 400000

> Decisiones D3, D9 y D10.

### CA-RF37-02 — El abono se guarda como egreso `ABONO_DEUDA` asociado a la deuda

- **Dado** el abono base registrado
- **Cuando** se lee la colección de transacciones
- **Entonces** además del préstamo hay exactamente una transacción de abono, de A, con `tipo` `EGRESO`, `clasificacionFlujo` `ABONO_DEUDA`, `monto` 100000, `fecha` 2026-11-15T00:00:00.000Z, `metodoPago` `EFECTIVO`, `categoriaId` `null`, `tarjetaId` `null`, `deudaId` el de la deuda y su `_id` es `abono.id`

> Decisión D3.

### CA-RF37-03 — Afecta el balance del mes sin ser egreso propio ni gasto por categoría

- **Dado** en noviembre de 2026 un ingreso ordinario de $3.000.000 y un egreso ordinario de $500.000, y la deuda base
- **Cuando** A registra el abono base y consulta `GET /reportes/periodo?mes=2026-11` y `GET /reportes/categorias?mes=2026-11` antes y después
- **Entonces** `abonosDeuda` pasa de 0 a 100.000, `balance` de 2.500.000 a 2.400.000 y `dineroDisponible` baja también 100.000; `ingresos`, `egresos` y `dineroRecibido` no cambian; el reporte por categoría no cambia (ni `total` ni categorías)

> Fuente: ADR-014 y CU-20 (postcondición). CA-RF20-05 ya lo exige de abonos sembrados en la base; este lo comprueba con un abono registrado por la API.

### CA-RF37-04 — Con interés, el saldo sale del cálculo de 6.1.3

- **Dado** una deuda de A con `TASA` `0,02` y un préstamo de $1.000.000 del 2026-01-10 (casos A1 y A2)
- **Cuando** A registra un abono de 520000 con fecha `2026-02-10` y «hoy» es 2026-03-10; y luego, con «hoy» 2026-08-10, consulta `GET /deudas`
- **Entonces** la `deuda` del `201` trae `prestado` 1000000, `intereses` 30000, `abonado` 520000 y `saldo` 510000 con `saldada` `false`; y el 10 de agosto `GET /deudas` trae `intereses` 80000 y `saldo` 560000 (se comparan con `toBeCloseTo(valor, 6)`)

> Decisión D8 (cifras de 6.1.3, sin contrastar con la hoja del promotor).

### CA-RF37-05 — Varios abonos reducen el saldo hasta saldarla

- **Dado** el escenario base (saldo 500.000)
- **Cuando** A registra abonos de 100000, 150000 y 250000, en ese orden
- **Entonces** los saldos de las respuestas son 400000, 250000 y 0; `saldada` es `false` en los dos primeros y `true` en el tercero; `GET /deudas` trae `abonado` 500000, `saldo` 0 y `totalAdeudado` 0

> Decisión D1.

### CA-RF37-06 — Un abono que deja el saldo en cero marca la deuda como saldada (CU-20 3a)

- **Dado** el escenario base
- **Cuando** A registra un abono de 500000
- **Entonces** responde `201` con `saldo` 0 y `deuda.saldada` `true`; la deuda guardada tiene `saldada` `true`

### CA-RF37-07 — Tolerancia de medio peso al saldar (el saldo no se redondea)

- **Dado** una deuda de A con `TASA` `0,015` y un préstamo de 333333 del 2026-01-15, «hoy» 2026-04-15 (caso T7: saldo 348.332,985)
- **Cuando** A registra, cada vez sobre esa misma deuda en su estado inicial, un abono de 348332,48; otro de 348332,49; otro de 348333,48; y otro de 348333,49
- **Entonces** el primero responde `201` con `saldada` `false` y `saldo` 0,505; el segundo `201` con `saldada` `true` y `saldo` 0,495; el tercero `201` con `saldada` `true` y `saldo` −0,495; el cuarto `409` con código `ABONO_EXCEDE_SALDO` y no se guarda nada (el `saldo` no se redondea; se compara con `toBeCloseTo(valor, 6)`)

> Decisión D1.

### CA-RF37-08 — Un abono no puede superar el saldo

- **Dado** el escenario base (saldo 500.000)
- **Cuando** A registra un abono de 500001 y uno de 600000
- **Entonces** ambos responden `409` con `code` `ABONO_EXCEDE_SALDO` y `action` «Abona como máximo el saldo pendiente»; no se guarda nada y la deuda sigue activa; un abono de 500000 sí responde `201`

> Decisión D2.

### CA-RF37-09 — Una deuda saldada no recibe abonos

- **Dado** una deuda de A con `saldada` `true` (la del CA-RF37-06 o guardada así en la base)
- **Cuando** A registra un abono de 100 o de 0,01
- **Entonces** responde `409` con `code` `DEUDA_SALDADA` y `action` «Esta deuda ya está saldada: no necesita más abonos»; no se guarda nada

> Decisión D2.

### CA-RF37-10 — Límites del monto

- **Dado** el escenario base, y aparte una deuda con un préstamo de 999999999999
- **Cuando** `monto` es 0,01, 123,45 o 500000; en la segunda deuda 999999999999; y aparte falta, es `null`, 0, −1, 10,001, 1000000000000 o el texto `"100000"`
- **Entonces** los primeros responden `201` y conservan el valor exacto; los demás `400` con `code` `VALIDACION` y un mensaje que empieza por `monto`, y no se guarda nada

### CA-RF37-11 — Fecha del abono

- **Dado** el escenario base
- **Cuando** `fecha` es `2026-11-10`, `2026-11-30` (futura) o `2020-01-31` (anterior al préstamo); y aparte falta, es `null`, `2026-02-30`, `15-11-2026` o `2026-11-15T15:00:00Z`
- **Entonces** las tres primeras responden `201` y se guardan a medianoche UTC de ese día; las demás `400` con un mensaje que empieza por `fecha` y no se guarda nada. Con la futura, el abono cuenta en `abonado` y `saldo` de inmediato (D10 de 6.1.3)

> Decisión D10.

### CA-RF37-12 — Descripción opcional

- **Dado** el escenario base
- **Cuando** `descripcion` es «  Cuota de noviembre  » o de 200 caracteres; y aparte `null`, vacía, solo espacios, un número o de 201
- **Entonces** las dos primeras responden `201` (la primera se guarda «Cuota de noviembre»); las demás `400` con un mensaje que empieza por `descripcion` y no se guarda nada

### CA-RF37-13 — Lo que fija el servidor no se envía, y sin sesión no hay abono

- **Dado** el abono base
- **Cuando** se le agrega `metodoPago`, `tipo`, `clasificacionFlujo`, `categoriaId`, `deudaId`, `usuarioId`, `saldada` o un campo desconocido; y aparte se envía sin sesión o con una inválida
- **Entonces** cada campo de más responde `400` y la falta de sesión `401`; no se guarda nada

> Decisión D3.

### CA-RF37-14 — Solo se abona a las deudas propias

- **Dado** una deuda de B con su préstamo, y la deuda base de A
- **Cuando** A envía el abono base a la deuda de B, a un id de deuda que no existe, y a `abc`
- **Entonces** los dos primeros responden `404` con `code` `DEUDA_NO_ENCONTRADA` y mensaje «Deuda no encontrada» (no `403`); `abc` responde `400`; no se guarda nada y la deuda de B no cambia (ni su `saldada` ni sus cifras)

> Decisión D7.

### CA-RF37-15 — «Hoy» es el día del cliente

- **Dado** una deuda de A con `TASA` `0,02` y un préstamo de 1000000 del 2026-01-10, y el instante 2026-02-10T03:00:00Z
- **Cuando** A registra un abono de 1020000 con fecha `2026-02-10`, sin header y con `X-Zona-Horaria: America/Bogota` (cada vez sobre la deuda en su estado inicial); y con `Zona/Invalida`
- **Entonces** sin header «hoy» es el 10 de febrero: `201` con `intereses` 20000, `saldo` 0 y `saldada` `true`; en Bogotá «hoy» es el 9: el interés es 0 y el abono pasaría del saldo, así que responde `409` `ABONO_EXCEDE_SALDO`; la zona inválida responde `400` con `code` `VALIDACION` y no guarda nada

> Decisiones D8 y D9.

### CA-RF37-16 — El registro no se duplica (idempotencia)

- **Dado** el abono base enviado con una `Idempotency-Key`
- **Cuando** se repite con la misma clave y cuerpo; con la misma clave y otro monto; y, con `IDEMPOTENCIA_OBLIGATORIA=true`, sin header
- **Entonces** la repetición devuelve la misma respuesta con `Idempotent-Replayed: true` y sigue habiendo un solo abono (el saldo es 400.000); otro cuerpo → `422`; sin header → `400`

### CA-RF37-17 — Si falla el guardado no se cambia nada

- **Dado** que guardar la transacción del abono falla
- **Cuando** A registra el abono base
- **Entonces** responde `500` (con `code` `ERROR_INTERNO`) y la deuda y sus transacciones siguen como estaban

### CA-RF37-18 — Si falla marcar la deuda como saldada, el abono no se queda

- **Dado** el escenario base y que actualizar la deuda (marcarla `saldada`) falla
- **Cuando** A registra un abono de 500000
- **Entonces** responde `500`, no queda el abono (la transacción se deshace) y la deuda sigue con `saldada` `false` y su saldo de 500.000

> Decisión D12.

### CA-RF37-19 — Dos abonos a la vez no pasan juntos del saldo

- **Dado** el escenario base (saldo 500.000)
- **Cuando** A envía a la vez dos abonos de 300000 (con claves de idempotencia distintas)
- **Entonces** uno responde `201` y el otro `409` `ABONO_EXCEDE_SALDO`, en cualquier orden de llegada; queda un solo abono y el saldo es 200.000

> Decisión D2 y la fila por deuda de `DeudasService`.

### CA-RF37-20 — Un abono y la eliminación del único préstamo, a la vez

- **Dado** una deuda de A con un solo préstamo y sin abonos
- **Cuando** a la vez se registra un abono y se elimina ese préstamo (en cualquier orden de llegada)
- **Entonces** o bien el abono responde `201` y la eliminación `409` `DEUDA_CON_ABONOS` (quedan deuda, préstamo y abono), o bien la eliminación responde `204` y el abono `404` `DEUDA_NO_ENCONTRADA` (no queda nada); nunca queda un abono sin deuda

### CA-RF37-21 — El abono no se toca desde `/transacciones`

- **Dado** el abono base registrado
- **Cuando** A lista `GET /transacciones` y luego intenta `PATCH` y `DELETE` sobre `/transacciones/<abono.id>`
- **Entonces** el listado lo trae con `clasificacionFlujo` `ABONO_DEUDA` y `tipo` `EGRESO`; ambos responden `409` con `code` `TRANSACCION_DE_OTRO_MODULO` y nada cambia

### CA-RF37-22 — Eliminar un abono

- **Dado** la deuda base con el abono base registrado
- **Cuando** A llama `DELETE /deudas/:deudaId/abonos/:abonoId`, y repite la petición
- **Entonces** la primera responde `204` y no queda la transacción del abono; `GET /deudas` vuelve a `abonado` 0 y `saldo` 500000, y el `abonosDeuda` y el `balance` de noviembre vuelven a su valor anterior; la repetición responde `404` con `code` `ABONO_NO_ENCONTRADO`

> Decisión D4.

### CA-RF37-23 — Eliminar el abono que saldó la deuda la reabre

- **Dado** una deuda saldada por un abono de 500000 (CA-RF37-06), y otra deuda con dos abonos que la dejan saldada (uno de 499999,99 y otro de 0,01)
- **Cuando** A elimina el abono de 500000 de la primera, y el de 0,01 de la segunda
- **Entonces** la primera responde `204`, queda `saldada` `false` y con `saldo` 500000; la segunda responde `204` y **sigue** `saldada` `true` (su saldo restante, 0,01, es menor que 0,5)

> Decisiones D1 y D4.

### CA-RF37-24 — No se reabre una deuda si ya hay otra activa con esa persona

- **Dado** una deuda saldada de A con «Juan Pérez» (con su abono) y, después, otra deuda activa de A con «juan pérez» (6.1.2 D6)
- **Cuando** A elimina el abono de la saldada
- **Entonces** responde `409` con `code` `DEUDA_ACTIVA_EXISTENTE` y `action` «Ya tienes otra deuda activa con esa persona: salda o elimina primero esa deuda»; el abono sigue y la saldada sigue `saldada`

> Decisión D4.

### CA-RF37-25 — Eliminar: datos ajenos, inexistentes o inválidos

- **Dado** una deuda de A con un préstamo y un abono, otra deuda de A con préstamo y abono, un egreso ordinario de A y una deuda de B con su préstamo y su abono
- **Cuando** A intenta eliminar: el abono de B en la deuda de B; el abono de B bajo una deuda de A; en una deuda inexistente; bajo la primera deuda el abono de la segunda; el id de un préstamo; el id del egreso ordinario; con ids `abc`; y se intenta sin sesión
- **Entonces** deuda ajena o inexistente → `404` `DEUDA_NO_ENCONTRADA`; lo que no es un abono de esa deuda → `404` `ABONO_NO_ENCONTRADO` «Abono no encontrado»; ids inválidos → `400`; sin sesión → `401`. No se borra nada

> Decisión D7.

### CA-RF37-26 — Si falla reabrir la deuda, el abono no se pierde

- **Dado** una deuda saldada por su abono y que actualizar la deuda (reabrirla) falla
- **Cuando** A elimina ese abono
- **Entonces** responde `500` y el abono y la deuda (`saldada` `true`) siguen como estaban

> Decisión D12.

### CA-RF37-27 — Los endpoints quedan documentados

- **Dado** la documentación Swagger
- **Cuando** se genera y la revisa `src/common/swagger.spec.ts`
- **Entonces** los tres endpoints cumplen las reglas de la sección 7 de `CLAUDE.md`: etiqueta `deudas`, resumen, descripción detallada (cómo se calcula el saldo, la tolerancia de saldada, los efectos en el balance y que no hay edición), respuestas de éxito y de error (incluidos `404` y `409` con los códigos nuevos), ejemplos en cada campo, header `Idempotency-Key` en el `POST` y `X-Zona-Horaria` en el `POST` y el `DELETE`

### CA-RF37-28 — Los códigos nuevos y la `action` de `DEUDA_CON_ABONOS`

- **Dado** el catálogo de errores
- **Cuando** se provoca cada uno de estos errores
- **Entonces** la respuesta trae `code` y `action` así: `ABONO_NO_ENCONTRADO` (404; «Actualiza la lista: puede que ya se haya eliminado»), `ABONO_EXCEDE_SALDO` (409), `DEUDA_SALDADA` (409), `DEUDA_ACTIVA_EXISTENTE` (409) con los textos de D2 y D4, y `DEUDA_CON_ABONOS` con «Elimina primero sus abonos»; la descripción general de Swagger los menciona

> Decisión D6. Cambia CA-ERR-04 (la fila de `DEUDA_CON_ABONOS` ya no es «—» y el catálogo gana cuatro filas), CA-ERR-11 y CA-ERR-12.

### CA-RF34-39 — No se elimina un préstamo de una deuda con abonos

- **Dado** una deuda de A con dos préstamos ($500.000 y $200.000) y un abono de $100.000
- **Cuando** A elimina uno cualquiera de los dos préstamos
- **Entonces** responde `409` con `code` `DEUDA_CON_ABONOS` y `action` «Elimina primero sus abonos»; no se borra nada; tras eliminar el abono, el mismo borrado responde `204`

> Decisiones D5 y D6. **Cambia** CA-RF34-29 (el mensaje deja de decir «el único préstamo»; hoy: «No puedes eliminar el único préstamo de una deuda con abonos») y el texto de la fila `DEUDA_CON_ABONOS` en CA-ERR-04. Si el desarrollador elige D5 (b), este criterio se quita.

---

## RF-38 — Ver lo abonado de cada deuda

### CA-RF38-09 — Listar los abonos de una deuda

- **Dado** una deuda de A con abonos de 100000 (15-nov), 50000 (20-nov) y 30000 (20-nov, registrado después del anterior); otra deuda de A con su abono; una deuda de B con su abono
- **Cuando** A consulta `GET /deudas/<deuda>/abonos`
- **Entonces** responde `200` con exactamente la propiedad `items`, con los tres abonos de esa deuda en este orden: el de 30000, el de 50000 y el de 100000 (fecha más reciente primero y, a igual fecha, el registrado último primero); cada uno con exactamente `id`, `monto`, `fecha` (`YYYY-MM-DD`), `descripcion` y `creadaEn`; sin préstamos, sin abonos de otras deudas ni de B

> Decisión D11.

### CA-RF38-10 — Sin abonos, deuda ajena o inválida y sin sesión

- **Dado** una deuda de A sin abonos y una deuda de B
- **Cuando** A consulta `GET /deudas/<deuda>/abonos`, la de B, una inexistente, `abc`, y se consulta sin sesión
- **Entonces** la primera responde `200` con `{ "items": [] }`; la de B y la inexistente `404` `DEUDA_NO_ENCONTRADA`; `abc` `400`; sin sesión `401`

> Decisiones D7 y D11.

### CA-RF38-11 — `GET /deudas` refleja los abonos registrados

- **Dado** las tres deudas de CA-RF38-04, consultadas el 10 de abril de 2026
- **Cuando** A registra un abono de 550000 a «Pedro» (saldo 550.000) y consulta `GET /deudas`
- **Entonces** «Pedro» tiene `abonado` 700000, `saldo` 0 y `saldada` `true`; `totalAdeudado` pasa de 2.120.000 a 1.570.000 (queda solo Ana); las deudas de Ana y Zoe no cambian

> Decisiones D1 y D2. Cifras de CA-RF38-04 (sin contrastar con la hoja del promotor).

---

## Índice de criterios del paquete 6.2.1

- **RF-37:** CA-RF37-01 a CA-RF37-28.
- **RF-34:** CA-RF34-39 (depende de D5).
- **RF-38:** CA-RF38-09 a CA-RF38-11.
- **Total:** 32 criterios.
- **Criterios aprobados que cambian si se aprueban las recomendaciones:** CA-RF34-29 y CA-ERR-04 (D5, D6); CA-ERR-11 y CA-ERR-12 (códigos nuevos).

---

## Refuerzo del 6.2.1

> Agregado en refuerzo (Stryker de `deudas.service.ts`). **Pendiente de aprobación** del desarrollador. No cambian criterios aprobados: precisan lo que D1, D2 y CA-RF38-09 ya decían.

### CA-RF37-29 — Fronteras exactas de la tolerancia de medio peso

- **Dado** la deuda base (sin interés, préstamo de 500000, saldo 500.000)
- **Cuando** A registra un abono de 499999,5 (queda exactamente 0,5) y, sobre la deuda en su estado inicial, otro de 500000,5 (quedaría exactamente −0,5)
- **Entonces** el primero responde `201` con `saldo` 0,5 y la deuda **sigue activa** (`saldada` `false`); el segundo responde `201` con `saldo` −0,5 y `deuda.saldada` `true` (la deuda guardada queda `saldada` `true`)

> Decisión D1: `s ≥ 0,5` sigue activa; `s = −0,5` queda saldada y solo `s < −0,5` se rechaza.
>
> **Cambio por propuesta A (2026-12-06):** el segundo caso antes esperaba `409` `ABONO_EXCEDE_SALDO` y que no se guardara nada (frontera `s ≤ −0,5`); ahora el −0,5 exacto se acepta y salda (ver D1 de 6.2.4). El primer caso no cambia.

### CA-RF37-30 — «Ya saldada» por el estado guardado o por el saldo

- **Dado** una deuda con `saldada` `true` pero con saldo pendiente de 500.000 (guardada así en la base), y otra con `saldada` `false` pero saldo 0 (préstamo y abono de 500000 guardados así)
- **Cuando** A registra un abono de 100 a cada una
- **Entonces** ambas responden `409` `DEUDA_SALDADA` y no se guarda nada

> Decisión D2: «si la deuda ya está saldada (`saldada` `true`) o su saldo actual es menor que 0,5».

### CA-RF37-31 — Las escrituras de `saldada` solo tocan la deuda del abono

- **Dado** dos deudas de A y el abono de la segunda
- **Cuando** un abono salda la segunda; y, aparte, se elimina el abono que había saldado la segunda y la reabre; y, aparte, falla el borrado de ese abono después de reabrirla
- **Entonces** la primera deuda conserva su `saldada` en los tres casos; en el último la segunda vuelve a quedar `saldada` `true`, el abono sigue y responde `500`; si en cambio la deuda no estaba saldada y el borrado falla, responde `500` y la deuda no cambia

> Decisión D12 (compensación).

### CA-RF38-12 — Orden de los empates en los listados

- **Dado** tres abonos (y, aparte, tres préstamos) de la misma fecha de una deuda: dos con la misma hora de registro y uno registrado antes pero con hora posterior a los otros
- **Cuando** A consulta `GET /deudas/<deuda>/abonos` y `GET /deudas` (`prestamos`)
- **Entonces** salen por hora de registro más reciente primero y, a igual hora, el de id mayor primero

> Decisiones D11 y 6.1.2 D7 (CA-RF38-09).

### Índice del refuerzo

- **RF-37:** CA-RF37-29 a CA-RF37-31. **RF-38:** CA-RF38-12. Total: 4 criterios.

---

## Paquete 6.2.4 — Corrección del 6.2.1: la frontera de medio peso y la carrera préstamo / abono (RF-37, RF-34, RF-35)

Estado: **Aprobado** por el desarrollador el 2026-12-04, con la opción recomendada en D1 a D4, el matiz de la millonésima de D1 y la contrapropuesta de CA-RF35-08 (sin `DEUDA_ACTIVA_EXISTENTE`).

> **Cambio por propuesta A (2026-12-06), aprobado por el desarrollador («aplicala»):** la frontera inferior de D1 pasa de «`s ≤ −0,5` se rechaza» a «`s < −0,5` se rechaza» (y `s = −0,5` queda saldada). Criterios que cambian: **CA-RF37-33** (se reescribe: −0,50 exacto se acepta y salda), **CA-RF37-29** de 6.2.1 (su segundo caso, 500000,5, pasa a `201` saldada). **Criterios nuevos:** CA-RF37-38 (el rechazo empieza en el primer valor menor que −0,5), CA-RF37-39 (borde del redondeo con interés por tasa), CA-RF37-40 (`GET /deudas`) y CA-RF37-41 (reapertura desde −0,50). Criterios sin cambio de resultado, con nota: CA-RF37-34 (todas sus filas valen igual), CA-RF37-36 (ahora una deuda saldada puede tener saldo en [−0,5; 0,5)). La decisión D1 de 6.2.1 y su texto de D2 quedan con la nota correspondiente. Los textos de Swagger del abono (`deudas.controller.ts`, `registrar-abono.dto.ts`: «−0,5 o menos») pasan a decir «menos de −0,5»; ninguna prueba exige esos textos (`deudas-swagger.spec.ts` solo pide que mencionen «medio peso» o «0,5»), así que no se tocan pruebas de Swagger. **Textos de producción que quedan desactualizados** (para el implementador): `src/common/swagger.ts` línea 82 («−0,5 o menos», «menor que medio peso en valor absoluto»); `src/deudas/dto/deuda-respuesta.dto.ts` línea 34 («en valor absoluto», falsa con s = −0,5); `src/deudas/deudas.controller.ts` ~156 y ~176-178; `src/deudas/dto/registrar-abono.dto.ts` línea 16.

### Alcance

Corrección (`fix:`) de dos fallos reales del paquete 6.2.1, hallados al revisarlo; ninguno lo vieron los criterios aprobados.

1. **Frontera de medio peso con coma flotante.** D1 de 6.2.1 manda: tras abonar, con saldo restante `s`, `−0,5 < s < 0,5` salda la deuda, `s ≥ 0,5` la deja activa, `s ≤ −0,5` rechaza el abono (`ABONO_EXCEDE_SALDO`), y abonar a una deuda ya saldada es `DEUDA_SALDADA`. El saldo se calcula en coma flotante (`prestado + intereses − abonado`) y se compara con 0,5 tal cual: con montos en centavos que dan 0,50 de saldo, el ruido de la coma flotante lo deja un pelo por debajo (`0,7 − 0,2` da `0,49999999999999994`) y la deuda se salda por error; un saldo de −0,50 puede quedar un pelo por encima de −0,5 y aceptarse un abono que se pasa. Los criterios de 6.2.1 solo usaron valores exactos en binario (499999,5), por eso no lo vieron.
2. **Carrera entre un préstamo y el abono que salda la deuda.** Registrar un préstamo busca la deuda activa del acreedor **antes** de entrar a la fila de esa deuda. Si entre la búsqueda y su turno un abono salda la deuda, el préstamo se guarda sobre una deuda `saldada` y queda `saldada: true` con saldo positivo, contra D6 de 6.1.2 («una deuda saldada no recibe préstamos»).

No entra: cambios de contrato, de rutas, de códigos de error, de textos ni de Swagger (nada de lo que ve el cliente cambia salvo los resultados incorrectos de estos casos); transacciones de MongoDB para varias instancias (límite ya anotado en 6.1.2 y D12 de 6.2.1).

### Fuentes

- 6.2.1: D1 (tolerancia de medio peso, el saldo no se redondea), D2 (`ABONO_EXCEDE_SALDO`, `DEUDA_SALDADA`), D4 (eliminar un abono reabre la deuda si el saldo restante es `≥ 0,5`), D12; CA-RF37-04 a 09, 19, 20, 23, 29 y 30.
- 6.1.2: D4 (el préstamo se suma a la deuda **activa** del acreedor), D6 (una deuda saldada no recibe montos: se crea otra), D5 (un solo interés por deuda), CA-RF35-04, CA-RF35-05, CA-RF34-35.
- RNF-11: el backend calcula con precisión completa y solo redondea al presentar.

### Decisiones (a aprobar)

> **D1 — Qué significa «saldo exactamente 0,50» con coma flotante.** El saldo se calcula con números de coma flotante: sumas y restas de valores con centavos, o con intereses por tasa, dejan un ruido que crece con la magnitud de los montos (por ejemplo `0,7 − 0,2` da un pelo menos de 0,5). Hay que decidir con qué se compara el saldo con ±0,5.
> - (a) **Recomendada:** el saldo se redondea a **millonésimas de peso (6 decimales)** **solo para decidir** (saldada / activa / exceso / ya saldada / reabrir al eliminar). Lo devuelto y lo mostrado **no cambia**: `saldo`, `prestado`, `intereses` y `abonado` de las respuestas siguen siendo los números sin redondear (RNF-11); la tolerancia es de decisión, no de presentación. Por qué 6 decimales y no centavos: los saldos con interés por tasa tienen más de dos decimales (T7: 348.332,985) y D1 de 6.2.1 ya fija que 0,495 se salda y 0,505 no; redondear a centavos llevaría 0,495 a 0,50 y lo dejaría activo.
> - (b) Comparar con una épsilon (`|s − 0,5| < 1e-9`): el mismo efecto con un número arbitrario más, y el ruido crece con la magnitud, así que deja de servir antes que (a).
> - (c) Aritmética decimal exacta (librería de decimales o centavos enteros): resuelve el ruido de raíz, pero obliga a decidir el redondeo del interés por tasa (RNF-11 pide precisión completa) y añade una dependencia: otro paquete.
>
> **Regla explícita de (a), y matiz respecto a D1 de 6.2.1 (para que el desarrollador lo vea):** diferencias menores a una millonésima de peso se tratan como iguales. Con (a), un saldo de 0,4999996 cuenta como 0,5 y la deuda queda **activa**; D1 de 6.2.1, leído al pie de la letra, la habría saldado. **Retractado por propuesta A (2026-12-06):** la versión aprobada decía también que un saldo de −0,4999996 «cuenta como −0,5 y el abono se **rechaza**»; ya no es así: un saldo de ese orden se **acepta** (ver la ventana de decisión más abajo). Además, ese ejemplo estaba mal escrito: −0,4999996 está por encima de −0,5. En la práctica solo cambia saldos con interés por tasa que caen a menos de una millonésima de la frontera; los valores de las fronteras de 6.2.1 (0,495, 0,505, 0,5 exacto) no cambian.
>
> **Límite conocido de (a):** el ruido de la coma flotante crece con la magnitud de los montos. Hasta unos mil millones de pesos es del orden de 1e-7 y la millonésima lo absorbe; con montos de un orden de 1e10 o más supera la millonésima y la frontera de medio peso puede decidirse mal (una revisión independiente midió que a 1e10 ya falla cerca del 14 % de las combinaciones probadas). El máximo permitido es 999.999.999.999: los criterios solo garantizan hasta mil millones (CA-RF37-32 y 33 lo prueban con 999.999.999,70). Es el límite del tipo de dato, no de la regla.
>
> **Cambio por propuesta A (2026-12-06) — frontera inferior.** La regla que decide, con `s` el saldo resultante ya redondeado a millonésimas (solo para decidir): `s < −0,5` → se rechaza con `409` `ABONO_EXCEDE_SALDO`; `−0,5 ≤ s < 0,5` → la deuda queda **saldada** (incluido `s = −0,5` exacto); `s ≥ 0,5` → sigue activa; abonar a una deuda con `saldada` `true` o con saldo actual menor que 0,5 → `409` `DEUDA_SALDADA`; al eliminar un abono se reabre si el saldo restante es `≥ 0,5` (sin cambio). Lo devuelto (`saldo`, etc.) sigue sin redondear.
>
> **Por qué.** El cliente solo envía abonos en pesos enteros. Con la frontera `s ≤ −0,5`, una deuda con saldo exactamente `x,5` (p. ej. 100,5) no se podía terminar de pagar: el abono entero que la deja en −0,5 se rechazaba, y el entero menor la dejaba activa con 0,5. Con la regla A, toda deuda con saldo `x,5` se cierra con pesos enteros. La tolerancia es simétrica solo hacia abajo: la deuda se da por pagada hasta medio peso de más (−0,5 incluido), pero no se acepta pasarse por más de medio peso. Por el otro lado no cambia nada: con saldo restante de exactamente 0,5 la deuda sigue activa.
>
> **Ventana de decisión, definida con `Math.round`.** Sea `r = Math.round(s × 1.000.000)`, el saldo resultante en millonésimas de peso (`Math.round` lleva el .5 hacia +∞). El abono se **acepta** si `r ≥ −500000` y se **rechaza** (`ABONO_EXCEDE_SALDO`) si `r ≤ −500001`; la deuda queda **saldada** si `r ≤ 499999` y **activa** si `r ≥ 500000`. Dicho en pesos: por abajo se acepta hasta un saldo de −0,5000005 inclusive (−0,5000004 se acepta; −0,5000006 se rechaza) y, por arriba, un saldo de 0,4999994 salda y uno de 0,4999995 o más deja activa (0,4999996 deja activa). Los saldos exactamente en una de esas medias millonésimas no se prueban (decide la coma flotante).
>
> **Efecto sobre la coma flotante.** Los valores que dan −0,50 exacto en centavos pueden salir de la coma flotante como −0,4999999999999998 (hoy se aceptan por casualidad) o como −0,5000000000000001 (hoy se rechazan). Con la regla A ambos deben dar `201` y saldada; basta que se redondee a millonésimas para decidir. Una comparación `s < −0,5` sin redondear rechazaría por error las filas de ruido negativo (CA-RF37-33, filas «trampa»). Con abonos de centavos el ruido nunca cruza el −0,51 (distancia de un centavo), así que no existe una fila de rechazo «que hoy se acepte» con centavos: las filas de CA-RF37-38 son de no regresión. El borde del redondeo sí se prueba con valores reales de la API usando interés por tasa (CA-RF37-39). Cambio por la millonésima: un saldo de −0,5000004 cuenta como −0,5 y se **acepta** (antes se rechazaba).

> **D2 — Qué pasa con un préstamo que llega mientras un abono salda la deuda (carrera).** Hoy el préstamo, ya con la deuda activa leída, entra después del abono y queda sobre una deuda saldada. Principio común a todas las opciones: el resultado debe ser el de **alguna ejecución una detrás de otra**, y nunca una deuda `saldada` con saldo positivo.
> - (a) **Recomendada:** al entrar a su turno, el préstamo comprueba que la deuda siga activa. Si ya está saldada, se trata como el préstamo a un acreedor sin deuda activa (6.1.2 D6): **abre una deuda nueva** (con el interés que indique el préstamo, o sin interés si no indica ninguno), responde `201` con `deudaCreada` `true` y la deuda nueva en `deuda`. La saldada queda como historial. Los dos movimientos quedan registrados y las respuestas son coherentes con el estado final. Si, en cambio, el préstamo entra **antes** que el abono, se suma a la deuda y el abono se decide con el saldo que incluye ese préstamo (puede ya no saldarla, o saldarla si lo cubre).
> - (b) Rechazar el préstamo con `409` (código nuevo, p. ej. `DEUDA_SALDADA`): honesto, pero el usuario pierde un préstamo real que acaba de recibir y debe reintentar.
> - (c) Reabrir la deuda saldada (`saldada` `false`) y sumarle el préstamo: contradice D6 de 6.1.2 (una sola deuda por persona mezclaría lo ya pagado con lo nuevo).
>
> Cómo se prueba (no es parte del criterio): el patrón de cruce de CA-RF37-19 y 20 (`cruzar`). Para el orden «el abono salda primero»: el **abono** es la petición que se detiene justo antes de marcar la deuda `saldada` (operación de actualizar sobre las deudas) y el **préstamo** se lanza entonces: lee la deuda aún activa y queda esperando su turno en la fila; al soltar el abono, este salda y el préstamo entra con una deuda que ya no está activa. Para el orden «el préstamo entra primero»: el **préstamo** se detiene justo antes de guardar su transacción y se lanza el **abono**, que espera su turno.

> **D3 — Interés distinto en esa carrera.** Hoy el préstamo con un interés distinto al de la deuda recibe `409` `DEUDA_INTERES_DISTINTO` **antes** de entrar a la fila, comparando contra la deuda tal como la leyó. En la carrera de D2, si el abono salda antes de su turno, en una ejecución en serie (primero el abono, luego el préstamo) ese mismo préstamo habría abierto una deuda nueva con su propio interés.
> - (a) **Recomendada:** el interés se compara con la deuda tal como está **en el turno del préstamo**: si ya está saldada no hay nada que comparar (deuda nueva con el interés del préstamo); si sigue activa, la comparación de siempre (CA-RF36-14). Así el resultado coincide con alguna ejecución en serie.
> - (b) Dejar el `409` como está: en serie (primero el abono, luego el préstamo) ese préstamo habría entrado con `201`, así que el `409` no es el resultado de ninguna ejecución en serie y rompe el principio de D2; solo se defiende por conservador. Se quita CA-RF35-09. No se recomienda.

> **D4 — Alcance de los criterios y lo que no cambia.** (a) **Recomendada:** ningún criterio aprobado de 6.2.1 cambia: CA-RF37-04 a 09, 29 y 30 (y CA-RF37-23) siguen valiendo tal cual con los mismos valores; los criterios nuevos solo agregan los casos que la comparación con 0,5 decidía mal. Las filas «ya pasa hoy» de las tablas de abajo son pruebas de no regresión de los valores que la coma flotante sí representa bien. No se añade un criterio aparte para los valores binarios exactos de 6.2.1 (ya los cubren CA-RF37-29 y 07). (b) Reescribir CA-RF37-29 con centavos: pierde la prueba de que 499999,5 sigue funcionando.

### Escenario base

El de 6.2.1: usuario A con sesión, «hoy» es el 2026-11-27 (UTC, sin `X-Zona-Horaria`), «No se guarda nada» significa ni transacciones nuevas ni cambios en las existentes ni en la deuda (incluido `saldada`). Cada caso parte de **su propia deuda sin interés** de «Juan Pérez» con el préstamo indicado, fechado el 2026-11-10, y los abonos con fecha `2026-11-15`, salvo que se diga otra cosa. Los saldos de las respuestas se comparan con `toBeCloseTo(valor, 6)`; en cada fila se indica el saldo resultante.

---

## RF-37 — La frontera de medio peso en centavos

### CA-RF37-32 — Un saldo restante de exactamente 0,50 deja la deuda activa

- **Dado** una deuda de A con cada uno de estos préstamos (sin interés salvo que se indique), a la que se le registra el abono que indica la fila

  | Préstamo | Abono(s) | Saldo | Hoy |
  |---|---|---|---|
  | 0,70 | 0,20 | 0,50 | falla |
  | 22.294,26 | 3.505,40 y luego 18.788,36 | 0,50 | falla |
  | 15.290,13 con `MONTO_FIJO` de 957,82 | 16.247,45 | 0,50 | falla |
  | 1.700,70 | 1.700,20 | 0,50 | ya pasa |
  | 1.000.000,70 | 1.000.000,20 | 0,50 | ya pasa |
  | 999.999.999,70 | 999.999.999,20 | 0,50 | ya pasa (límite de D1) |
  | 999.999.999,70 | 500.000.000,10 y luego 499.999.999,10 | 0,50 | ya pasa (límite de D1) |

- **Cuando** A registra ese abono (en la segunda fila, los dos abonos en orden; la deuda queda en el estado de la fila tras el último)
- **Entonces** responde `201` con `saldo` 0,5 y `deuda.saldada` `false`; la deuda guardada sigue con `saldada` `false`; `GET /deudas` trae `saldo` 0,5 y la deuda cuenta en el `totalAdeudado` (0,5)

> Decisión D1. Las filas «falla» son el fallo 1 del alcance; las «ya pasa» evitan que el arreglo rompa los valores que la coma flotante representaba bien.

### CA-RF37-33 — Un abono que dejaría el saldo en −0,50 exacto se acepta y salda la deuda

> **Cambio por propuesta A (2026-12-06):** antes este criterio decía «Un abono que dejaría el saldo en −0,50 se rechaza» (`409` `ABONO_EXCEDE_SALDO`). Ahora se acepta: `s = −0,5` queda saldada y solo `s < −0,5` se rechaza (CA-RF37-38). Se mantienen las mismas filas de valores; cambia el resultado y se añaden las filas «trampa» de ruido de coma flotante.

- **Dado** una deuda de A con cada uno de estos préstamos, a la que se le registra el abono que indica la fila

  | Préstamo | Abono | Saldo que quedaría | Coma flotante | Hoy |
  |---|---|---|---|---|
  | 1,51 | 2,01 | −0,50 | −0,4999999999999998 | ya pasa (se acepta por casualidad) |
  | 26.982,33 con `MONTO_FIJO` de 655,52 | 27.638,35 | −0,50 | −0,499999999996362 | ya pasa (se acepta por casualidad) |
  | 999.999.999,70 | 80.015.430,24 y 31.147.764,80 (ya registrados), luego 888.836.805,16 | −0,50 | −0,49999988079071045 | ya pasa (se acepta por casualidad; límite de D1) |
  | 0,50 | 1,00 | −0,50 | −0,5 | falla (hoy se rechaza) |
  | 1.000,20 | 1.000,70 | −0,50 | −0,5 | falla (hoy se rechaza) |
  | 999.999.999,20 | 999.999.999,70 | −0,50 | −0,5 | falla (hoy se rechaza; límite de D1) |
  | 0,57 | 1,07 | −0,50 | −0,5000000000000001 | falla (hoy se rechaza; trampa: no basta `s < −0,5` sin redondear) |
  | 0,60 | 1,10 | −0,50 | −0,5000000000000001 | falla (ídem) |
  | 1.023,63 | 1.024,13 | −0,50 | −0,5000000000001137 | falla (ídem) |

- **Cuando** A registra ese abono (en la tercera fila, los dos primeros abonos se registran antes y son aceptados)
- **Entonces** responde `201` con `saldo` −0,5 (`toBeCloseTo(-0.5, 6)`, sin redondear) y `deuda.saldada` `true`; la deuda guardada queda `saldada` `true` y el abono se guarda (la lista de abonos de la deuda lo trae)

> Decisión D1 (con el cambio por propuesta A). Todas las filas parten de un saldo previo de 0,50 o más (si fuera menor, la deuda ya estaría saldada y la respuesta sería `DEUDA_SALDADA`, CA-RF37-35). Las columnas «Coma flotante» son lo que da `préstamo + intereses − abonado` en Node (verificado el 2026-12-06).

### CA-RF37-34 — A cada lado de la frontera, con centavos

- **Dado** una deuda de A con cada uno de estos préstamos, a la que se le registra el abono que indica la fila (cada caso sobre la deuda en su estado inicial)

  | Préstamo | Abono | Saldo | Resultado |
  |---|---|---|---|
  | 0,69 | 0,20 | 0,49 | `201`, `saldada` `true` |
  | 0,71 | 0,20 | 0,51 | `201`, `saldada` `false` |
  | 0,50 | 0,99 | −0,49 | `201`, `saldada` `true` |
  | 0,50 | 1,01 | −0,51 | `409` `ABONO_EXCEDE_SALDO`, no se guarda nada |

- **Cuando** A registra cada abono
- **Entonces** el resultado de la última columna, con el `saldo` de la tercera en la respuesta cuando es `201`

> Decisión D1. Propuesta A (2026-12-06): sin cambio de resultado en ninguna fila; con la regla A la última fila sigue siendo el primer valor entero de centavos que se rechaza (−0,51), y el −0,50 exacto se prueba en CA-RF37-33.

### CA-RF37-35 — Con saldo exactamente 0,50, la deuda no está «ya saldada»

- **Dado** una deuda de A con un préstamo de 0,70 y un abono de 0,20 guardados así en la base con `saldada` `false` (saldo 0,50; es el estado que debe dejar el abono de CA-RF37-32, y hoy la API lo dejaría `saldada` `true`, por eso se siembra); y aparte una deuda de A con un préstamo de 0,69 y un abono de 0,20 guardados así en la base con `saldada` `false` (saldo 0,49)
- **Cuando** A registra un abono de 0,10 a la primera y, aparte, un abono de 0,10 a la segunda
- **Entonces** el de la primera responde `201` con `saldo` 0,4 y `deuda.saldada` `true`; el de la segunda responde `409` con `code` `DEUDA_SALDADA` y no se guarda nada. Y sobre la primera en su estado inicial, un abono de 0,50 responde `201` con `saldo` 0 y `saldada` `true`

> Decisiones D1 y D2 de 6.2.1: «ya saldada» es `saldada` `true` o un saldo actual menor que 0,5. Hoy el primer caso responde `409` `DEUDA_SALDADA` por error.

### CA-RF37-36 — Eliminar un abono: reabre con 0,50 restantes, no con menos

- **Dado** una deuda de A con un préstamo de 0,70 y dos abonos (0,20 y luego 0,50) que la dejan saldada (`saldada` `true`, saldo 0); y otra de A con un préstamo de 0,69 y dos abonos guardados así en la base, de 0,20 y 0,49, con `saldada` `true`
- **Cuando** A elimina el abono de 0,50 de la primera y, aparte, el de 0,49 de la segunda
- **Entonces** la primera responde `204` y queda `saldada` `false` con `saldo` 0,5 (hoy no se reabre por error); la segunda responde `204` y **sigue** `saldada` `true` (el saldo restante, 0,49, es menor que 0,5); y, sobre la primera en su estado inicial, eliminar el abono de 0,20 responde `204` y la deuda **sigue** `saldada` `true` (saldo restante 0,20)

> Decisiones D1 y D4 de 6.2.1. Propuesta A (2026-12-06): ninguna fila cambia de resultado. Con la regla A una deuda saldada puede quedar con saldo en [−0,5; 0,5) (p. ej. −0,5 exacto, CA-RF37-33); eliminar un abono se decide igual: se reabre solo si el saldo restante es `≥ 0,5`.

### CA-RF37-37 — Lo devuelto no se redondea

- **Dado** una deuda de A con `TASA` `0,0123456789` (CA-RF36-05 la permite) y un préstamo de 1000 del 2026-10-10, y «hoy» 2026-11-27 (un mes cumplido: interés 12,3456789)
- **Cuando** A registra un abono de 1000 con fecha `2026-11-15` y lee la respuesta y `GET /deudas`
- **Entonces** responde `201` con `deuda.saldada` `false` y `saldo` igual a 12,3456789 con tolerancia de 1e-9 (`toBeCloseTo(12.3456789, 9)`): el saldo trae más de 6 decimales, así que no está redondeado a millonésimas; `intereses` es 12,3456789 con la misma tolerancia, `prestado` 1000 y `abonado` 1000; lo mismo en `GET /deudas`

> Decisión D1: el redondeo a millonésimas solo se usa para decidir; no cambia ninguna cifra devuelta (RNF-11). Hoy ya se cumple; el criterio impide que el arreglo cambie la respuesta. No fija el orden de las operaciones de coma flotante.

### CA-RF37-38 — Un abono que dejaría el saldo por debajo de −0,50 se rechaza

> **Agregado por propuesta A (2026-12-06).** Es el rechazo que antes cubría CA-RF37-33, ahora a partir del primer valor menor que −0,5.

- **Dado** una deuda de A con cada uno de estos préstamos, a la que se le intenta registrar el abono que indica la fila

  | Préstamo | Abono | Saldo que quedaría | Hoy |
  |---|---|---|---|
  | 0,50 | 1,01 | −0,51 | ya pasa |
  | 1.000,20 | 1.000,71 | −0,51 | ya pasa |
  | 1.023,63 | 1.024,14 | −0,51 | ya pasa |
  | 999.999.999,20 | 999.999.999,71 | −0,51 | ya pasa (límite de D1) |
  | 500.000 | 500.001 | −1 | ya pasa |

- **Cuando** A envía ese abono
- **Entonces** responde `409` con `code` `ABONO_EXCEDE_SALDO` y la `action` de CA-RF37-08; no se guarda nada y la deuda sigue activa con su saldo anterior
- **Y**, sobre una deuda con préstamo de 0,50 y un abono de 1,00 que la dejó en −0,50 (CA-RF37-33, saldada), un abono nuevo de 0,01 responde `409` `DEUDA_SALDADA` y no se guarda nada

> Decisión D1 con el cambio por propuesta A. Con abonos de centavos no existe un valor menor que −0,5 que la coma flotante deje por encima (el ruido es mucho menor que un centavo), por eso las filas «ya pasan»: protegen que el arreglo de CA-RF37-33 no deje de rechazar los abonos que de verdad se pasan. La última frase falla hoy porque el abono de 1,00 se rechaza.

### CA-RF37-39 — El borde del redondeo a millonésimas, con interés por tasa

> **Agregado por propuesta A (2026-12-06), a pedido de la revisión.** Fija la ventana de decisión de D1 con valores que la API sí puede producir (los abonos tienen 2 decimales, pero la tasa admite 10).

- **Dado** una deuda de A con `TASA` y un préstamo de 1000 del 2026-10-10, y «hoy» 2026-11-27 (un mes cumplido: el interés es 1000 × la tasa), a la que se le registra el abono que indica la fila (con fecha `2026-11-15`)

  | Tasa | Interés | Abono | Saldo que quedaría | Resultado | Hoy |
  |---|---|---|---|---|---|
  | `0,0004999996` | 0,4999996 | 1001 | −0,5000004 | `201`, `saldada` `true` (se acepta) | falla (hoy se rechaza) |
  | `0,0004999994` | 0,4999994 | 1001 | −0,5000006 | `409` `ABONO_EXCEDE_SALDO`, no se guarda nada | ya pasa |
  | `0,0004999996` | 0,4999996 | 1000 | 0,4999996 | `201`, `saldada` `false` (queda activa) | falla (hoy se salda) |
  | `0,0004999994` | 0,4999994 | 1000 | 0,4999994 | `201`, `saldada` `true` | ya pasa |

- **Cuando** A registra el abono
- **Entonces** el resultado de la columna indicada; cuando es `201`, el `saldo` de la respuesta es el de la columna, sin redondear (`toBeCloseTo(valor, 6)`)

> Decisión D1 (ventana con `Math.round`). Verificado en Node con el cálculo del servicio (`préstamo + interés − abonado`): −0,5000003999999763 → r = −500000 (acepta); −0,5000006000000212 → r = −500001 (rechaza); 0,49999960000002375 → r = 500000 (activa); 0,4999993999999788 → r = 499999 (saldada).

### CA-RF37-40 — `GET /deudas` tras un abono que deja −0,50: saldada, sin sumar al total adeudado

> **Agregado por propuesta A (2026-12-06), a pedido de la revisión.**

- **Dado** una deuda de A con un préstamo de 0,50 a la que A registra un abono de 1,00 (saldo −0,50, CA-RF37-33)
- **Cuando** A consulta `GET /deudas`
- **Entonces** la deuda sale con `saldada` `true` y `saldo` −0,5 (`toBeCloseTo(-0.5, 6)`, sin redondear) y **no suma** al `totalAdeudado`, que vale 0 (solo suman los saldos positivos)

> Decisión D1 con el cambio por propuesta A. El `totalAdeudado` ya ignora los saldos negativos; el criterio impide que el arreglo lo cambie. Falla hoy porque la API rechaza el abono de 1,00.

### CA-RF37-41 — Eliminar el abono que dejó la deuda en −0,50 la reabre con saldo 0,50

> **Agregado por propuesta A (2026-12-06), a pedido de la revisión.** Complementa CA-RF37-36 (la regla de reapertura no cambia: se reabre si el saldo restante es ≥ 0,5).

- **Dado** una deuda de A con un préstamo de 0,50 y un abono de 1,00 que la dejó saldada con saldo −0,50: (a) registrado por la API (CA-RF37-33) y (b) guardado así en la base con `saldada` `true`
- **Cuando** A elimina ese abono
- **Entonces** responde `204`, la deuda queda `saldada` `false` y `GET /deudas` trae `saldo` 0,5 (`toBeCloseTo(0.5, 6)`) y `totalAdeudado` 0,5

> Decisión D4 de 6.2.1 con el cambio por propuesta A. El caso (b) ya pasa hoy (no regresión); el (a) falla hoy porque la API rechaza el abono de 1,00.

---

## RF-35 — Un préstamo y el abono que salda la deuda, a la vez

Escenario: deuda de A con «Juan Pérez», sin interés, con un préstamo de 500.000 (fecha 2026-11-10) y sin abonos; el préstamo nuevo es `{ "acreedor": "Juan Pérez", "monto": 200000, "fecha": "2026-11-20" }` y el abono, `{ "monto": 500000, "fecha": "2026-11-25" }`. Las dos peticiones se lanzan a la vez, con claves de idempotencia distintas.

### CA-RF35-07 — El abono salda primero y el préstamo ya había leído la deuda activa

- **Dado** el escenario, y que el préstamo llega a la fila de la deuda después de que el abono la dejó saldada (el préstamo ya había leído la deuda como activa)
- **Cuando** se envían a la vez el abono de 500000 y el préstamo de 200000
- **Entonces** el abono responde `201` con `saldo` 0 y `deuda.saldada` `true`; el préstamo responde `201` con `deudaCreada` `true`, una `deuda.id` **distinta** de la saldada y `deuda.saldada` `false`; quedan dos deudas de «Juan Pérez»: la primera `saldada` `true` con `prestado` 500000, `abonado` 500000 y `saldo` 0 y la segunda `saldada` `false` con `prestado` 200000 y `saldo` 200000; el préstamo nuevo está asociado a la deuda nueva y a ninguna otra; **ninguna deuda queda `saldada` con saldo positivo**; `totalAdeudado` es 200000
- **Y** tras esa carrera, eliminar el abono de 500000 de la deuda saldada responde `409` con `code` `DEUDA_ACTIVA_EXISTENTE` (hay otra deuda activa con esa persona, CA-RF37-24): el abono sigue y la deuda saldada sigue `saldada`
- **Y**, sobre la deuda en su estado inicial, si la creación de la transacción del préstamo que abre la deuda nueva falla (la del abono sí se guarda), el préstamo responde `500`, **no queda la deuda nueva** ni transacciones sin deuda, y la deuda saldada no cambia (sigue `saldada` `true`, con su abono y su préstamo de 500000)

> Decisión D2 (a). Hoy el préstamo se guarda en la deuda saldada (`deudaCreada` `false`) y esta queda `saldada` `true` con saldo 200000. Lo del fallo del guardado se apoya en CA-RF34-36 a 38 (deshacer la deuda nueva); para provocarlo hay que fallar solo la segunda creación de transacción de la carrera.

### CA-RF35-08 — El préstamo entra primero y el abono se decide con él

- **Dado** el escenario, y que el préstamo llega a la fila de la deuda antes que el abono (el préstamo ya leyó la deuda activa y está por guardar su transacción cuando llega el abono)
- **Cuando** se envían a la vez el préstamo de 200000 y el abono de 500000; y, aparte, sobre la deuda en su estado inicial, el préstamo y un abono de 700000
- **Entonces** en el primer caso el préstamo responde `201` con `deudaCreada` `false` y la misma `deuda.id`, y el abono responde `201` con `saldo` 200000 y `saldada` `false`: una sola deuda, activa, con `prestado` 700000, `abonado` 500000 y `saldo` 200000; en el segundo caso (el abono, sin ese préstamo, habría pasado del saldo) el préstamo responde `201` con `deudaCreada` `false` y el abono responde `201` con `saldo` 0 y `saldada` `true`: una sola deuda, `saldada` `true` con `prestado` 700000 y `abonado` 700000
- **Y** en el segundo caso, eliminar el abono de 700000 responde `204` y la deuda se reabre (`saldada` `false`, `saldo` 700000), porque no hay otra deuda activa con esa persona

> Decisión D2 (a). Es el comportamiento de hoy; se fija para que el arreglo no lo rompa. El `DEUDA_ACTIVA_EXISTENTE` de CA-RF35-07 no aplica aquí: no hay segunda deuda (contrapropuesta al hallazgo de la revisión, que lo pedía en ambos).

### CA-RF35-09 — Con otro interés, el préstamo se compara con la deuda tal como está en su turno

> Decisión D3 (a) aprobada.

- **Dado** el escenario con una deuda de `TASA` `0,02` y un préstamo de 500000 del 2026-11-10 (con «hoy» 2026-11-27 no ha cumplido ningún mes: el interés vale 0 y el saldo es 500000), y un préstamo de 200000 que indica `SIN_INTERES`
- **Cuando** se envían a la vez un abono de 500000 con fecha `2026-11-25` (que la salda: saldo 0) y ese préstamo, de modo que el abono salda primero (el préstamo ya había leído la deuda activa)
- **Entonces** el abono responde `201` con `saldada` `true`; el préstamo responde `201` con `deudaCreada` `true`: abre una deuda nueva `SIN_INTERES` con `valorInteres` 0 y saldo 200000, y la saldada no cambia (`TASA` `0,02`, `saldada` `true`, saldo 0); y, sobre la deuda en su estado inicial, ese mismo préstamo enviado **solo** (sin abono) sigue respondiendo `409` `DEUDA_INTERES_DISTINTO` (CA-RF36-14)

> Decisiones D2 y D3 (a).

### CA-RF35-10 — Dos préstamos a la vez mientras un abono salda la deuda

- **Dado** el escenario (deuda sin interés de 500000), un abono de 500000 que salda la deuda y está detenido justo antes de marcarla `saldada`, y dos préstamos al mismo acreedor: `{ "monto": 200000, "fecha": "2026-11-20" }` y `{ "monto": 200000, "fecha": "2026-11-21" }`
- **Cuando** mientras el abono está detenido se lanzan a la vez los dos préstamos (con claves de idempotencia distintas; ambos leen la deuda aún activa) y después se suelta el abono
- **Entonces** el abono responde `201` con `saldada` `true`; **los dos préstamos responden `201`**: uno con `deudaCreada` `true` (abre la deuda nueva) y el otro con `deudaCreada` `false` y la **misma** `deuda.id` que el primero, en cualquier orden entre ellos; **ninguno responde `409`** `DEUDA_REGISTRO_SIMULTANEO` por este cruce (desde el cambio del 2026-12-07 a CA-RF35-05, ni siquiera dos creaciones que chocan responden `409`, salvo el último recurso de CA-RF35-05: el que choca se suma a la deuda creada); quedan dos deudas de «Juan Pérez»: la saldada (`saldada` `true`, `prestado` 500000, `abonado` 500000, `saldo` 0) y una activa con ambos préstamos (`prestado` 400000, `saldo` 400000); `totalAdeudado` es 400000; ninguna transacción queda sin deuda

> Decisión D2 (a). En serie (abono, préstamo, préstamo) el primer préstamo abre la deuda nueva y el segundo se suma a ella. Hoy los dos se guardan en la saldada. Para probarlo hay que lanzar dos peticiones mientras la primera está detenida (el helper `cruzar` acepta una sola `segunda`; el tester puede ampliarlo en `test/`).

---

## Índice de criterios del paquete 6.2.4

- **RF-37:** CA-RF37-32 a CA-RF37-41 (del 38 al 41 agregados por propuesta A).
- **RF-35:** CA-RF35-07 a CA-RF35-10.
- **Total:** 14 criterios.
- **Criterios aprobados que cambian:** ninguno (D4) hasta la propuesta A (2026-12-06), que cambia CA-RF37-33 y CA-RF37-29 de 6.2.1 y agrega CA-RF37-38 a CA-RF37-41; y el cambio del 2026-12-07 (opción A), que reescribe CA-RF35-05 de 6.1.2 (el préstamo que choca al crear la deuda se suma a ella en lugar de responder `409`). El total no cambia: CA-RF35-05 pertenece a 6.1.2.
- **Pendiente de decisión del desarrollador:** D1 a D4; el límite de montos de D1 (garantizado hasta mil millones) y la numeración (los criterios de la carrera van como `CA-RF35-xx`, «Agregar montos a un préstamo existente», no como `CA-RF34-xx`).

---

## Paquete 6.2.3 — Pruebas de deudas y abonos (RF-34 a RF-38)

Estado: **Aprobado** por el desarrollador el 2026-12-08, con D1 de 6.2.3 = (b) y D2 de 6.2.3 = (a).

### Alcance

Criterio de la EDT: «Las pruebas alcanzan la cobertura mínima del Plan de Calidad» (cobertura ≥ 80 % en servicios; *mutation score* ≥ 75 % en los archivos de lógica). El módulo ya tiene sus pruebas (6.1.1 a 6.1.3, 6.2.1, 6.2.4); este paquete solo cierra los huecos que dejan pasar comportamientos reales. No repite criterios existentes ni agrega pruebas de pantallas (las del frontend son del otro repositorio).

### Medición de partida (2026-12-08, `develop` d981182)

Cobertura de `npx vitest run src/deudas --coverage` (450 pruebas, todas pasan), limitada a `src/deudas`:

| Archivo | Sentencias | Ramas | Funciones | Líneas | Sin cubrir |
|---|---|---|---|---|---|
| `deudas.service.ts` | 100 % | 98,38 % | 100 % | 100 % | rama de la línea 121 (`valorInteres ?? 0` cuando solo llega `tipoInteres`): CA-RF36-22 |
| `saldo-deuda.ts` | 100 % | 100 % | 100 % | 100 % | — |
| `deudas.controller.ts` | 100 % | 100 % | 100 % | 100 % | — |
| `deuda.schema.ts` | 100 % | 87,5 % | 100 % | 100 % | línea 37: rama del decorador, sin comportamiento observable |
| `dto/abono-respuesta.dto.ts`, `dto/deuda-respuesta.dto.ts` | 100 % | 50 % | 100 % | 100 % | ramas de metadatos de decoradores, sin comportamiento observable |

Todos los archivos superan el 80 %. Mutantes vivos de `deudas.service.ts` (Stryker del 2026-12-07, 95,0 %), tratados abajo.

### Valores de la hoja del promotor

En `../docs` no hay valores de la hoja de cálculo para deudas: ADR-013 y ADR-014 nombran la hoja «Deudas» de Numbers, pero sin cifras; el único caso de referencia documentado es el de tarjetas («Televisor», $1.254.700 a 12 cuotas con E.A. 29,21 %), que no aplica a deudas (la tasa de una deuda es mensual simple, D10 de 6.1.2). En `criterios/` tampoco hay. Las cifras de 6.1.3 (incluidos T6 y F3, que usan 1.254.700 solo como monto) siguen calculadas a mano.

> Decisión aprobada (2026-12-08): **(b)**. Se cierra el paquete con las cifras de 6.1.3, que **no están contrastadas con la hoja del promotor**.
>
> **D1 de 6.2.3 — Contrastar con la hoja del promotor.** (a) **Recomendada:** el desarrollador comparte uno o dos casos reales de su hoja «Deudas» (préstamo con tasa y con monto fijo, abonos con fecha, fecha de consulta y saldo que da la hoja) y se agregan aquí como criterios de `GET /deudas`; si la hoja calcula distinto (por ejemplo, interés compuesto o por días), eso es una decisión nueva sobre 6.1.3, no una prueba. (b) Cerrar el paquete con las cifras de 6.1.3 y dejar anotado que no están contrastadas.

### Mutantes descartados (equivalentes o no observables)

- **El error al crear la deuda que no es un objeto** (`esClaveDuplicada` sin `?.`): Mongoose nunca rechaza con `null` ni `undefined`, y aun así los dos caminos terminan en `500`. Equivalente; no se persigue.
- **Tope de reintentos del préstamo (5 frente a 6, `<` frente a `<=`):** cambia cuántas veces se reintenta por dentro, no el resultado: tras el último intento responde el mismo `409` `DEUDA_REGISTRO_SIMULTANEO` sin guardar nada (CA-RF35-05). Fijar el número exacto sería probar un detalle interno. Equivalente.
- **No liberar nunca la fila de la deuda** (la condición de limpieza forzada a `false`, o el bloque vaciado): la fila queda en memoria, pero cada tarea sigue esperando a la anterior y el resultado de toda petición es el mismo. Solo se nota en el consumo de memoria. Equivalente.
- **El orden por acreedor de `GET /deudas`:** ya lo cubre CA-RF34-23 (exige `Ana`, `pedro`, `Zoe`, en ese orden). El mutante que sobrevive en esa línea no es el del acreedor: es el desempate por id (`_id: -1` a `+1`), que se trata en CA-RF34-40.

En cambio, **liberar la fila mientras hay otra tarea esperando** (la condición forzada a `true`, o `===` cambiado por `!==`) sí cambia el resultado con tres peticiones: CA-RF37-42.

### Escenario base

El de 6.2.1: usuario A con sesión, «hoy» es el 2026-11-27 (UTC, sin `X-Zona-Horaria`), deuda de «Juan Pérez» con un préstamo del 2026-11-10. «No se guarda nada» significa ni transacciones nuevas ni cambios en las existentes ni en la deuda.

## RF-36 — Interés al sumar un préstamo

### CA-RF36-21 — El mismo valor con otro tipo de interés se rechaza

- **Dado** una deuda activa de A con «Juan Pérez» en `TASA` `0,02` y un préstamo; y, en un caso aparte, una deuda activa de A con «Juan Pérez» en `MONTO_FIJO` `1` y un préstamo
- **Cuando** A registra un préstamo a «Juan Pérez» con `MONTO_FIJO` `0,02` (primer caso) o con `TASA` `1` (segundo caso)
- **Entonces** cada uno responde `409` `DEUDA_INTERES_DISTINTO` con el mensaje «Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo» (contrato de 6.1.2, línea 290 de este archivo) y no se guarda nada: la deuda conserva su tipo y su valor y su único préstamo. Los dos cuerpos son válidos: enviados a una persona sin deuda, responden `201`

> Precisa CA-RF36-14 (D5 de 6.1.2: una deuda tiene un solo interés, tipo y valor): los casos aprobados siempre cambiaban el valor, así que nunca se comprobó que el tipo también se compare. Todas las rutas de suma (la directa, el choque al crear de CA-RF35-05 y la carrera de CA-RF35-09) pasan por la misma comparación; basta la suma directa.

### CA-RF36-22 — Solo `tipoInteres` `SIN_INTERES` sobre una deuda sin intereses se suma

- **Dado** una deuda activa de A con «Juan Pérez», `SIN_INTERES` y `valorInteres` `0`, con un préstamo
- **Cuando** A registra un préstamo a «Juan Pérez» con `"tipoInteres": "SIN_INTERES"` y sin `valorInteres`
- **Entonces** responde `201` con `deudaCreada` `false` y la misma `deuda.id`; la deuda sigue en `SIN_INTERES` `0` y tiene dos préstamos

> Precisa CA-RF36-13: el valor omitido cuenta como 0 (D5 de 6.1.2, como ya pasa con solo `valorInteres` `0`).

## RF-37 — Escrituras seguidas sobre la misma deuda

### CA-RF37-42 — Tres abonos seguidos a la misma deuda se atienden de uno en uno

- **Dado** la deuda base sin interés con un préstamo de 500000 (saldo 500.000)
- **Cuando** A envía, cada uno con su propia `Idempotency-Key` (el segundo y el tercero tienen el mismo cuerpo), un abono de 100000; mientras se atiende, otro de 300000; y cuando el primero ya respondió y el segundo todavía se está atendiendo, un tercero de 300000
- **Entonces** el primero responde `201` con `saldo` 400000, el segundo `201` con `saldo` 100000 y el tercero `409` `ABONO_EXCEDE_SALDO` sin guardar nada; la deuda queda activa con dos abonos (400000 abonados) y `GET /deudas` muestra `saldo` 100000

Lo que hace determinista el caso (parte del criterio):

- el primer abono se detiene en el guardado de su transacción y el segundo se lanza entonces; el primero solo se suelta cuando el segundo ya está esperando en la fila de la deuda (sin operaciones en la base);
- la detención del segundo se arma desde el inicio pero atrapa solo la **segunda** creación de transacción (la suya), no la del primero: armarla después de que el primero responde no sería determinista, porque el turno del segundo empieza al terminar el servicio del primero, antes de que su respuesta llegue al cliente;
- el tercero se lanza **después** de que el primero respondió;
- detiene al segundo en el guardado de su transacción, **después** de que leyó el saldo;
- la prueba comprueba que esa detención ocurrió (el segundo estaba detenido en ese punto cuando se lanzó el tercero); si no ocurrió, la prueba falla en lugar de pasar sin cruzar las peticiones.

> Precisa CA-RF37-19 (D12 de 6.2.1: las escrituras sobre una misma deuda van en fila): con dos peticiones ya se probó; con una tercera que llega cuando la primera terminó, debe seguir esperando a la segunda. El helper `cruzar` detiene una sola petición en su primera operación, así que el arnés se amplía en `test/deudas/`.

## RF-34 — Orden de las deudas

### CA-RF34-40 — Dos deudas del mismo acreedor registradas a la misma hora

- **Dado** dos deudas de A con «Ana» con la misma hora de registro (`createdAt`), sembradas así en la base: primero la activa y después la saldada, que tiene el id mayor
- **Cuando** A consulta `GET /deudas`
- **Entonces** sale primero la saldada (id mayor) y después la activa, al revés del orden en que se sembraron

> Decisión aprobada (2026-12-08): **(a)**. A igual acreedor y hora de registro, primero la deuda de id mayor.
>
> **D2 de 6.2.3 — Desempate de deudas a igual acreedor y hora.** CA-RF34-23 (D7 de 6.1.2) solo dice «a igual nombre, la creada más recientemente primero»; no dice qué pasa a igual hora. (a) **Recomendada:** la de id mayor primero, la misma regla que CA-RF38-12 aprobó para préstamos y abonos (el id crece con el orden de creación). (b) No fijarlo: es casi imposible fuera de datos sembrados (dos deudas del mismo acreedor en el mismo milisegundo) y el mutante se deja como no relevante; se quita este criterio.

## Índice de criterios del paquete 6.2.3

- **RF-36:** CA-RF36-21 y CA-RF36-22.
- **RF-37:** CA-RF37-42.
- **RF-34:** CA-RF34-40 (D2 de 6.2.3 (a)).
- **Total:** 4 criterios.
- **Criterios aprobados que cambian:** ninguno; los cuatro precisan criterios aprobados (CA-RF36-13, CA-RF36-14, CA-RF37-19, CA-RF34-23).
- **Decisiones:** D1 de 6.2.3 (b) y D2 de 6.2.3 (a), aprobadas el 2026-12-08.
- **Pruebas:** `src/deudas/deudas-refuerzo.integration.spec.ts`.
