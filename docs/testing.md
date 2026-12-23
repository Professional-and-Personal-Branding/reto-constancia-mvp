# Pruebas automatizadas — Reto de Constancia

Qué cubre la batería, cómo correrla y qué hacer cuando algo falla. Los casos de prueba están
catalogados y validados en [`qa/test-cases.md`](./qa/test-cases.md) (186 casos, cada uno con las
pruebas que lo validan); la preparación del entorno y los recorridos manuales, en
[`test-cases.md`](./test-cases.md).

## 1. Un solo comando

```bash
node scripts/run-tests.mjs
```

Corre, en orden: escaneo de secretos, formato de los archivos nuevos, pruebas de los scripts de la raíz
(`scripts/lib/*.test.mjs`), lint del backend, pruebas unitarias, build, migraciones, pruebas e2e,
tipos del frontend, lint, build, la prueba de sesiones paralelas y los recorridos de UI con
Playwright. Imprime un resumen y devuelve código distinto de cero si algo falla.

Si la API no está levantada, el corredor la arranca él mismo (usa el backend compilado) y la
apaga al terminar, así que **no hace falta preparar nada más que la base de datos**.

| Variante | Para qué |
|---|---|
| `node scripts/run-tests.mjs --quick` | Solo lo que no necesita Postgres (lint, unit, build, tipos). Ideal antes de cada commit |
| `node scripts/run-tests.mjs --skip-e2e` | Todo menos las pruebas contra base de datos |
| `node scripts/run-tests.mjs --skip-build` | Iteración rápida sin compilar |
| `node scripts/run-tests.mjs --skip-ui` | Sin los recorridos de navegador (Playwright) |
| `node scripts/run-tests.mjs --list` | Lista los pasos y sale |

Los pasos que necesitan Postgres **se saltan con aviso** si no está disponible, así el
comando sirve igual en una máquina recién clonada. Para que corran todos basta con la base:

```bash
docker compose up -d postgres                 # Postgres en el puerto 5433 del host
node scripts/run-tests.mjs                    # desde la raíz del repositorio
```

La primera vez, instala también el navegador de Playwright:
`cd e2e && npm install && npx playwright install chromium`.

## 2. Qué hay en cada suite

| Suite | Comando directo | Qué cubre | Necesita |
|---|---|---|---|
| Unitarias backend | `cd backend && npx jest` | Reglas puras y servicios con Prisma simulado: auth, ciclo de vida de retos, regla de FC, importación, finanzas, puntaje, CORS, modo de subida | — |
| E2E backend | `cd backend && npm run test:e2e` | Contratos HTTP reales contra Postgres: flujo principal, ciclo de vida, regla de FC, finanzas, puntaje, importación desde Sheets | Postgres |
| Unitarias web | `cd frontend && npm test` | Helpers de fechas (días calendario, fin de reto inclusivo) y tema: resolución, script previo a la hidratación y contraste de las paletas de `globals.css` | — |
| Scripts de la raíz | `node --test "scripts/lib/*.test.mjs"` | El supervisor del servicio único (`scripts/lib/supervisor.mjs`) con hijos falsos: orden de arranque, fallo de migración, espera de la API, apagado por señales, aislamiento de secretos, `TRUST_PROXY` y el aviso de `connection_limit` | — |
| Tipos y lint | `npx tsc --noEmit -p .` / `npm run lint` | Tipos del frontend, reglas de estilo de ambos proyectos | — |
| Builds | `npm run build` (en cada proyecto) | Que compile lo que se despliega | — |
| Sesiones paralelas | `node scripts/parallel-session-test.mjs` | Recorrido funcional de punta a punta con dos sesiones simultáneas (admin y participante) sobre datos del seed | API + seed |
| Recorridos de UI | `cd e2e && npm test` | Navegador real sobre la app: sesión, renovación de tokens y rutas protegidas, subida de archivos con la regla de FC, validación con override, resumen financiero, selector de retos, reglas de puntaje e importación. Ver [`e2e-playwright.md`](./e2e-playwright.md) | API + frontend + seed |
| Capturas de la guía | `cd e2e && npx playwright test -c playwright.guide.config.ts` | Arma un reto de demostración, verifica cada pantalla y regenera `docs/guia-capturas/` | API + frontend + seed |
| Catálogo de casos | `node scripts/validate-test-cases.mjs` | Corre unitarias, e2e de API, UI, capturas y sesiones; cruza cada caso de `docs/qa/catalog.mjs` con sus pruebas y regenera el catálogo, el CSV y el reporte | Postgres + seed |

### Suites unitarias del backend (`backend/src/**/*.spec.ts`)

| Archivo | Cubre |
|---|---|
| `auth/auth.service.spec.ts` | Registro, login, hash Argon2, refresh |
| `challenges/challenges.service.spec.ts` | Activación (DRAFT→ACTIVE, idempotencia, 400 en cerrado), lista de activos, reto por defecto, marcado de pago |
| `challenges/results.service.spec.ts` | Ranking, ganadores, premiación manual, payout y reglas de puntaje configurables |
| `challenges/scoring.spec.ts` | Fórmula de puntaje, calificación y desempates (`DRAW`, `TOTAL_KM`, `SHARE_ALL`) |
| `challenges/enrollment.spec.ts` | Regla de inscripción compartida: nuevos, ya inscritos, inactivos y desconocidos, ids repetidos, sin datos de pago, carrera con otra inscripción |
| `challenges/finance.service.spec.ts` | Estados de pago, comprobante por revisar y estado de pago propio, totales esperado/recaudado/pendiente, cobertura y reparto del premio |
| `activities/activities.service.spec.ts` | Regla de FC, derivación de la captura, override de validación, `heartRateCompliant` |
| `import/import.service.spec.ts` | Validación de filas, plantilla, advertencias de FC, lectura de hojas de cálculo |
| `import/sheets-auth.spec.ts` | Firma del JWT de cuenta de servicio, canje y caché del token |
| `import/sheets.client.spec.ts` | URLs de la API de Sheets y mapeo de errores (403/404/400) |
| `upload/upload.service.spec.ts` | Simulador local en dev y su bloqueo en producción |
| `common/cors.spec.ts` | Orígenes permitidos y bloqueo del comodín en producción |

### Suites e2e del backend (`backend/test/*.e2e-spec.ts`)

| Archivo | Cubre |
|---|---|
| `app.e2e-spec.ts` | Salud, registro, login, perfil, RBAC básico |
| `challenge-lifecycle.e2e-spec.ts` | Varios retos activos, lista de activos, reto por defecto, actividades por reto |
| `activity-heart-rate.e2e-spec.ts` | Rechazos por regla de FC, override con nota, reto sin regla |
| `challenge-renewal.e2e-spec.ts` | Inscripción en bloque (`BULK:`): lista mixta, repetición, ids repetidos, límites, roles, reto cerrado y borrador, alta individual de inactivos |
| `challenge-finance.e2e-spec.ts` | Resumen financiero, estados de pago, cola de comprobantes, payout, permisos |
| `challenge-scoring.e2e-spec.ts` | Puntaje configurable, mínimo para calificar, desempates, validación de configuración |
| `import-sheet.e2e-spec.ts` | Importación desde Google Sheets con un cliente falso (CI no habla con Google) |
| `activity-photo-access.e2e-spec.ts` | Privacidad de las fotos de actividad en modo local (`PHOTO:`): firma según la elección, foto privada fuera de la ruta estática, miniaturas y vista con enlaces que vencen, 403/404 y cambio de privacidad solo volviendo a subir |
| `payment-proof-access.e2e-spec.ts` | Comprobantes privados en modo local (`PROOF:`): ruta estática bloqueada, enlace temporal para el dueño y el admin, 403/404, enlace vencido o alterado y respuestas sin URL ni id |

Cada suite e2e crea sus propios datos con un año propio (2096 a 2201) y los borra al
terminar, así que se pueden correr muchas veces sobre la misma base sin ensuciarla.

## 3. Integración continua

`.github/workflows/ci.yml` corre en cada push y PR contra `main` y `develop`:

- **Backend**: `npm ci`, `prisma generate`, `prisma migrate deploy` sobre un Postgres de
  servicio, `npm run lint`, `npm run build`, `npm test`, `npm run test:e2e`.
- **Frontend**: `npm ci`, `npm run lint`, `npm run build`.
- **E2E de UI**: Postgres de servicio, migraciones, seed, build de backend y frontend,
  Chromium y los recorridos de Playwright. Si falla, sube el informe HTML como artefacto.

Configuración común de los tres jobs:
- **Imagen fija `ubuntu-24.04`.** `ubuntu-latest` cambia de versión sin aviso.
- **Node 22**, igual que el entorno local. Node 20 ya no tiene soporte.
- **Actions en su versión 7** (`checkout`, `setup-node`, `upload-artifact`), que corren sobre
  Node 24.
- **Tiempo máximo por job:** 20 min el backend, 15 el frontend y 30 el E2E. Un job colgado falla
  en vez de quedar en cola.
- **Cancelación en PR:** un push nuevo a un PR cancela su corrida anterior. En `main` y `develop`
  cada push corre completo.

Las ramas `main` y `develop` están protegidas: los tres jobs (**Backend**, **Frontend** y **E2E
de UI**) tienen que estar en verde para fusionar.

**Si un job queda cancelado sin haber corrido** (sin runner asignado, 0 pasos), es una falla de
GitHub al asignar el runner, no del código. Se relanza con "Re-run failed jobs" o
`gh run rerun <id> --failed`, y no se fusiona hasta que los tres estén en verde. Pasó una vez en
el PR #52: el relanzamiento quedó en verde.

