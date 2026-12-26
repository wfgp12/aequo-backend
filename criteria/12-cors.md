# Criterios de aceptación — 12. CORS: leer `Idempotent-Replayed` desde el navegador (issue #122)

Estado: Aprobado (2026-12-26)

Fuentes: issue backend #122, criterios CA-RF06-01 (una respuesta repetida lleva `Idempotent-Replayed: true`), `.env.example` (`CORS_ORIGINS`).

Se comprueba sobre la configuración con la que arranca la aplicación (`src/main.ts`). No hay cálculos financieros. No cambia nada más: ni los orígenes permitidos ni la vida de las claves de idempotencia.

## RF-06 — Deduplicación de peticiones de creación

### CA-RF06-43 — El navegador de un origen permitido puede leer `Idempotent-Replayed`

- **Dado** `CORS_ORIGINS=http://localhost:8081,https://wfgp12.github.io`
- **Cuando** cualquiera de esos orígenes recibe una respuesta con `Idempotent-Replayed: true`
- **Entonces** la respuesta trae `Access-Control-Expose-Headers: Idempotent-Replayed` (solo esa cabecera)

### CA-RF06-44 — Los orígenes permitidos siguen igual

- **Dado** el mismo `CORS_ORIGINS`
- **Cuando** llegan peticiones y preflights (`OPTIONS` con `Idempotency-Key` y `Authorization`) de un origen de la lista y de otro que no está
- **Entonces** el de la lista recibe `Access-Control-Allow-Origin` con su propio origen y el preflight responde 204 permitiendo esas cabeceras; el otro no recibe `Access-Control-Allow-Origin`; no se envía `Access-Control-Allow-Credentials`

### CA-RF06-45 — Sin `CORS_ORIGINS` no se permite ningún origen

- **Dado** la variable `CORS_ORIGINS` sin definir
- **Cuando** llega una petición o un preflight de cualquier origen
- **Entonces** la respuesta no trae `Access-Control-Allow-Origin`