La validación de OpenSpec (`openspec validate --all --strict`) se corre con la CLI fijada en la 1.14.0:
`npx --yes @fission-ai/openspec@1.14.0 validate --all --strict` (la CI no la invoca).

## 4. Cuando algo falla

| Síntoma | Causa habitual | Salida |
|---|---|---|
| `P1001: Can't reach database server` | Postgres apagado o puerto ocupado | `docker compose up -d postgres` (expone 5433) |
| E2E fallan con datos raros | Base con datos de una corrida interrumpida | `cd backend && npx prisma migrate reset` y luego `npm run prisma:seed` |
| `429 Too Many Requests` en scripts | Límite de 5 logins por minuto por IP | Espera un minuto; reutiliza el token en vez de re-loguear |
| El frontend sirve 404 de sus propios chunks | Se corrió `npm run build` con `next dev` abierto | Detén el dev server, borra `.next` y vuelve a arrancar |
| Sesiones paralelas se salta | No hay base de datos, así que el corredor no pudo levantar la API | `docker compose up -d postgres` |
| `webServer was not able to start` en Playwright | Falta compilar backend o frontend | `npm run build` en cada proyecto |

## 5. Cobertura actual y huecos conocidos

| Capa | Estado |
|---|---|
| Reglas de negocio del backend | Cubiertas por unitarias y e2e |
| Contratos HTTP y RBAC | Cubiertos por e2e |
| Recorrido funcional completo | Cubierto por `parallel-session-test.mjs` |
| Interfaz web | Cubierta por Playwright (`e2e/`): 93 recorridos (incluidos el modo claro/oscuro, los retos cerrados, el encabezado en escritorio y móvil, editar retos, retirar actividades, pagos parciales, el presupuesto automático y la privacidad de emails y pagos el código de soporte en los errores , los formatos de subida, el cierre asistido y la cola de comprobantes con el estado de pago propio, y la tarjeta de hoy con los avisos de fecha de la subida, los comprobantes con enlace temporal y la privacidad de cada foto de actividad) y 27 pruebas de la suite de capturas, sobre navegador real |
| Trazabilidad | Los 186 casos de `docs/qa/` están enlazados a 1067 pruebas; ninguna prueba queda sin caso |
| Componentes del frontend aislados | **Sin pruebas unitarias**: la UI se verifica de punta a punta, no por componente |
| Subida de archivos | Cubierta de punta a punta contra el simulador local; **la subida real a Cloudinary** requiere credenciales y se verifica manualmente |
| Lectura real de Google Sheets | **Sin cobertura automatizada**: e2e usa un cliente falso; el camino real requiere una cuenta de servicio |
| Avisos en dependencias de desarrollo | **Riesgo aceptado en el frontend:** 7 avisos altos de `braces` ≤ 3.0.3 (GHSA-vfj7-8cjw-p6xm) que llegan por Tailwind 3 (`chokidar`, `fast-glob`) y por `@next/eslint-plugin-next` (fija `fast-glob` 3.3.1 incluso en su última versión), y desde el 5 oct 2 moderados de `postcss-selector-parser` < 7.1.6 (GHSA-rj75-hqrm-r3gf, vía `postcss-nested` de Tailwind 3; solo se corrige con Tailwind 4). No existe `braces` corregido, solo corre en máquinas de desarrollo y en la CI contra los patrones del propio repositorio, y producción tiene 0 avisos. Revisar cuando se publique un `braces` corregido, cuando el plugin de Next deje `fast-glob` o al migrar a Tailwind 4 junto con Next 16. Backend y e2e: 0 avisos |

Si en el futuro se agregan pruebas de componentes aislados, el lugar natural es Vitest más
Testing Library, y el corredor ya tiene dónde enchufarlas.

## 6. Registro de ejecuciones

Cada release se valida corriendo la batería completa en local antes de desplegar. Se anota
aquí la versión, la fecha, el entorno y el resultado por suite.

### 2026-12-22 · v1.16.1 contra PostgreSQL 18.6 (verificación previa al despliegue en Seenode)

Seenode dejó de ofrecer PostgreSQL 16 (la 16.15 figura deshabilitada) y solo queda la 18.6, así que se comprobó
que la aplicación y las migraciones funcionan en esa versión. Sin cambios de código ni de datos.
Entorno: Windows 11, Node 22.23.1, contenedor `postgres:18-alpine` (PostgreSQL 18.6, puerto 5433, volumen
descartable) en lugar del 16 habitual; `develop` en `55daa31`.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde** (migraciones con `prisma migrate deploy`,
pruebas e2e de la API, sesiones paralelas y recorridos de Playwright incluidos). Una primera corrida dio 11 de 13:
las sesiones paralelas y Playwright fallaron con 401 al iniciar sesión como administrador porque la base nueva no
tenía los datos semilla; tras `npx prisma migrate reset --force` se repitió entera y pasó.

**No cubre:** el servicio de Seenode en sí (sigue sin cuenta cargada), ni el validador del catálogo, que no se
corrió porque no cambió código. La CI sigue usando PostgreSQL 16.

### 2026-12-04 · v1.16.1 (rama `release/1.16.1`, desde `develop` con #130 y #131)

Sale para publicar la imagen: `publish-image.yml` falló con el tag `v1.16.0` por CVE-2026-137199 (npm de la imagen
base), que `.trivyignore` exceptúa hasta el 2027-01-15. Sin migraciones ni cambios en el código de la aplicación.
Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433). Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes del validador. `npm ci` en `backend/`, `frontend/` y
`e2e/`; `npm audit --omit=dev`: 0 avisos en los tres. Escaneo de secretos sin hallazgos.

**Batería** (`node scripts/run-tests.mjs`): **14 de 14 pasos en verde**. Una primera corrida dio 13 de 14: falló
el recorrido «un access token vencido se renueva solo con el refresh token» (92 de 93). En la traza, el pedido a
`/auth/refresh` quedó sin respuesta, disparado antes de la recarga de la página; se repitió la batería entera con la
base reiniciada, sin cambiar código. La prueba puede volver a fallar por esa carrera.

**Catálogo** (`node scripts/validate-test-cases.mjs`, commit `bf1205e`): **186 de 186 casos aprobados** (183
automatizados, 3 manuales) con 1067 pruebas y 0 fallidas; "Pruebas sin caso: 0". `openspec validate --all --strict`
(CLI 1.14.0): 20 de 20. No se archiva ningún cambio: siguen activos `single-service-deploy` y
`edit-pending-activity`.

**Pendiente:** comprobar tras el tag que `publish-image.yml` publica la imagen (no se puede probar antes), y las
verificaciones en la cuenta real ya anotadas para la 1.16.0.

### 2026-12-03 · v1.16.0 con comprobantes y fotos privadas (#127 y #128)

La 1.16.0 verificada el 2026-12-02 no llegó a etiquetarse; se le suman estos dos cambios antes de publicarla.
Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433). Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes del validador. Sin migraciones, dependencias ni
variables nuevas. `npm ci` en `backend/`, `frontend/` y `e2e/`; `npm audit --omit=dev`: 0 avisos en los tres.

**Batería** (`node scripts/run-tests.mjs`): **14 de 14 pasos en verde** a la primera.

**Catálogo** (`node scripts/validate-test-cases.mjs`, commit `87cfc4d`): **186 de 186 casos aprobados** (183
automatizados, 3 manuales) con 1067 pruebas y 0 fallidas; "Pruebas sin caso: 0". `openspec validate --all --strict`
(CLI 1.14.0): 20 de 20, tras archivar `private-payment-proofs` y `private-activity-photos`. Siguen activos
`single-service-deploy` y `edit-pending-activity`, que no forman parte de esta versión.

**Pendiente en la cuenta real** (no automatizable): los dos conteos de archivos públicos y las verificaciones V6 a
V16 de [`runbook-despliegue.md`](./runbook-despliegue.md) (tarea 5.6 de cada cambio archivado).

### 2026-12-03 · rama `feature/private-activity-photos-impl` (fotos de actividad privadas)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433). Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes del validador. Sin migraciones, dependencias ni
variables nuevas.

**Batería** (`node scripts/run-tests.mjs`): **14 de 14 pasos en verde**. `npm audit --omit=dev` en `backend/`,
`frontend/` y `e2e/` con 0 avisos.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **186 de 186 casos aprobados** (183 automatizados, 3
manuales) con 1067 pruebas y 0 fallidas: unitarias del backend 501, unitarias de la web 102, e2e de API 238,
recorridos de UI 93, capturas de la guía 27, sesiones paralelas 70 y scripts de la raíz 36; "Pruebas sin caso: 0".
La primera corrida falló la captura "formulario de subida bloqueado y listo" (TC-ACT-18): el localizador
`[role="status"]` pasó a encontrar también las regiones de aviso de privacidad; se acotó y la corrida siguiente
quedó en verde. Casos nuevos: TC-UP-12 a TC-UP-14, TC-ACT-32 a TC-ACT-35 y TC-SEC-18. Capturas de la guía
actualizadas: 13, 14 y 15 (cola de validación). `openspec validate --all --strict` (CLI 1.14.0): 23 de 23.

**Pendiente en la cuenta real** (no automatizable, antes de la primera foto real): verificaciones V10 a V16 y el
conteo previo de fotos públicas, según [`runbook-despliegue.md`](./runbook-despliegue.md).

### 2026-12-03 · rama `feature/private-payment-proofs` (comprobantes privados)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433). Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes del validador. Sin migraciones ni variables nuevas.

**Batería** (`node scripts/run-tests.mjs`): **14 de 14 pasos en verde**. Una primera corrida dio 13 de 14: el
recorrido "un reto gratuito dice que no tiene cuota y no ofrece subir comprobante" contaba cualquier botón con
"comprobante", y "Ver comprobante cargado" pasó de enlace a botón; se acotó el localizador a los botones de subida y se
repitió entera. `rtk proxy npx tsc --noEmit -p .` en `backend/` sin errores y `npm audit --omit=dev` en `backend/`,
`frontend/` y `e2e/` con 0 avisos.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **178 de 178 casos aprobados** (175 automatizados, 3
manuales) con 1018 pruebas y 0 fallidas: unitarias del backend 472, unitarias de la web 97, e2e de API 229,
recorridos de UI 89, capturas de la guía 27, sesiones paralelas 70 y scripts de la raíz 34; "Pruebas sin caso: 0".
Casos nuevos: TC-UP-10, TC-UP-11, TC-FIN-10, TC-FIN-11 y TC-SEC-17. `openspec validate --all --strict` (CLI 1.14.0):
22 de 22.

**Pendiente en la cuenta real** (no automatizable, antes del primer comprobante real): verificaciones V6 a V9 y el
conteo previo de comprobantes anteriores, según [`runbook-despliegue.md`](./runbook-despliegue.md).

### 2026-12-02 · v1.16.0 (rama `release/1.16.0` al día con `develop` 50abc72, #122 a #126)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433). Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes del validador. Sin migraciones. `npm ci` en
`backend/`, `frontend/` y `e2e/`; `npm audit --omit=dev`: 0 avisos en los tres.

**Batería** (`node scripts/run-tests.mjs`): **14 de 14 pasos en verde** a la primera.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **173 de 173 casos aprobados** (170 automatizados,
3 manuales) con 971 pruebas y 0 fallidas; "Pruebas sin caso: 0". `openspec validate --all --strict` (CLI
1.14.0): 19 de 19, tras archivar `ci-publish-ghcr-image` (con su sección 4, de verificación posterior al tag,
sin marcar a propósito) y `node22-base-image`. `single-service-deploy` sigue activo a la espera de la fase 1
de Seenode. No se repitieron los contenedores: la evidencia es la de la entrada de
`feature/node22-base-image`.

### 2026-12-02 · rama `feature/node22-base-image` (imágenes sobre Node 22 fijado por digest)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Docker 29.10.1. Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes del validador. Sin migraciones. Digest del índice
multiplataforma de `node:22-bookworm-slim`:
`sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`.

**Batería** (`node scripts/run-tests.mjs`): **14 de 14 pasos en verde**. Una primera corrida falló en el login de
Playwright porque el árbol de trabajo nuevo no tenía `frontend/.env.local`; se copió y se repitió entera.
`rtk proxy npx tsc --noEmit -p .` en `backend/` sin errores y `npm audit --omit=dev` en `backend/`, `frontend/` y
`e2e/` con 0 avisos.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **173 de 173 casos aprobados** (170 automatizados, 3
manuales) con 971 pruebas y 0 fallidas; "Pruebas sin caso: 0". `openspec validate --all --strict` (CLI 1.14.0):
21 de 21.

**Contenedores:** `Dockerfile.single-service` y `backend/Dockerfile` compilan y `node -v` imprime `v22.23.5` en
ambos. Imagen del servicio único con `--memory=512m --cpus=0.2` en el puerto 3000, contra una base temporal en el
Postgres local (eliminada al terminar):

- `TC-SEC-16`: sin `TRUST_PROXY` y con `1`, `single-service-smoke.mjs` da `OK` (exit 0); con `0` falla "otro
  cliente no comparte el límite" y con `2` falla la entrada falsa (exit 1 en ambos, como se espera). Sin
  reinicios ni OOM.
- `TC-HEALTH-07`: `/` y `/api/health` 200, healthcheck `healthy`, usuario `node`, 143 MiB de 512; con SIGTERM los
  logs muestran "Conexión a la base cerrada" y "cierre ordenado" y el contenedor sale con 0 en 0,5 s.
- `TC-HEALTH-08`: al matar la API o la web (SIGKILL), el supervisor informa qué proceso terminó, detiene al otro
  y el contenedor sale con 1 en menos de 1 s.

En el primer intento Prisma dio P1001 contra `host.docker.internal` (también sin límites de CPU) mientras la IPv4
directa respondía. No se volvió a reproducir: 32 de 32 `migrate deploy`/`status` conectaron, con la imagen nueva
y con una de control sobre `node:20-bookworm-slim`, y el humo completo pasó. La causa no quedó determinada.

### 2026-11-24 · v1.16.0 (rama `release/1.16.0`, desde `origin/develop` con #121)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Docker Desktop. Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes del validador. Sin migraciones.
`npm audit --omit=dev` en `backend/`, `frontend/` y `e2e/`: 0 avisos en los tres.

**Batería** (`node scripts/run-tests.mjs`): **14 de 14 pasos en verde**.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **173 de 173 casos aprobados** (170 automatizados,
3 manuales) con 971 pruebas y 0 fallidas: unitarias del backend 442, unitarias de la web 92, e2e de API 221,
recorridos de UI 86, capturas de la guía 27, sesiones paralelas 70 y scripts de la raíz 33; "Pruebas sin
caso: 0". La primera corrida del validador falló `07-theme.spec.ts` (TC-UI-09, el intermitente ya anotado); la
segunda, tras reiniciar la base, quedó en verde. `openspec validate --all --strict` (CLI 1.14.0 fijada): 19 de 19.

**Build de producción y contenedor** (primera verificación tras fusionar #117 y #120): `NODE_ENV=production node
scripts/build-prod.mjs`: `Build OK` (genera `backend/dist-seed/`; el script informa `backend/` 220 MB y
`frontend/` 324 MB por tamaño de archivos). `docker build -f Dockerfile.single-service` en 1 min 26 s;
`docker run --memory=512m --cpus=0.2` (puerto 3010, base local por `host.docker.internal:5433`, secretos
descartables): `du -sh` dentro de la imagen `backend/` 171 MB y `frontend/` 369 MB (540 MB entre los dos, de los
750 MB del plan); healthcheck `healthy`, 0 reinicios, 146 MiB de 512 MiB tras la prueba de humo.
`single-service-smoke.mjs http://localhost:3010 --skip-limit`: `OK` con 3 comprobaciones omitidas (el límite de
login no se verificó). `npm run seed:prod` dentro del contenedor: crea el administrador y omite los datos de demo.
Contenedor e imagen eliminados al terminar.

### 2026-11-23 · rama `fix/deploy-smoke-build` (`--skip-limit` y `npm ci --include=dev`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Docker 29.9.3. Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes del validador. Sin migraciones.

**Batería** (`node scripts/run-tests.mjs`): **14 de 14 pasos en verde**.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **173 de 173 casos aprobados** (170 automatizados,
3 manuales) con 971 pruebas y 0 fallidas: unitarias del backend 442, unitarias de la web 92, e2e de API 221,
recorridos de UI 86, capturas de la guía 27, sesiones paralelas 70 y scripts de la raíz 33 (8 nuevas respecto de
develop: `build-steps`, `smoke-options` y `smoke-limit-cases`, enlazadas a TC-HEALTH-07); "Pruebas sin caso: 0".
La primera corrida del validador falló `07-theme.spec.ts` (TC-UI-09, el intermitente ya anotado); la segunda,
tras reiniciar la base, quedó en verde. `openspec validate --all --strict` (CLI 1.14.0 fijada): 19 de 19.

**Contenedor** (`docker build -f Dockerfile.single-service -t reto-single .`, `docker run --memory=512m
--cpus=0.2`, puerto 3010): `du -sh` dentro de la imagen: `backend/` 171 MB y `frontend/` 369 MB, igual que antes
del cambio (`--include=dev` no altera el tamaño: el `npm prune --omit=dev` posterior deja solo producción);
healthcheck `healthy`. `single-service-smoke.mjs http://localhost:3010`: `OK` completo. Con `--skip-limit`: `OK`
con 3 comprobaciones omitidas y el aviso de que el límite de login no se verificó. Compilación con
`NODE_ENV=production node scripts/build-prod.mjs` en el árbol de trabajo: `Build OK`.

### 2026-11-24 · rama `fix/seed-prod` (seed del administrador en producción, tras fusionar `origin/develop` con `next` 15.5.29)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433). Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes del validador. Sin migraciones.

**Batería** (`node scripts/run-tests.mjs`): **14 de 14 pasos en verde**.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **173 de 173 casos aprobados** (170 automatizados,
3 manuales) con 963 pruebas y 0 fallidas: unitarias del backend 442, unitarias de la web 92, e2e de API 221,
recorridos de UI 86, capturas de la guía 27, sesiones paralelas 70 y scripts de la raíz 25; "Pruebas sin
caso: 0". `openspec validate --all --strict` (CLI 1.14.0 fijada): 19 de 19.

### 2026-11-18 · rama `feature/single-service-deploy` (servicio único, PR 1 de código)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Docker 29.9.3. Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes de cada corrida del validador. Sin
migraciones. La batería pasa de 13 a 14 pasos (nuevo: `repo:scripts`, `node --test "scripts/lib/*.test.mjs"`).

**Batería** (`node scripts/run-tests.mjs`): **14 de 14 pasos en verde**.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **173 de 173 casos aprobados** (170 automatizados,
3 manuales) con 960 pruebas y 0 fallidas: unitarias del backend 442, unitarias de la web 92, e2e de API
221, recorridos de UI 86, capturas de la guía 27, sesiones paralelas 70 y scripts de la raíz 22 (suite
nueva `repo` del validador); "Pruebas sin caso: 0". La primera corrida del validador falló `07-theme.spec.ts`
(TC-UI-09, fondo en modo claro), el intermitente ya anotado, y un enlace roto por un título con codificación
mala (corregido); la segunda quedó en verde. `openspec validate single-service-deploy --strict`: válido;
`openspec validate --all --strict` con la CLI 1.14.0 fijada (`npx --yes @fission-ai/openspec@1.14.0 validate --all --strict`):
19 de 19, comprobado tras fusionar `origin/develop` (la CLI 2.0.0 daba 4 de 19 por requisitos largos de specs ajenos).

**Contenedor** (`docker build -f Dockerfile.single-service -t reto-single .`, `docker run --memory=512m
--cpus=0.2` contra la base local por `host.docker.internal:5433` con `connection_limit=5` y secretos
descartables; el puerto 3000 del host lo ocupa otro proyecto, así que se publicó el 3010):
- Build: 231 s en esta máquina. Disco dentro de la imagen, primera medición (`du -sh`): `backend/` 171 MB y
  `frontend/` 579 MB (`node_modules` 501 MB, de los que 273 MB son `@next`: Next instala los binarios SWC de
  glibc y de musl, 137 MB cada uno) más `.next` 78 MB: **750 MB entre los dos, justo el límite del plan**.
  Tras la revisión, `build-prod.mjs` borra los SWC de la otra libc y `frontend/.next/cache`: `backend/` 171 MB y
  `frontend/` 369 MB (`node_modules` 365 MB, `.next` 3,7 MB), **540 MB entre los dos** (el script informa 140 MB y
  337 MB por tamaño de archivos, sin bloques). La imagen corre como usuario `node`, el healthcheck queda
  `healthy`, sin reinicios, 118 MiB de memoria y sin referencias a `@next/swc` en los logs; la prueba de humo
  sigue en `OK`.
- Memoria: pico de arranque 130 MiB y 125 a 132 MiB tras la prueba de humo, de 512 MiB; sin reinicios.
- `node scripts/single-service-smoke.mjs http://localhost:3010`: sin `TRUST_PROXY` (default 1) y con 1,
  `OK`; con `TRUST_PROXY=2` falla "una entrada falsa a la izquierda de X-Forwarded-For no evade el límite";
  con `0`, "otro cliente no comparte el límite". La primera versión del diseño decía 2 y la prueba de humo lo
  refutó: Next 15.5.28 reenvía `X-Forwarded-For` sin añadir su salto (D5 revisado a 1).
- `docker kill --signal=SIGTERM`: logs con "Conexión a la base cerrada" y "cierre ordenado", código 0.
  Un `SIGKILL` a la API dentro del contenedor: el supervisor registra "el proceso api terminó (señal SIGKILL)" y el
  contenedor sale con 1 en menos de 2 s.
- Sin `API_INTERNAL_URL` el build de la web (paso de la batería) no añade la reescritura de `/api`, y los
  puertos 3002/3005 quedaron igual.

### 2026-11-09 · v1.15.0 (rama `release/1.15.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433). Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes del validador. Release minor con la
migración `add_activity_rejection_history` (la primera desde la 1.4.0): reenviar una actividad rechazada
(PR #108 API y #109 web). `npm audit --omit=dev`: 0 avisos en backend, frontend y e2e.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde** a la primera.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **169 de 169 casos aprobados** (167
automatizados, 2 manuales) con 930 pruebas y 0 fallidas: unitarias del backend 440, unitarias de la web
86, e2e de API 221, recorridos de UI 86, capturas de la guía 27 y sesiones paralelas 70;
"Pruebas sin caso: 0". `openspec validate --all --strict`: 18 de 18 (el cambio `resubmit-rejected-activity-2`
quedó archivado y `edit-pending-activity` rebasado sobre él, solo documentos).

### 2026-11-08 · rama `feature/resubmit-rejected-activity-2-web` (reenviar una rechazada, web)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433). Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y antes de cada corrida del validador. Sin
migraciones ni cambios de API: es el PR 2 del cambio (web, caso TC-UI-15 y guía 4.6).

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**. Un primer intento falló el
formato de Prettier de los dos archivos nuevos (corregido con `format.mjs --write`) y, en los
recorridos, la página Validar a 375 px se desbordaba 47 px por la tercera insignia de la tarjeta (los
chips ahora pasan a otra línea); la corrida completa siguiente quedó en verde.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **169 de 169 casos aprobados** (167
automatizados, 2 manuales) con 930 pruebas y 0 fallidas: unitarias del backend 440, unitarias de la web
86, e2e de API 221, recorridos de UI 86, capturas de la guía 27 y sesiones paralelas 70;
"Pruebas sin caso: 0". Una corrida del validador falló `07-theme.spec.ts` (TC-UI-09, fondo en modo
claro), el mismo intermitente ya anotado el 7 nov; pasó sola en la corrida siguiente sin cambios de
código. `openspec validate --all --strict`: 18 de 18.

### 2026-11-07 · rama `feature/resubmit-rejected-activity-api` (reenviar una rechazada, API y migración)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433). Base reiniciada con
`npx prisma migrate reset --force` antes de la batería y otra vez antes del validador. Trae la migración
`add_activity_rejection_history` (aditiva, con relleno idempotente): respaldo previo con
`node scripts/db-backup.mjs` en `OK`, `migrate reset` y `migrate deploy` sobre base limpia aplicados, y
relleno de recuperación ejecutado dos veces sobre una rechazada nueva (una entrada y luego ninguna).

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **168 de 168 casos aprobados** (166
automatizados, 2 manuales) con 919 pruebas y 0 fallidas: unitarias del backend 440, unitarias de la web
79, e2e de API 221, recorridos de UI 82, capturas de la guía 27 y sesiones paralelas 70;
"Pruebas sin caso: 0". La primera corrida del validador falló una vez `07-theme.spec.ts` (fondo
transparente en modo claro, TC-UI-09); pasó sola y en la corrida completa siguiente, sin cambios de
código (la rama no toca la web). `openspec validate --all --strict`: 18 de 18. `npm audit --omit=dev`:
0 avisos en el backend.

### 2026-11-07 · v1.14.0 (rama `release/1.14.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de la batería y otra vez antes
del validador. Se archivaron `close-dialog-modal`, `instant-token-revocation`, `login-timing-parity`,
`validation-queue-filters` y `db-backup-verify` (`edit-pending-activity` sigue activo); la versión pasa
a 1.14.0 (minor) sin migraciones, dependencias ni variables nuevas. Los PR #97, #98, #101, #102, #103 y
#104 se verificaron individualmente (batería, validador y CI de cada uno) y aquí se verifican en
conjunto sobre `develop` más el archivo y la versión.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**, sin fallos intermitentes.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **165 de 165 casos aprobados** (163
automatizados, 2 manuales) con 873 pruebas y 0 fallidas: unitarias del backend 409, unitarias de la web
79, e2e de API 206, recorridos de UI 82, capturas de la guía 27 y sesiones paralelas 70;
"Pruebas sin caso: 0". `openspec validate --all --strict`: 17 de 17. `npm audit --omit=dev`: 0 avisos
en backend, frontend y e2e.

### 2026-10-29 · v1.13.0 (rama `release/1.13.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de la batería y otra vez antes
del validador. Se archivaron `effective-session-checks`, `my-progress-card`, `bulk-payment-marking` y
`admin-password-reset`; la versión pasa a 1.13.0 (minor) sin migraciones, dependencias ni variables
nuevas. Los PR #89 a #94 se verificaron individualmente (batería, validador y CI de cada uno) y aquí
se verifican en conjunto sobre `develop` más el archivo y la versión.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**, sin fallos intermitentes.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **159 de 159 casos aprobados** (158
automatizados, 1 manual) con 851 pruebas y 0 fallidas: unitarias del backend 395, unitarias de la web
78, e2e de API 201, recorridos de UI 80, capturas de la guía 27 y sesiones paralelas 70;
"Pruebas sin caso: 0". `openspec validate --all --strict`: 16 de 16 (14 antes; entran los specs
`session-validity` y `user-administration`). `npm audit --omit=dev`: 0 avisos en backend, frontend y e2e.

### 2026-10-28 · v1.12.1 (rama `release/1.12.1`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de la batería y otra vez antes
del validador. Se archivó `renewal-hardening`; la versión pasa a 1.12.1 (parche) y no hay migraciones,
dependencias ni variables nuevas.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**, sin fallos intermitentes.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **149 de 149 casos aprobados** (148
automatizados, 1 manual) con 789 pruebas y 0 fallidas: unitarias del backend 375, unitarias de la web
62, e2e de API 179, recorridos de UI 77, capturas de la guía 26 y sesiones paralelas 70;
"Pruebas sin caso: 0". `openspec validate --all --strict`: 14 de 14 (el cambio ya está archivado).

**Dependencias:** `npm audit --omit=dev` en 0 avisos en backend, frontend y e2e.

### 2026-10-28 · cambio `renewal-hardening` (rama `feature/renewal-hardening`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada antes de la batería y otra vez antes del validador. Sin migraciones ni
dependencias nuevas; `npm audit --omit=dev` en 0 avisos en backend, frontend y e2e.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde** (una primera corrida falló por
un mock de `createMany` y un orden de Tab mal supuesto en la prueba nueva; corregidos).

**Catálogo** (`node scripts/validate-test-cases.mjs`): **149 de 149 casos aprobados** (148
automatizados, 1 manual) con 789 pruebas y 0 fallidas: unitarias del backend 375, unitarias de la web
62, e2e de API 179, recorridos de UI 77, capturas de la guía 26 y sesiones paralelas 70;
"Pruebas sin caso: 0". `openspec validate --all --strict`: 15 de 15. En una primera corrida del
validador falló una vez el recorrido de renovación transparente del token (TC-AUTH-10/14) por un
tiempo de espera y pasó en la siguiente, sin cambios de código.

### 2026-10-27 · v1.12.0 (rama `release/1.12.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de la batería y otra vez antes
del validador. Se archivó `account-self-service` (spec nuevo con Purpose real); la versión pasa a 1.12.0
y no hay migraciones ni dependencias nuevas.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**, sin fallos intermitentes.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **148 de 148 casos aprobados** (147
automatizados, 1 manual) con 777 pruebas y 0 fallidas: unitarias del backend 375, unitarias de la web
56, e2e de API 177, recorridos de UI 73, capturas de la guía 26 y sesiones paralelas 70;
"Pruebas sin caso: 0". `openspec validate --all --strict`: 14 de 14.

**Dependencias:** `npm audit --omit=dev` en 0 avisos en backend, frontend y e2e.

### 2026-10-20 · v1.11.0 (rama `release/1.11.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de la batería y otra vez antes
del validador. La rama fusiona `feature/challenge-renewal` (inscripción en bloque y renovación mensual),
`feature/resubmit-rejected-activity` (retirar una actividad rechazada) y `chore/agent-docker-rule`;
los conflictos de documentación y del catálogo se resolvieron conservando ambos lados y los
generados se regeneraron con el validador.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **144 de 144 casos aprobados** (143
automatizados, 1 manual) con 739 pruebas ejecutadas y 0 fallidas: unitarias del backend 356, unitarias
de la web 49, e2e de API 167, recorridos de UI 72, capturas de la guía 25 y sesiones paralelas 70;
"Pruebas sin caso: 0".

**Dependencias:** `npm audit --omit=dev` en 0 avisos en backend, frontend y e2e. Sin migraciones. `next` y `eslint-config-next` pasan a 15.5.28 en el frontend (GHSA-2464-fhr4-w9xw y GHSA-p3m5-59mp-jv5r): el 20 oct el aviso no existía, apareció el 23 oct y la CI lo detectó; el 24 oct aparecieron además avisos de `multer` (ahora 2.5.0 con `overrides`), `body-parser` (2.4.0) y `zod` (se quitó del frontend, sin uso); se refrescó la rama con `develop` y con el fix y se volvió a verificar el 24 oct. El 27 oct se fusionó de nuevo `develop` (PR #73 a #79 ya fusionados): el árbol de código coincide con `develop` salvo la versión 1.11.0 y la batería dio 13 de 13 y el catálogo 144 de 144 (739 pruebas); en una primera corrida del validador falló una vez el recorrido de la cola de comprobantes (TC-FIN-09) y pasó solo y en la corrida completa siguiente, sin cambios de código.
El archivo de OpenSpec creó los specs `challenge-enrollment` y `challenge-renewal` con Purpose real
y actualizó `activity-withdrawal`; `openspec validate --all --strict` pasa (13 de 13).

### 2026-10-27 · rama `feature/account-self-service` (Mi cuenta)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de la batería y otra vez antes
del validador. La web se compila con `frontend/.env.local` (`NEXT_PUBLIC_API_URL` a la API de pruebas
en 3002); una primera corrida desde un worktree sin ese archivo falló en el inicio de sesión de
Playwright ("No se pudo conectar al servidor") y no era un defecto del código.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde** (incluye `09-header-layout`,
TC-UI-10, con "Mi cuenta" en el menú).

**Catálogo** (`node scripts/validate-test-cases.mjs`): **148 de 148 casos aprobados** (147
automatizados, 1 manual) con 770 pruebas ejecutadas y 0 fallidas: unitarias del backend 371, unitarias
de la web 54, e2e de API 176, recorridos de UI 73, capturas de la guía 26 y sesiones paralelas 70;
"Pruebas sin caso: 0". Casos nuevos: TC-AUTH-15 a TC-AUTH-18; ajustados TC-AUTH-02, 10, 12, 14 y
TC-UI-10. Guía: paso 1.5 con la captura 35.

**Cambio en pruebas existentes:** `platform-rules.e2e-spec.ts` espera ahora el mensaje en español de
longitud mínima de la contraseña ("al menos 8 caracteres").

**Dependencias:** `npm audit --omit=dev` en 0 avisos en backend, frontend y e2e. Sin migraciones,
dependencias ni variables nuevas. `openspec validate --all --strict` pasa.

### 2026-10-20 · rama `feature/challenge-renewal`, PR 2 (renovación mensual)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de la batería y otra vez antes
del validador.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **143 de 143 casos aprobados** (142
automatizados, 1 manual) con 730 pruebas ejecutadas y 0 fallidas: unitarias del backend 351, unitarias
de la web 48, e2e de API 165, recorridos de UI 71, capturas de la guía 25 y sesiones paralelas 70;
"Pruebas sin caso: 0". Casos nuevos: TC-CHAL-23 (API de renovación: vista previa, reglas exactas,
copia de inscritos con pagos limpios, 409 con `existingChallengeId`, concurrencia, origen borrador,
roles) y TC-CHAL-24 (renovar desde la lista de retos). La guía suma el paso 2.5 (con captura del
diálogo) y la inscripción en bloque en el paso 3.1 (con captura).

**Cambio en pruebas existentes:** ninguno.

**Dependencias:** `npm audit --omit=dev` en 0 avisos en backend, frontend y e2e. Sin migraciones.
`openspec validate --all --strict` pasa.

### 2026-10-20 · rama `feature/monthly-challenge-renewal`, PR 1 (inscripción en bloque)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de la batería y otra vez antes
del validador. Una primera batería falló solo en Playwright (el nuevo spec importaba el helper `.mjs`
de forma estática); se corrigió con el `import()` dinámico que ya usa `fixtures/api.ts` y se repitió
completa.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **141 de 141 casos aprobados** (140
automatizados, 1 manual) con 695 pruebas ejecutadas y 0 fallidas: unitarias del backend 332, unitarias
de la web 45, e2e de API 155, recorridos de UI 70, capturas de la guía 23 y sesiones paralelas 70;
"Pruebas sin caso: 0". Casos nuevos: TC-PART-08 (API de inscripción en bloque) y TC-PART-09
(selección en bloque en Participantes); TC-PART-01 ahora cubre la regla de usuarios inactivos.

**Cambio en pruebas existentes:** el mock de usuario de la prueba "inscribir, quitar y registrar pagos
se rechazan si el reto se cerró bajo el lock" ahora es `{ id: 'u', active: true }`, porque la
inscripción individual comprueba `active`.

**Dependencias:** `npm audit --omit=dev` en 0 avisos en backend, frontend y e2e. Sin migraciones.
`openspec validate --all --strict` pasa (12 de 12).
### 2026-10-20 · rama `feature/resubmit-rejected-activity` (reenviar una actividad rechazada, incremento 1)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright con Chromium. Base
reiniciada con `npx prisma migrate reset --force` antes de la batería y de nuevo antes del validador.
Una primera batería falló un solo recorrido nuevo (afirmaba una lista vacía, pero el participante ya
tenía una actividad validada); se corrigió la prueba y la batería se repitió completa.

**Batería** (`node scripts/run-tests.mjs`): 13 de 13 pasos en verde.

**Catálogo** (`node scripts/validate-test-cases.mjs`): 140 de 140 casos aprobados (139
automatizados, 1 manual) con 676 pruebas y 0 fallidas; "Pruebas sin caso: 0":
- unitarias del backend: 326;
- unitarias de la web: 41;
- e2e de API: 146;
- recorridos de UI: 70 (con la preparación);
- capturas de la guía: 23 (con la preparación);
- sesiones paralelas: 70.

**Otras:** `openspec validate --all --strict` 12 de 12; `npm audit --omit=dev` en 0 avisos en backend,
frontend y e2e; escaneo de secretos y formato sin hallazgos. Sin migraciones, dependencias ni variables
nuevas.

Caso nuevo: TC-ACT-24 (Corregir un día rechazado); actualizados TC-ACT-12 y TC-UP-07. Guía: paso 4.5.
Pruebas existentes modificadas: el recorrido "las actividades validadas o rechazadas no ofrecen
retirar" se renombró "las actividades validadas no ofrecen retirar" (mismo cuerpo), y las e2e de API
"el participante no puede borrar una actividad ya validada" y "FREEZE: en un reto cerrado..." se
ampliaron (nuevo texto del 403 y una actividad rechazada de un reto cerrado).

### 2026-10-17 · v1.10.0 (rama `release/1.10.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de la batería y otra vez antes
del validador. Una primera batería arrancó con Docker detenido (Postgres no disponible) y se descartó;
se levantó Docker y se repitió completa.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **139 de 139 casos aprobados** (138
automatizados, 1 manual) con 667 pruebas ejecutadas y 0 fallidas; "Pruebas sin caso: 0".

**Dependencias:** `npm audit --omit=dev` en 0 avisos en backend, frontend y e2e. Sin migraciones
nuevas. El archivo de OpenSpec creó el spec `participant-calendar` con Purpose real;
`openspec validate --all --strict` pasa (11 de 11).

### 2026-10-16 · rama `feature/participant-my-month-grid` (calendario propio, incremento 2: "Mi mes")

Base reiniciada con `npx prisma migrate reset --force` antes de la batería y de nuevo antes del
validador. Se recompilaron API y web con la batería (Playwright sirve los builds ya compilados).

**Batería** (`node scripts/run-tests.mjs`): 13 de 13 pasos en verde.

**Catálogo** (`node scripts/validate-test-cases.mjs`): 139 de 139 casos aprobados (138
automatizados) con 667 pruebas y 0 fallidas; 0 pruebas sin caso:
- unitarias del backend: 321;
- unitarias de la web: 40;
- e2e de API: 144;
- recorridos de UI: 69 (con la preparación);
- capturas de la guía: 23 (con la preparación);
- sesiones paralelas: 70.

Caso nuevo: TC-ACT-23 (Mi mes: estados, enlaces, racha y teléfono). Guía: paso 4.4 con la captura 32;
se regeneraron 03 y 12 porque el panel ahora incluye la sección. Sin migraciones, dependencias,
variables nuevas ni cambios en la API. Ninguna prueba existente cambió.

### 2026-10-16 · rama `feature/participant-my-month-calendar` (calendario propio, incremento 1)

Base reiniciada con `npx prisma migrate reset --force` antes de la batería y de nuevo antes del
validador. Se recompilaron API y web con la batería (Playwright sirve los builds ya compilados).

**Batería** (`node scripts/run-tests.mjs`): 13 de 13 pasos en verde.

**Catálogo** (`node scripts/validate-test-cases.mjs`): 138 de 138 casos aprobados (137
automatizados) con 655 pruebas y 0 fallidas; 0 pruebas sin caso:
- unitarias del backend: 321;
- unitarias de la web: 31;
- e2e de API: 144;
- recorridos de UI: 67 (con la preparación);
- capturas de la guía: 22 (con la preparación);
- sesiones paralelas: 70.

Casos nuevos: TC-ACT-20 (calendario propio por la API), TC-ACT-21 (tarjeta de hoy) y TC-ACT-22
(avisos y límites de fecha en la subida); actualizado TC-ACT-18. Guía: pasos 4.1, 4.3 y 4.5 con las
capturas 30 y 31. Sin migraciones, dependencias ni variables nuevas.

**Nota:** el recorrido de la segunda actividad del mismo día (`02-activity-upload`) ahora comprueba
el aviso y el botón deshabilitado en lugar de provocar el 409 desde el formulario; el 409 de la API
sigue cubierto por las pruebas de la API. La suite de capturas fija el reloj de la subida dentro
del período para no depender de la fecha de la corrida.

### 2026-10-11 · v1.9.0 (rama `release/1.9.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde**.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **135 de 135 casos aprobados** (134
automatizados) con 621 pruebas ejecutadas y 0 fallidas. Una primera corrida del validador, lanzada
justo después de la batería y sin reiniciar la base, dio 2 fallos (TC-SEC-06 y TC-UP-09) por datos
sobrantes de la batería; ambas pruebas pasan solas y tras reiniciar la base.

**Dependencias:** `npm audit --omit=dev` en 0 avisos en backend, frontend y e2e. Sin migraciones
nuevas. El archivo de OpenSpec dejó los specs con Purpose real; `openspec validate --all --strict`
pasa (10 de 10).

### 2026-10-10 · rama `feature/payment-reconciliation` (conciliación de pagos)

Base reiniciada con `npx prisma migrate reset --force`. Se recompilaron API y web antes de los
recorridos de UI, porque Playwright sirve los builds ya compilados.

**Batería** (`node scripts/run-tests.mjs`): 13 de 13 pasos en verde.

**Catálogo:** 135 de 135 casos aprobados (134 automatizados) con 621 pruebas y 0 fallidas; 0 pruebas
sin caso:
- unitarias del backend: 307;
- unitarias de la web: 22;
- e2e de API: 135;
- recorridos de UI: 65, más la preparación;
- capturas de la guía: 20, más la preparación;
- sesiones paralelas: 70.

Casos nuevos: TC-FIN-08 (regla del comprobante por revisar y resumen por la API), TC-FIN-09 (cola
del admin en la web) y TC-PART-07 (estado de pago propio en el inicio). Actualizados: TC-SEC-07
(siete claves en `me`), TC-PART-05 y TC-CHAL-19 (pago parcial con un comprobante posterior). Guía:
pasos 3.3, 3.4 y 4.2 con las capturas 28 y 29. `npm audit --omit=dev` en 0 avisos en backend,
frontend y e2e. Sin migraciones, dependencias ni variables nuevas.

**Nota:** el recorrido de subida de comprobante en PDF (`02-activity-upload`) usaba un reto sin
cuota; ahora un reto sin cuota no ofrece subir comprobante, así que ese reto de prueba cobra 50.

### 2026-10-09 · v1.8.0 (rama `release/1.8.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **13 de 13 pasos en verde** (incluye el escaneo de
secretos y el formato de los archivos nuevos).

**Catálogo** (`node scripts/validate-test-cases.mjs`): **132 de 132 casos aprobados** (131
automatizados) con 591 pruebas ejecutadas y 0 fallidas.

**Dependencias:** `npm audit --omit=dev` en 0 avisos en backend, frontend y e2e. Sin migraciones
nuevas.

**Nota:** el archivo de OpenSpec dejó el spec `challenge-export` con el Purpose genérico que escribe
`openspec archive`; se reemplazó por uno real y `openspec validate --all --strict` pasa (10 de 10).

### 2026-10-08 · rama `chore/dev-guardrails` (escaneo de secretos y formato)

Base reiniciada con `npx prisma migrate reset --force`.

**Batería:** 13 de 13 pasos en verde. Los dos nuevos, que corren primero y sin base de datos:
- `node scripts/scan-secrets.mjs`: sin hallazgos en los archivos versionados. Se comprobó en un
  repositorio aparte que detecta un `.env`, una clave de AWS, un token de GitHub, una URL de base
  de datos con contraseña en un servidor remoto, un `*_SECRET` con valor real y una clave privada
  (6 de 6), y que `secret-scan:allow` omite una línea.
- `node scripts/format.mjs`: sin diferencias en los archivos nuevos. El código existente no se
  formatea (casi todos los archivos difieren de Prettier), por eso solo se exige a lo nuevo.

El catálogo de QA no cambia (132 casos, 591 pruebas): son herramientas del repositorio, no del
producto. La CI corre el escaneo de secretos en el job Backend, sin sumar jobs nuevos.

### 2026-10-08 · rama `feature/challenge-export-csv` (acta del reto cerrado en CSV)

Base reiniciada con `npx prisma migrate reset --force`. Se recompilaron API y web antes de los
recorridos de UI, porque Playwright sirve los builds ya compilados.

**Batería:** 11 de 11 pasos en verde.

**Catálogo:** 132 de 132 casos aprobados (131 automatizados) con 591 pruebas y 0 fallidas:
- unitarias del backend: 289;
- unitarias de la web: 17;
- e2e de API: 133;
- recorridos de UI: 62, más la preparación;
- capturas de la guía: 18, más la preparación;
- sesiones paralelas: 70.

Casos nuevos: TC-CHAL-21 (acta en CSV por la API: solo admin, solo cerrados, solo lectura,
neutralización de fórmulas, BOM) y TC-CHAL-22 (descarga desde el Ranking y error visible). Guía:
paso 6.6. Sin migraciones ni variables nuevas.

### 2026-10-08 · v1.7.0 (rama `release/1.7.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde.**

**Catálogo** (`node scripts/validate-test-cases.mjs`): **130 de 130 casos aprobados** (129
automatizados) con 568 pruebas ejecutadas y 0 fallidas.

**Prueba inestable corregida:** la primera corrida del validador falló en TC-AUTH-10 ("si el
refresh token también es inválido…") con `page.reload: net::ERR_ABORTED`. Una consulta en segundo
plano llegaba al login antes que la recarga y la abortaba; el resultado (login y sesión borrada)
era el correcto. La prueba ahora tolera solo ese aborto; pasó 5 de 5 aislada, 3 de 3 con su
suite y en la segunda corrida completa.

**Dependencias:**
- El 8 oct aparecieron avisos en **producción** del frontend: `next` ≤ 15.5.26 (2 moderados,
  GHSA-4jqv-mc3x-m676 y GHSA-mcj8-r9mp-w47p) y `sharp` < 0.35.5 (alto, GHSA-wq5f-xc86-pv6w).
- Se corrigieron con `next` y `eslint-config-next` 15.5.27 y `npm audit fix --package-lock-only`
  (`sharp` 0.35.5), sin salto mayor. La batería se corrió con estas versiones.
- Producción queda en 0 avisos en backend, frontend y e2e.
- `npm audit` completo: backend 0, e2e 0 y frontend 7 altos más 2 moderados de desarrollo
  (riesgo aceptado, ver §5).
- Sin migraciones nuevas.

### 2026-10-06 · rama `feature/upload-asset-cleanup` (limpieza de archivos)

Base reiniciada con `npx prisma migrate reset --force`.

**Batería:** 11 de 11 pasos en verde.

**Catálogo:** 130 de 130 casos aprobados (129 automatizados) con 568 pruebas y 0 fallidas:
- unitarias del backend: 276;
- unitarias de la web: 16;
- e2e de API: 127;
- recorridos de UI: 59, más la preparación;
- capturas de la guía: 18, más la preparación;
- sesiones paralelas: 70.

Casos nuevos: TC-UP-07 (retirar una actividad libera sus fotos), TC-UP-08 (el comprobante
reemplazado se conserva salvo `UPLOAD_DELETE_REPLACED_PROOFS=true`) y TC-UP-09 (reporte de
huérfanos `scripts/cloudinary-orphans.mjs`, con prueba de humo en modo local). Sin cambios en la
web ni en la guía.

### 2026-10-06 · rama `feature/assisted-challenge-close` (cierre asistido)

Base reiniciada con `npx prisma migrate reset --force`.

**Batería:** 11 de 11 pasos en verde.

**Catálogo:** 127 de 127 casos aprobados (126 automatizados) con 550 pruebas y 0 fallidas:
- unitarias del backend: 264;
- unitarias de la web: 16;
- e2e de API: 121;
- recorridos de UI: 59, más la preparación;
- capturas de la guía: 18, más la preparación;
- sesiones paralelas: 70.

Casos nuevos: TC-CHAL-19 (resumen previo, solo lectura) y TC-CHAL-20 (revisión previa en la web,
con bloqueo por pendientes, premiación y 409). Captura nueva: `27-cierre-asistido.jpg`.

**Impacto funcional:** ninguna prueba existente pulsa "Cerrar reto" ni "Guardar premiación" en la
UI, y todas pasaron sin cambios. `GET /results` mantiene su contrato: los campos internos de la
selección solo salen por el resumen.

### 2026-10-05 · v1.6.0 (rama `release/1.6.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde.** Se corrió dos veces: antes
y después de corregir el lockfile del frontend.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **125 de 125 casos aprobados** con 539
pruebas ejecutadas y 0 fallidas.

**Dependencias:**
- El 5 oct apareció un aviso alto en **producción** del frontend: `source-map-js` ≤ 1.2.1
  (GHSA-68fv-2mgg-jv7q, vía `next` → `postcss`).
- Se corrigió con `npm audit fix --package-lock-only`, que lo lleva a 1.2.2 sin salto mayor.
- Producción queda en 0 avisos en backend, frontend y e2e.
- `npm audit` completo: backend 0, e2e 0 y frontend 7 altos más 2 moderados de desarrollo
  (riesgo aceptado, ver §5).
- Sin migraciones nuevas.

### 2026-10-05 · rama `feature/closed-challenge-draw`, PR 2 (paso de cierre y sorteo guardado)

Base reiniciada con `npx prisma migrate reset --force`.

**Batería:** 11 de 11 pasos en verde.

**Catálogo:** 125 de 125 casos aprobados (124 automatizados) con 539 pruebas y 0 fallidas:
- unitarias del backend: 259;
- unitarias de la web: 16;
- e2e de API: 118 (incluye la suite nueva `close-draw.e2e-spec.ts`);
- recorridos de UI: 56, más la preparación;
- capturas de la guía: 18, más la preparación;
- sesiones paralelas: 70.

Casos nuevos: TC-CHAL-16 (solo se cierra un reto activo), TC-CHAL-17 (sorteo justo y guardado)
y TC-CHAL-18 (premiación que reemplaza al sorteo y nota reservada).

**Impacto funcional:** las 112 pruebas de API y todos los recorridos existentes pasaron sin
cambios. Eso cubre los flujos de premiación y cierre de `platform-rules`, `challenge-lifecycle`,
`08-closed-results` y la suite de capturas.

**Uniformidad del sorteo:** 60.000 permutaciones de 3 con un generador determinista, todas dentro
de 1/6 ± 0,01.

### 2026-10-05 · rama `feature/closed-challenge-freeze`, PR 1 (bloqueo y congelamiento)

Base reiniciada con `npx prisma migrate reset --force`.

**Batería:** 11 de 11 pasos en verde.

**Catálogo:** 122 de 122 casos aprobados (121 automatizados) con 516 pruebas y 0 fallidas:
- unitarias del backend: 242;
- unitarias de la web: 16;
- e2e de API: 112;
- recorridos de UI: 56, más la preparación;
- capturas de la guía: 18, más la preparación;
- sesiones paralelas: 70.

Casos nuevos: TC-CHAL-14 (actividades definitivas), TC-CHAL-15 (escrituras serializadas con el
cierre y 409 por bloqueo) y TC-IMP-12 (importación en un reto cerrado).

**Impacto funcional:** antes de agregar pruebas nuevas, todas las existentes pasaron sin cambios:
109 de API e2e, los recorridos de UI, las capturas y las sesiones. A los mocks unitarios solo se
les agregó soporte de transacción.

**Prueba determinista del 409:** otra transacción retiene `FOR UPDATE` sobre el reto y una
validación espera más de 5 s. Recibe 409 y la actividad no cambia.

### 2026-10-05 · v1.5.0 (rama `release/1.5.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde.**

**Catálogo** (`node scripts/validate-test-cases.mjs`): **119 de 119 casos aprobados** con 493
pruebas ejecutadas y 0 fallidas.

**Dependencias:** producción sin avisos en backend, frontend y e2e. `npm audit` completo: backend
0, e2e 0 y frontend 7 altos de desarrollo (riesgo aceptado, ver §5). Sin migraciones nuevas.

**Pendiente en producción:** verificaciones V1 a V5 de subidas en la cuenta real de Cloudinary y
la prueba de la señal de apagado en el primer redespliegue (Linux).

### 2026-10-05 · rama `feature/upload-guardrails` (protección de subidas)

Base reiniciada con `npx prisma migrate reset --force`.

**Batería:** 11 de 11 pasos en verde.

**Catálogo:** 119 de 119 casos aprobados (118 automatizados) con 493 pruebas y 0 fallidas:
- unitarias del backend: 223;
- unitarias de la web: 16;
- e2e de API: 109;
- recorridos de UI: 56, más la preparación;
- capturas de la guía: 18, más la preparación;
- sesiones paralelas: 69.

Casos nuevos: TC-UP-04 (formatos por propósito), TC-UP-05 (solo evidencia propia) y TC-UP-06
(límite de firmas). Se actualizaron TC-UP-01 y TC-UP-02.

Las e2e de API corren en modo local por `backend/test/setup-e2e.ts`. La búsqueda de
`example.com`/`placehold.co` en pruebas y scripts solo encuentra dos usos intencionales: una
prueba negativa y una fila de importación, que no pasa por la regla.

**Observación:** en una primera corrida del validador, justo después de regenerar las capturas,
`import-sheet.e2e-spec.ts` falló en su `beforeAll` (la suite no llegó a correr). Repetida sola y
en una segunda corrida completa del validador, pasó.

Las verificaciones V1 a V5 contra la cuenta real de Cloudinary quedan pendientes del dueño.

### 2026-10-05 · rama `feature/ops-observability-baseline` (observabilidad básica)

Base reiniciada con `npx prisma migrate reset --force`. **Batería:** 11 de 11 pasos en verde.
**Catálogo:** 116 de 116 casos aprobados (115 automatizados) con 438 pruebas y 0 fallidas:
unitarias del backend 181, unitarias de la web 12, e2e de API 102, recorridos de UI 54 (más la
preparación), capturas de la guía 18 (más la preparación) y sesiones paralelas 69. Casos nuevos:
TC-HEALTH-03, 04 y 05, TC-SEC-12 y 13, y TC-UI-11.

**QA manual** sobre la API compilada:
- Con Postgres detenido, `/api/health/db` respondió 503 con una línea `ERROR [HTTP]` y su
  `requestId`, y `/api/health` siguió en 200. Al levantarlo, volvió a 200.
- Con `NODE_ENV=production`, `/api/docs` respondió 404.
- El JSON mal formado respondió 400 con `X-Request-Id` y una línea `WARN`.
- Al emitir SIGTERM dentro del proceso se registró "Conexión a la base cerrada". En Windows,
  `kill -TERM` termina el proceso sin entregar la señal, así que la prueba con la señal real
  queda para el primer redespliegue en Seenode (Linux).

### 2026-10-04 · v1.4.2 (rama `release/1.4.2`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde.**

**Catálogo** (`node scripts/validate-test-cases.mjs`): **110 de 110 casos aprobados** con 401
pruebas ejecutadas y 0 fallidas.

**Dependencias:** producción sin avisos en backend, frontend y e2e. `npm audit` completo: backend
0, e2e 0 y frontend 7 altos de desarrollo (riesgo aceptado, ver §5). Sin migraciones nuevas.

### 2026-10-04 · rama `feature/participant-data-privacy` (privacidad de los participantes)

Base reiniciada con `npx prisma migrate reset --force`. **Batería:** 11 de 11 pasos en verde.
**Catálogo:** 110 de 110 casos aprobados (109 automatizados) con 401 pruebas y 0 fallidas:
unitarias del backend 154, unitarias de la web 12, e2e de API 93, recorridos de UI 53 (más la
preparación), capturas de la guía 18 (más la preparación) y sesiones paralelas 69. Casos nuevos:
TC-SEC-06 a TC-SEC-11. Las capturas del ranking se regeneraron sin emails.

### 2026-10-04 · v1.4.1 (rama `release/1.4.1`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde.**

**Catálogo** (`node scripts/validate-test-cases.mjs`): **104 de 104 casos aprobados** con 368
pruebas ejecutadas y 0 fallidas.

**Dependencias:** producción sin avisos en backend, frontend y e2e. `npm audit` completo: backend
0, e2e 0 y frontend 7 altos de desarrollo (riesgo aceptado, ver §5). Sin migraciones nuevas.

### 2026-10-04 · rama `chore/upgrade-dev-tooling` (herramientas de desarrollo)

Jest 29 → 30, `@types/jest` 30, ts-jest 29.4, typescript-eslint 7 → 8 (sigue ESLint 8) y
ts-loader 9.6 en el backend; en el frontend solo `npm audit fix` sin saltos mayores. Base
reiniciada con `npx prisma migrate reset --force`. **Batería:** 11 de 11 pasos en verde, sin
ajustes de código ni de lint. **Catálogo:** 104 de 104 casos aprobados con 368 pruebas y 0
fallidas.

| `npm audit` | Antes | Después |
|---|---:|---:|
| backend (completo) | 37 altos | **0** |
| frontend (completo) | 8 altos | 7 altos (riesgo aceptado, ver §5) |
| e2e | 0 | 0 |
| producción (`--omit=dev`), los tres | 0 | 0 |

### 2026-10-03 · v1.4.0 (rama `release/1.4.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde.**

**Catálogo** (`node scripts/validate-test-cases.mjs`): **104 de 104 casos aprobados** con 368
pruebas ejecutadas y 0 fallidas.

**Migración (ruta de actualización):** sobre una base creada con el esquema y el seed de la 1.3.0,
`prisma migrate deploy` de la 1.4.0 aplicó `challenge_budget_automatic`: el reto de mayo (600 =
5 × 120) pasó a automático, un reto con 900 fijado se conservó y uno con 0 pasó a automático.

**Dependencias:** producción sin avisos en backend, frontend y e2e. En las dependencias de
desarrollo apareció el 3 oct un advisory alto de `braces` ≤ 3.0.3 (llega por `micromatch` a Jest,
ESLint y Tailwind) sin versión corregida publicada; no afecta al servidor y queda para un cambio
aparte.

### 2026-10-03 · rama `feature/pot-from-collected` (pote recaudado y presupuesto automático)

Base reiniciada con `npx prisma migrate reset --force` (incluye la migración nueva del
presupuesto). **Batería:** 11 de 11 pasos en verde. **Catálogo:** 104 de 104 casos aprobados con
368 pruebas y 0 fallidas: unitarias del backend 139, unitarias de la web 12, e2e de API 87,
recorridos de UI 44 (más la preparación), capturas de la guía 18 (más la preparación) y sesiones
paralelas 66. Casos nuevos: TC-FIN-06 (presupuesto automático o ajustado) y TC-FIN-07 (los pagos
se cierran con el reto). La migración se probó sobre una base con datos: los presupuestos en 0 o
iguales a cuota × inscritos pasaron a automático y el resto se conservó como manual.

### 2026-10-02 · v1.3.0 (rama `release/1.3.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde.**

**Catálogo** (`node scripts/validate-test-cases.mjs`): **102 de 102 casos aprobados** con 353
pruebas ejecutadas y 0 fallidas: unitarias del backend 128, unitarias de la web 12, e2e de API
85, recorridos de UI 43 (más la preparación), capturas de la guía 18 (más la preparación) y
sesiones paralelas 65.

**Dependencias:** `npm audit` sin avisos en backend, frontend y e2e.

### 2026-10-02 · rama `feature/web-api-only-actions` (acciones en la web y reto cerrado definitivo)

Base reiniciada con `npx prisma migrate reset --force`. **Batería:** 11 de 11 pasos en verde.
**Catálogo:** 102 de 102 casos aprobados con 353 pruebas y 0 fallidas: unitarias del backend
128, unitarias de la web 12, e2e de API 85, recorridos de UI 43 (más la preparación), capturas
de la guía 18 (más la preparación) y sesiones paralelas 65. Casos nuevos: TC-CHAL-13 (un reto
cerrado es definitivo) y TC-SEC-05 (vigencia de los tokens). Las suites de Playwright y el
script de sesiones se corrieron dos veces seguidas para comprobar que siguen siendo repetibles
ahora que no reabren retos cerrados.

### 2026-10-02 · v1.2.0 (rama `release/1.2.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde.**

**Catálogo** (`node scripts/validate-test-cases.mjs`): **100 de 100 casos aprobados** con 333
pruebas ejecutadas y 0 fallidas: unitarias del backend 121, unitarias de la web 12, e2e de API
81, recorridos de UI 38 (más la preparación), capturas de la guía 15 (más la preparación) y
sesiones paralelas 64.

### 2026-10-02 · rama `fix/admin-header-overflow` (encabezado en escritorio y móvil)

Base reiniciada con `npx prisma migrate reset --force`. **Batería:** 11 de 11 pasos en verde.
**Catálogo:** 100 de 100 casos aprobados con 333 pruebas y 0 fallidas (recorridos de UI 38 más
la preparación). El caso nuevo TC-UI-10 protege el defecto DEF-06: su prueba falla con el
encabezado anterior (nombre del reto cortado y controles fuera de pantalla en móvil).

### 2026-10-02 · rama `feature/closed-challenge-results` (retos cerrados en el Ranking)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de validar.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde.**

**Catálogo** (`node scripts/validate-test-cases.mjs`): **99 de 99 casos aprobados** con 329
pruebas ejecutadas y 0 fallidas: unitarias del backend 121, unitarias de la web 12, e2e de API
81, recorridos de UI 34 (más la preparación), capturas de la guía 15 (más la preparación) y
sesiones paralelas 64. TC-CHAL-12 pasó de limitación conocida a caso automatizado y la
observación OBS-01 quedó resuelta.

### 2026-10-02 · v1.1.0 (rama `release/1.1.0`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de cada corrida.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde.**

**Catálogo** (`node scripts/validate-test-cases.mjs`): **98 de 99 casos aprobados** con 322
pruebas ejecutadas y 0 fallidas: unitarias del backend 121, unitarias de la web 12, e2e de API
81, recorridos de UI 28 (más la preparación), capturas de la guía 14 (más la preparación) y
sesiones paralelas 64. El caso restante es la limitación conocida OBS-01.

### 2026-10-02 · rama `feature/web-light-theme` (modo claro)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de validar.

**Batería** (`node scripts/run-tests.mjs`): **11 de 11 pasos en verde** (el paso nuevo son las
unitarias de la web con `node:test`, 12 de 12). Unitarias del backend 121 de 121, e2e de API 81
de 81, sesiones paralelas 64 de 64 y recorridos de UI 28 de 28.

**Catálogo** (`node scripts/validate-test-cases.mjs`): **98 de 99 casos aprobados** con 322
pruebas ejecutadas y 0 fallidas, sin pruebas fuera del catálogo. El caso restante sigue siendo
la limitación conocida OBS-01. Los cuatro casos nuevos (TC-UI-06 a TC-UI-09) cubren el tema por
defecto, el interruptor, la ausencia de parpadeo y el contraste.

### 2026-10-01 · rama `docs/qa-catalog-and-screenshots` (catálogo de casos y capturas)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `npx prisma migrate reset --force` antes de validar.

**Batería** (`node scripts/run-tests.mjs`): **10 de 10 pasos en verde.**

| Suite | Resultado |
|---|---|
| Lint del backend (ESLint) | OK |
| Pruebas unitarias del backend (Jest) | 121 de 121 |
| Build del backend (`nest build`) | OK |
| Migraciones (`prisma migrate deploy`) | Sin pendientes |
| E2E de API (Jest, supertest, Postgres) | 81 de 81 |
| Tipos del frontend (`tsc --noEmit`) | OK |
| Lint del frontend (`next lint`) | OK, 1 aviso preexistente (`react-hooks/exhaustive-deps` en el ranking) |
| Build del frontend (`next build`) | OK |
| Sesiones paralelas (`parallel-session-test.mjs`) | 64 de 64 verificaciones |
| Recorridos de UI (Playwright) | 22 de 22 (más la preparación de sesiones) |

**Catálogo** (`node scripts/validate-test-cases.mjs`): **94 de 95 casos aprobados** con 303
pruebas ejecutadas y 0 fallidas (incluye las 13 pruebas de la suite de capturas). El caso
restante es la limitación conocida OBS-01. Detalle en
[`qa/validation-report.md`](./qa/validation-report.md).

Defectos encontrados y corregidos en esta rama: acentos en la importación CSV (DEF-01),
cierre de sesión ante un 429 y cupo compartido detrás del proxy (DEF-02), unidad del tope
en el ranking (DEF-03), sugerencia del panel de premiación (DEF-04) y cierre de sesión al
cambiar de página durante la renovación del token (DEF-05).

### 2026-10-01 · v1.0.0 (commit `ac4c6c0`, contenido idéntico en `develop`)

Entorno: Windows 11, Node 22.23.1, Postgres 16 en Docker (puerto 5433), Playwright 1.63 con
Chromium. Base reiniciada con `prisma migrate deploy` y `npm run prisma:seed` antes de correr.

Comando: `node scripts/run-tests.mjs`. Resultado: **10 de 10 pasos en verde, 0 fallidos, 0
sin ejecutar.**

| Suite | Resultado |
|---|---|
| Lint del backend (ESLint) | OK |
| Pruebas unitarias del backend (Jest) | 114 de 114 |
| Build del backend (`nest build`) | OK, salida en `dist/main.js` |
| Migraciones (`prisma migrate deploy`) | Sin pendientes |
| E2E de API (Jest, supertest, Postgres) | 51 de 51 |
| Tipos del frontend (`tsc --noEmit`) | OK |
| Lint del frontend (`next lint`) | OK, 1 aviso preexistente (`react-hooks/exhaustive-deps` en el ranking) |
| Build del frontend (`next build`) | OK, 13 rutas estáticas |
| Sesiones paralelas (`parallel-session-test.mjs`) | 64 de 64 verificaciones |
| Recorridos de UI (Playwright) | 19 de 19 |

Sin cobertura automatizada en esta corrida, por requerir credenciales reales: la subida a
Cloudinary y la lectura de una hoja real de Google Sheets.

### 2026-09-08 · rama `release/1.0.0` (antes del merge a `main`)

Mismo comando y mismo resultado: 10 de 10 pasos en verde. Los tres trabajos de CI del PR #17
también pasaron.

