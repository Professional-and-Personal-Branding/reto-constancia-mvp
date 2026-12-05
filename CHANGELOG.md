# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).
Versionado [SemVer](https://semver.org/lang/es/).

## [Sin publicar]

## [1.16.1] — 2026-12-04

**Esta versión no trae migraciones**, ni dependencias ni variables nuevas, y no cambia el código de la aplicación: existe para que se publique la imagen de la 1.16 en GHCR. El workflow «Publicar imagen» falló con el tag `v1.16.0` por CVE-2026-137199, así que la 1.16.0 no tiene imagen publicada.

**Para volver a la 1.16.0** se redespliega el código del tag `v1.16.0` conservando el esquema (no hay nada que revertir ni restaurar). No hay una imagen de la 1.16.0 en el registro a la que volver.

### Seguridad

- **Excepción temporal de Trivy, vence el 2027-01-15.** `.trivyignore` ignora CVE-2026-137199 (`cross-spawn` 7.0.6 dentro del npm de la imagen base `node:22-bookworm-slim`): la inyección de comandos solo ocurre en Windows, la imagen es Linux y no es una dependencia de la aplicación; todavía no hay un digest de la base con ese npm corregido. La aprobó el owner. Se revisa el 2027-01-15, o antes si se actualiza el digest de la base; pasada esa fecha, Trivy vuelve a bloquear la publicación.

### Corregido

- La versión del encabezado del runbook publicado sale de `backend/package.json` (antes decía siempre v1.6.0). Con `--ref`, el texto y la versión salen de la misma referencia.

## [1.16.0] — 2026-12-03

**Esta versión no trae migraciones** (el esquema es el de la 1.15.0; no hay respaldo previo obligatorio más allá del habitual). Es la primera con servicio único (API y web en un contenedor). Para volver a la 1.15.0 se redespliega la 1.15.0 conservando el esquema (no hay nada que revertir). **Desde el servicio único, volver a la 1.15.0 o anterior exige crear el segundo servicio (la web) del Apéndice A de `docs/runbook-despliegue.md`**, porque esas versiones no tienen el supervisor (`npm run build` / `npm start`); la alternativa es corregir hacia adelante con un PR.

**Pendiente fuera de esta release:** el cambio de OpenSpec `single-service-deploy` NO se archiva aquí; sus tareas 0.2 y 5.5 dependen de la fase 1 del trial de Seenode (a cargo del owner) y se archiva en la release siguiente.

**Comprobantes y fotos privadas: cambia el contrato de la API**, así que API y web se despliegan juntas (con el servicio único es automático). Tampoco traen migraciones, dependencias ni variables nuevas. Para volver atrás se redespliega solo el código, sin restaurar nada: lo subido como privado con esta versión no se abre desde la web anterior (se recupera al volver a desplegarla). Antes del primer despliegue y de los primeros archivos reales: los dos conteos y las verificaciones V6 a V16 de `docs/runbook-despliegue.md`, pendientes en la cuenta real.

### Seguridad

- Fotos de actividad privadas. Al subir cada foto el participante elige si es privada; viene privada,
  también las capturas de frecuencia cardíaca. Las privadas se suben a Cloudinary con entrega
  `authenticated` y dos derivadas (miniatura y tamaño de vista), la base guarda la URL sin la firma de
  entrega y solo se abren con enlaces de la API que vencen (10 minutos las miniaturas, 5 la vista). La
  «No privada» conserva un enlace permanente, con advertencia al elegirla; dentro de la plataforma
  cualquier foto la ven solo su dueño y los administradores. La privacidad no se cambia después: se
  vuelve a subir la foto. Rutas nuevas: `GET /upload/photo` y
  `GET /activities/:id/photos/:photoId/link`. La cola de validación muestra miniaturas, el botón
  «Ver foto» y la insignia «No privada».
- **Cambia el contrato de la API** (API y web se despliegan juntas): `POST /upload/sign` acepta
  `visibility` (`private` por omisión; `public` solo para fotos) y devuelve `type` y `eager` para las
  privadas; cada foto trae `isPrivate` y `thumbUrl`. Sin migraciones, sin dependencias nuevas y sin
  variables nuevas. Las fotos subidas antes quedan como no privadas y las importadas no cambian.
  Antes del primer despliegue y de la primera foto real: el conteo de fotos públicas y las
  verificaciones V10 a V16 del runbook. Al volver atrás, las fotos privadas subidas con esta versión
  no se ven en la web hasta desplegarla de nuevo.
- Comprobantes de pago privados. Antes, quien obtenía el enlace de un comprobante podía abrirlo para
  siempre y sin iniciar sesión. Ahora se suben a Cloudinary con entrega `authenticated`, la base guarda
  la URL sin la firma de entrega y se abren solo con un enlace que vence a los 5 minutos, pedido por su
  dueño o por un administrador (`GET /challenges/:id/participants/me/payment-proof` y
  `.../participants/:userId/payment-proof`). En modo local `/uploads` deja de servir los comprobantes.
  La web abre el enlace en una pestaña nueva sin `opener`. El borrado y el reporte de huérfanos
  contemplan los dos tipos de entrega.
- **Cambia el contrato de la API** (API y web se despliegan juntas): `me` y las filas de inscritos del
  admin traen `hasPaymentProof` en lugar de `paymentProofUrl` (y ya no `paymentProofCloudinaryId`),
  también en las respuestas al subir un comprobante, marcar un pago o inscribir a alguien, y un cambio
  de reto sin efecto ya no devuelve los inscritos. Un comprobante nuevo con URL pública se rechaza.
- Sin migraciones, sin dependencias nuevas y sin variables nuevas. Las fotos de actividad no cambian.
  Antes del primer despliegue y del primer comprobante real: el conteo de comprobantes públicos y las
  verificaciones V6 a V9 del runbook. Al volver atrás, los comprobantes subidos con esta versión no se
  abren desde la web hasta desplegarla de nuevo.

### Agregado

- Publicación de la imagen de release en GHCR (workflow `publish-image.yml`, separado de la CI): al
  empujar el tag `vX.Y.Z` (o a mano, solo con `sha-<commit>`) construye `Dockerfile.single-service`
  para `linux/amd64`, la analiza con Trivy (bloquea CRITICAL con corrección disponible) y la publica en
  `ghcr.io/<organización>/reto-constancia`, sin `latest` y sin sobrescribir etiquetas. El digest queda
  en el resumen de la corrida. Sin migraciones, sin dependencias de la aplicación y sin variables nuevas.
- Servicio único (API y web en un contenedor, para un Web Service de Seenode; no hay migración ni
  dependencias nuevas y el despliegue en dos servicios sigue funcionando igual): `scripts/start-prod.mjs`
  (supervisor: migra, arranca la API en loopback, espera `/api/health`, arranca la web y termina todo si un
  proceso muere), `scripts/build-prod.mjs` (build secuencial con memoria acotada), `package.json` en la
  raíz (solo `build` y `start`, sin dependencias), `Dockerfile.single-service` y `.dockerignore` para
  reproducirlo en local, y `scripts/single-service-smoke.mjs <url>` (prueba de humo). La web reenvía
  `/api/*` a la API cuando se compila con `API_INTERNAL_URL` y envía cabeceras de seguridad (HSTS, anti-
  framing, nosniff, Referrer-Policy y una CSP limitada a `frame-ancestors`/`base-uri`/`object-src`/
  `form-action`) sin `X-Powered-By`. Variables nuevas, todas opcionales: `HOST` (interfaz de la API),
  `API_INTERNAL_URL` (web, al compilar), `API_PORT`, `API_MAX_OLD_SPACE_MB`, `WEB_MAX_OLD_SPACE_MB`
  y `BUILD_MAX_OLD_SPACE_MB`. El supervisor usa `TRUST_PROXY=1` si no está definida (el proxy de Next no añade su salto a `X-Forwarded-For`) y avisa si
  `DATABASE_URL` no trae `connection_limit`. La batería pasa a 14 pasos (pruebas de `scripts/lib/`). Casos
  TC-HEALTH-07/08 y TC-SEC-15/16. Las guías de despliegue se actualizan en un PR aparte.
- `scripts/single-service-smoke.mjs --skip-limit`: omite los tres casos del límite de login (detrás del
  borde real de Seenode todas las peticiones salen de la misma IP y el caso "otro cliente" fallaba,
  dejando la IP en 429 un minuto). El resumen indica cuántas comprobaciones se omitieron y que el límite
  NO se verificó. Sin el flag, el comportamiento no cambia. Sin migraciones.

### Corregido

- `scripts/build-prod.mjs` instala con `npm ci --include=dev` en backend y frontend: si el panel aplica
  `NODE_ENV=production` también al build, npm omitía las devDependencies y fallaban `nest build` y
  Tailwind. El `npm prune --omit=dev` posterior sigue dejando solo producción. Sin migraciones.
- El seed del administrador en el servicio único: `npx prisma db seed` fallaba en producción con "ts-node: not found" porque el build poda las devDependencies. Ahora el build compila el seed a `backend/dist-seed/` antes de la poda y se ejecuta con `cd backend && npm run seed:prod` (mismo comportamiento y variables `SEED_*` que el seed local, idempotente; `prisma.seed` sigue con ts-node para desarrollo). Sin migraciones.

### Cambiado

- Las imágenes de contenedor (`Dockerfile.single-service` y las dos etapas de `backend/Dockerfile`) pasan de
  Node 20 a `node:22-bookworm-slim` fijada por digest, y `engines.node` de los cuatro `package.json` queda en
  `>=22 <23` (la CI ya usaba Node 22). Sin migraciones, sin dependencias de la aplicación y sin variables
  nuevas. Para volver atrás se revierte el cambio (PR) y se publica una versión de parche nueva; la etiqueta ya
  publicada no se mueve. La publicación en GHCR se vuelve atrás igual (revertir el workflow); las imágenes ya
  publicadas quedan en el registro.
- Documentación interna: el agente `implementador` usa `npx tsc --noEmit -p .` como `CLAUDE.md` (no `rtk tsc`) y el runbook (§1.6) indica correr la prueba de humo en Seenode con `--skip-limit`.
- Runbooks de despliegue en servicio único: `docs/runbook-despliegue.md` (§1 a §4 y §7), `docs/deploy-seenode.md`,
  `docs/despliegue/RUNBOOK-DESPLIEGUE.md` y `docs/despliegue/DECISION-DESPLIEGUE.md` describen un solo Web Service
  de Seenode como camino por omisión (Build `npm run build`, Start `npm start`, `connection_limit=5`,
  `TRUST_PROXY=1`, comprobación de dos redes y cabecera falsificada, plan B con proxy inverso obligatorio) y
  dejan el esquema de dos servicios como apéndice. Los valores que dependen de la fase 1 de Seenode figuran como
  pendientes de medir. Solo documentación: sin migraciones ni cambios de código.
- La CLI de OpenSpec se fija en la 1.14.0 (`npx --yes @fission-ai/openspec@1.14.0 validate --all --strict`)
  en CLAUDE.md y en la guía del implementador: desde la 1.14.1 el modo estricto cuenta como fallo el aviso
  "Requirement text is very long (>500 characters)" y 15 de los 18 elementos fallaban sin que cambiara
  ningún spec. Sin cambios de código.

### Seguridad

- `next` sube a 15.5.29 en `frontend/`: corrige GHSA-7qx7-33qx-rqx2, GHSA-f3mh-rxg3-f5g2 y GHSA-pc58-hwjq-p385
  (`npm audit --omit=dev` vuelve a 0 avisos y el job Frontend de la CI deja de fallar). Sin cambios de código.

## [1.15.0] — 2026-11-09

**Esta versión trae una migración** (`add_activity_rejection_history`, la primera desde la 1.4.0; solo
agrega). **No se despliega sin un respaldo verificado con `OK` (`node scripts/db-backup.mjs`, runbook §5.1).**
Para volver a la 1.14.0 se redespliegan API y web 1.14.0 conservando el esquema (la 1.14.0 ignora la tabla y
la columna nuevas); al volver a la 1.15.0 se corre el relleno de recuperación (runbook §4). Sin variables
ni dependencias nuevas.

### Agregado

- **Migración** `add_activity_rejection_history` (primera desde la 1.4.0; solo agrega): tabla
  `ActivityRejection` (motivo, admin que rechazó y hora; borra en cascada con la actividad y pone en
  nulo al admin si se elimina), índice `(activityId, rejectedAt)`, columna `DailyActivity.resubmissionCount`
  y un relleno idempotente que crea una entrada por cada actividad rechazada con motivo
  (`backend/prisma/sql/backfill-activity-rejections.sql`). **Antes de desplegar, respaldo verificado con
  `OK` (runbook §5.1).** Para volver a la 1.14.0 se redespliegan API y web sin tocar el esquema; al volver a
  la nueva se corre el relleno de recuperación con `npx prisma db execute --file prisma/sql/backfill-activity-rejections.sql`
  (runbook §4).
- API: `PUT /api/activities/:id/resubmission` (solo el dueño de una actividad rechazada de un reto activo):
  corrige y reenvía la misma actividad (mismo id y fecha, vuelve a pendiente, conserva las fotos que siguen,
  las fotos nuevas deben ser subidas propias y las quitadas se liberan al terminar) con las reglas vigentes
  del reto. Las actividades traen `resubmissionCount` y `rejections` (motivo y hora, sin el admin).
- Web: en Mis actividades, la fila rechazada de un reto activo ofrece **Corregir y reenviar** (primero) y
  **Retirar**. El formulario de subida tiene un modo de reenvío (`/dashboard/upload?reenviar=<id>`) con la
  fecha fija, los datos y las fotos guardadas precargadas (quitar, reemplazar, usar como captura de FC o como
  foto de la actividad, y "Otras fotos"), y usa el reto de la actividad aunque el selector muestre otro. Al
  reenviar, el panel muestra "Actividad reenviada. Queda pendiente de validación." y la fila guarda
  "Rechazos anteriores (n)". En Validar, la tarjeta lleva la marca "Reenviada" (o "Reenviada ×n") y los
  motivos anteriores. Guía: paso 4.6.

### Cambiado

- `POST /activities/:id/reject` solo acepta actividades pendientes: una rechazada o validada responde 409
  "Solo se pueden rechazar actividades pendientes" (una validación equivocada se corrige eliminando la
  actividad). Validar, rechazar, retirar y reenviar bloquean la fila de la actividad: una carrera entre
  ellos queda decidida en orden, validar una actividad retirada a la vez responde 404 y no 500, y una fila
  retenida más de 5 s responde 409 "La actividad se está modificando; vuelve a intentarlo en unos segundos".

## [1.14.0] — 2026-11-07

Sin migraciones ni variables nuevas. Para volver a la 1.13.0 se redespliegan API y web juntas; los access tokens emitidos con la 1.14.0 llevan `pwv` y la 1.13.0 los ignora, así que las sesiones sobreviven.

**Nota de despliegue:** tras desplegar, los access tokens vigentes reciben un 401 y la web los renueva sola con su refresh token (nadie vuelve a iniciar sesión); los clientes hechos a mano (curl, scripts) deben renovar una vez.

### Agregado

- Validar: selector de reto ("Todos los retos" por defecto) y orden (más antiguas primero por defecto,
  o más nuevas), guardados en la dirección de la página; cada tarjeta nombra su reto y las de un reto
  cerrado salen marcadas "Reto cerrado" y sin botones. El menú muestra en "Validar" un contador con las
  pendientes de los retos activos (oculto en 0, "99+" desde 100). API: `GET /activities/pending` acepta
  `order=asc|desc` (ascendente por defecto) y responde 400 si `challengeId` no es un UUID; nueva
  `GET /activities/pending/count`. Sin migración; para volver atrás se redespliegan API y web juntas.
- `scripts/db-backup.mjs`: respaldo de la base verificado. Vuelca la base, la restaura en una base temporal
  local y compara las filas de cada tabla con el origen (`OK`/`FALLO`); usa los clientes del PATH o el
  contenedor `reto-constancia-db`. El runbook §5.1 lo exige antes de desplegar una migración. Sin
  migraciones ni dependencias nuevas.

### Corregido

- El login hace siempre una verificación argon2: con un email inexistente o un usuario inactivo se
  verifica contra un hash señuelo con los mismos parámetros, así que la latencia ya no revela qué correos
  tienen cuenta activa; los tres fallos (email inexistente, inactivo, contraseña errónea) responden el
  mismo 401 "Credenciales inválidas". `POST /auth/register` sigue respondiendo 409 para un correo
  existente (anotado en Mejoras futuras de `docs/security-owasp.md`). Sin migración; para volver atrás
  basta redesplegar la API anterior.
- Un cambio de contraseña (desde Mi cuenta, reinicio del admin o del seed) corta al instante los access
  tokens anteriores: el access token lleva la misma huella `pwv` que el refresh token y la API la compara
  en cada petición (antes valían hasta 15 minutos más). La sesión que cambió la contraseña sigue. Al
  desplegar, los access tokens vigentes reciben un 401 y la web los renueva sola con su refresh token:
  nadie vuelve a iniciar sesión; los clientes hechos a mano (curl, scripts) deben renovar una vez. El
  texto de éxito de Mi cuenta y el del reinicio en Usuarios dejan de decir "en unos minutos". Sin
  migración; para volver atrás basta redesplegar la API y la web anteriores.
- El diálogo de cerrar reto (y de guardar la premiación) es ahora un modal accesible como el de
  renovar: el teclado no sale de él, el resto de la página queda inerte, Escape no hace nada mientras
  cierra y el foco vuelve al botón que lo abrió. Salda la deuda anotada en la 1.12.1. Sin migración.

## [1.13.0] — 2026-10-29

Minor sin migraciones, dependencias ni variables de entorno. Para volver a la 1.12.1 se despliegan API y web juntas; las sesiones sobreviven (los refresh tokens ya llevaban `pwv` desde la 1.12.0). Tras el despliegue nadie necesita volver a iniciar sesión; el admin del seed puede rotar su contraseña desde Mi cuenta o desde Usuarios. Destacan el chequeo de sesión efectivo (desactivar o degradar surte efecto en la siguiente petición), Mi avance, los pagos en lote y el reinicio de contraseña por el admin con la página Usuarios.

### Agregado

- Nueva página Usuarios para el admin: buscar, activar o desactivar, cambiar el rol y reiniciar la
  contraseña.
- Mi reto muestra "Mi avance": cuántos días validados faltan para el mínimo y si los días que quedan
  alcanzan, con textos que dejan la calificación para el cierre.
- El admin puede reiniciar la contraseña de un usuario: recibe una temporal una sola vez y las
  sesiones del usuario se cierran en minutos (`POST /api/users/:id/reset-password`). Sin migración.
- Participantes: marcar la cuota de varios a la vez (sin tocar pagos parciales ni montos distintos) y
  copiar la lista de quienes deben. Nuevo `PATCH /challenges/:id/participants/payments` (admin; 1 a
  200 ids, una sola transacción bajo el lock del reto, informe exacto en `marked`, `alreadyPaid`,
  `excluded` y `skipped`); en la web, casillas "Seleccionar el pago de <nombre>", "Seleccionar sin
  pagar", confirmación con el total y "Copiar pendientes". Sin migración.

### Corregido

- Desactivar o degradar a un usuario surte efecto en su siguiente petición (antes valía hasta 15
  minutos, lo que dura el access token): la API comprueba que el usuario exista y esté activo y usa
  su rol vigente de la base. No se puede desactivar la propia cuenta ni dejar la plataforma sin
  administrador activo (con bloqueo de filas, también en peticiones simultáneas). Sin migración.
- El diálogo de cerrar reto (y de guardar la premiación) es ahora un modal accesible como el de
  renovar: el teclado no sale de él, el resto de la página queda inerte, Escape no hace nada mientras
  cierra y el foco vuelve al botón que lo abrió. Salda la deuda anotada en la 1.12.1. Sin migración.

## [1.12.1] — 2026-10-28

Parche sin migraciones, variables de entorno ni cambios de contrato. Para volver a la 1.12.0 se
despliegan API y web juntas. Endurece la inscripción en bloque (resultado determinista con
`createManyAndReturn`), vuelve accesible el diálogo de renovar (trampa de foco, 0 y 1 participantes) y
anota la deuda del diálogo de cerrar reto.

### Corregido

- La inscripción en bloque informa con exactitud a quién inscribió cuando otra petición inscribe a la
  misma persona al mismo tiempo: usa un solo `INSERT ... ON CONFLICT DO NOTHING RETURNING` y cuenta
  solo las filas que ese insert devolvió; las demás quedan como ya inscritas.
- El diálogo de renovar se comporta como un modal accesible: el teclado no sale de él (Tab y
  Shift+Tab), el resto de la página queda inerte, Escape no hace nada mientras crea y el foco vuelve
  al botón "Renovar" al cerrar.
- Renovar un reto sin participantes activos ya no muestra la casilla ("<reto> no tiene participantes
  activos para inscribir.") y con una sola persona el texto va en singular.
- Se documenta en la especificación el límite aceptado de la liberación de fotos tras retirar una
  actividad (reenviar por API el id de un archivo ya liberado solo afecta a quien lo hace).

### Deuda conocida

- El diálogo de cerrar reto (`close-challenge-dialog.tsx`) conserva el manejador de Escape antiguo
  (puede cerrarse mientras el cierre está en curso) y no atrapa el foco. Se corregirá en un cambio
  aparte que adopte `useModalDialog`.

## [1.12.0] — 2026-10-27

Sin migraciones ni variables de entorno nuevas. Para volver a la 1.11.0 se despliegan API y web juntas;
las sesiones sobreviven a la reversión y las contraseñas cambiadas siguen cambiadas.

**Atención al desplegar:** todas las personas deben iniciar sesión una vez tras el despliegue (los refresh
tokens anteriores no llevan la huella de la contraseña y se rechazan). Además cambia el contrato de
`PATCH /api/users/me/password`: ahora responde 200 con `{ accessToken, refreshToken }` y 400 si la contraseña
actual es incorrecta.


### Corregido

- El nombre de un reto admite como máximo 100 caracteres (`400` con mensaje en español; el campo web
  también lo limita), también al renovar.
- "Seleccionar todos" en Participantes con más de 200 candidatos ya no falla: la inscripción en bloque
  se envía en lotes de 200 y se muestra un solo resumen.
- Renovar con `copyParticipants` en texto (por ejemplo `"false"`) se leía como verdadero; ahora la API responde
  `400` si no es un booleano.

### Añadido

- **Mi cuenta** (cambio `account-self-service`): cada persona, participante o administrador,
  cambia su nombre (`PATCH /api/users/me`, 2 a 80 caracteres) y su contraseña desde la web ("Mi
  cuenta", último elemento del menú). Así el administrador del seed rota su contraseña tras el primer
  inicio de sesión (runbook §1.5).
  - **Cambiar la contraseña cierra las otras sesiones:** el refresh token lleva una huella de la
    contraseña; los dispositivos con otra sesión salen al login en su próxima renovación (hasta 15
    minutos). La sesión que hizo el cambio continúa con tokens nuevos.
  - **Tras desplegar, todos inician sesión de nuevo una vez:** los refresh tokens emitidos antes no
    llevan la huella y se rechazan.
  - **Contrato de `PATCH /api/users/me/password`:** ahora responde 200 con `{ accessToken,
    refreshToken }` (antes 204) y una contraseña actual incorrecta responde 400 (antes 401); límite de
    5 intentos por minuto por IP; la contraseña nueva sigue la misma regla que el registro, que ahora
    muestra los mensajes de longitud en español.
  - La web conserva los tokens que otra pestaña guardó mientras un refresh era rechazado.
  - **Sin migración, sin dependencias y sin variables nuevas.** Para volver atrás se redespliegan API
    y web anteriores juntas; las sesiones sobreviven y las contraseñas cambiadas siguen cambiadas.
  - Runbook: rotación de la contraseña del administrador semilla, borrar `SEED_ADMIN_PASSWORD` y
    recuperación de una contraseña perdida.

## [1.11.0] — 2026-10-27

Renovación mensual del reto, inscripción en bloque y retiro de actividades rechazadas. **No trae
migraciones ni variables nuevas; solo actualiza dependencias por avisos de seguridad (`next`, `multer`, `body-parser` y la baja de `zod`).** Para volver a la 1.10.0 se redespliegan API y web
juntas, porque la web usa `renewal-preview`, `renew` y `participants/bulk`, y la API cambia el retiro de
actividades rechazadas.

### Añadido

- **Inscripción en bloque** (cambio `monthly-challenge-renewal`, PR 1): **sin migración, sin
  dependencias y sin variables nuevas**; API y web se despliegan juntas. Para volver atrás se
  redespliega la versión anterior (no hay datos que deshacer).
  - `POST /api/challenges/:id/participants/bulk` (solo admin) con `{ userIds }` (de 1 a 200 UUID):
    responde `200` con `enrolled`, `alreadyEnrolled` y `skipped` (motivo `NOT_FOUND` o `INACTIVE`).
    Una sola transacción bajo el lock del reto: un reto cerrado rechaza todo con `400` y un lock que
    no se obtiene en 5 s responde `409`. Repetir la petición no inscribe a nadie nuevo; los ids
    repetidos cuentan una vez; los inscritos empiezan impagos y sin comprobante.
  - Participantes (admin): casilla por candidato, "Seleccionar todos" e "Inscribir seleccionados (N)",
    con un resumen del resultado ("3 inscritos · 1 ya estaba inscrito · 1 omitido: Luis (usuario
    inactivo)"). El "+ Inscribir" por fila sigue igual.

- **Renovación mensual** (cambio `monthly-challenge-renewal`, PR 2): **sin migración, sin
  dependencias y sin variables nuevas**; API y web se despliegan juntas. Para volver atrás se
  redespliega la versión anterior (los retos creados por una renovación son retos normales: no hay
  nada que deshacer).
  - `GET /api/challenges/:id/renewal-preview` (solo admin, solo lectura): mes siguiente, nombre
    sugerido, período (del primer al último día; diciembre pasa a enero del año siguiente), las reglas
    que se copiarían (con `budgetMode`), a quién se inscribiría y a quién se omite por inactivo, y el
    reto que ya ocupa ese mes (`existing`).
  - `POST /api/challenges/:id/renew` (solo admin) con `{ name?, copyParticipants? }`: crea el reto del
    mes siguiente en **borrador** con solo las once reglas (días válidos, minutos de FC, cuota,
    presupuesto, moneda, premio y las cinco reglas de puntaje); nunca copia pagos, comprobantes,
    actividades ni premiaciones. Con `copyParticipants: true` inscribe, en la misma transacción, a los
    participantes activos del origen, impagos y sin comprobante. Un mes ya ocupado (también por una
    carrera entre dos renovaciones) responde `409` "Ya existe un reto para M/AAAA" con
    `existingChallengeId`; un borrador de origen responde `400`. El origen no cambia.
  - Retos (admin): botón "Renovar" en los retos activos y cerrados, con un diálogo que muestra el mes
    y el período, las reglas, el nombre editable, la casilla de inscribir a los participantes activos y
    lo que no se copia; con el mes ocupado, no deja confirmar.

- **Retirar una actividad rechazada** (cambio `resubmit-rejected-activity`, incremento 1): una
  actividad rechazada se puede retirar desde "Mis actividades" para registrar ese día de nuevo.
  **Sin migración, sin dependencias y sin variables nuevas**; para volver atrás se redespliega la
  versión anterior.
  - `DELETE /api/activities/:id`: el dueño puede borrar su actividad `PENDING` o `REJECTED` mientras el
    reto no esté cerrado; una validada responde 403 "Solo se pueden eliminar actividades pendientes o
    rechazadas". Se borran también sus fotos y el motivo del rechazo; el día queda libre y el registro
    nuevo pasa por las reglas de siempre (queda pendiente de validación).
  - Panel: las filas rechazadas muestran el aviso "Puedes retirarla y registrar ese día de nuevo." y el
    botón *Retirar* con su confirmación; después aparece "Actividad retirada." con el enlace
    *Registrar ese día*.

### Cambiado

- La inscripción individual (`POST /api/challenges/:id/participants`) ahora rechaza a un usuario
  inactivo con `400` "El usuario está inactivo" (después de los `404` y antes de la comprobación de
  reto cerrado). La web nunca ofrecía usuarios inactivos, así que solo cambia para quien llama a la API.

### Seguridad

- Tres avisos altos nuevos en dependencias de producción, detectados por la auditoría de la CI:
  - `multer` pasa a 2.5.0 en el backend (GHSA-q7qp-rjg7-q26m, denegación de servicio por un `fileFilter`
    asíncrono pendiente tras cerrar la petición), con un `overrides` porque `@nestjs/platform-express` lo fija en 2.4.0.
  - `body-parser` pasa a 2.4.0 (GHSA-27r3-jxmh-p828, denegación de servicio por bytes sobrantes tras un cuerpo comprimido).
  - Se quita `zod` del frontend (GHSA-mrhx-c7xc-m3w5): era una dependencia directa que ningún archivo importaba.

- `next` pasa a 15.5.28 en el frontend: corrige GHSA-2464-fhr4-w9xw (ejecución remota de código sin
  autenticación en la API de optimización de imágenes con SVG, crítico) y GHSA-p3m5-59mp-jv5r (denegación de
  servicio con Server Actions). Producción vuelve a 0 avisos; la CI lo había detectado en la auditoría.

## [1.10.0] — 2026-10-17

Calendario "Mi mes": tarjeta de hoy, pistas de fecha al subir y grilla del mes con racha. **No trae
migraciones ni variables nuevas.** Para volver a la 1.9.0 se redespliegan API y web juntas, porque la web
usa el endpoint `GET /activities/me/calendar`.

### Añadido

- **Calendario propio del participante, incremento 1** (cambio `participant-my-month-calendar`):
  **sin migración, sin dependencias y sin variables nuevas**; API y web se despliegan juntas. Para
  volver atrás se redespliega la versión anterior (no hay datos que deshacer).
  - `GET /api/activities/me/calendar?challengeId=`: un día por fecha del período (`YYYY-MM-DD`) con
    `valid` calculado por las mismas reglas de período y día de la semana que usa el registro de
    actividades, la actividad propia del día (sin fotos ni datos ajenos) y un resumen. Solo lectura,
    responde también para retos cerrados; `userId` en la query da 400, 404 si el reto no existe y
    403 si no participas.
  - Panel: la tarjeta de hoy reemplaza el botón "Subir actividad de hoy" y guía según el día ("Hoy es
    día válido y aún no registraste tu actividad" con *Registrar hoy*, "Hoy es día de descanso",
    "El reto empieza el …", "El período del reto terminó", "Hoy ya está").
  - Subir actividad: la fecha se limita al período y a hoy, se precarga con `?date=`, y avisa "Ese día
    es de descanso en este reto", "La fecha está fuera del período del reto" o "Ya registraste una
    actividad para ese día" con el envío deshabilitado.
- **Calendario propio del participante, incremento 2: "Mi mes"** (mismo cambio): **sin migración,
  sin dependencias, sin variables nuevas y sin cambios en la API**; solo web.
  - Panel: sección **Mi mes** entre los contadores y "Mis actividades". Es una tabla con las semanas
    desde el lunes; cada día muestra su estado con símbolo, texto y color (Validado, Pendiente,
    Rechazado, Sin registro, Hoy, Descanso, Por venir), con leyenda, "X de Y días válidos
    registrados" y la racha.
  - Mientras el reto está activo, un día sin registro (o el de hoy) abre la subida con esa fecha y un
    día con actividad lleva a su fila en "Mis actividades". Descanso y por venir no son enlaces.
  - Accesible y apta para el teléfono: título y encabezados de día, nombre completo de cada día con
    su estado, `aria-current` en hoy, sin scroll horizontal a 375 px.
  - La racha (pendientes y validados seguidos, hacia atrás desde hoy; los descansos se saltan) es solo
    informativa: no cambia el puntaje, el ranking ni el premio.

## [1.9.0] — 2026-10-11

Conciliación de pagos: el admin ve qué comprobantes esperan revisión y cada participante sabe en qué
punto está su pago. **No trae migraciones ni variables nuevas.** Para volver a la 1.8.0 se redespliegan
API y web juntas.

### Añadido

- **Conciliación de pagos** (cambio `payment-reconciliation`): el admin ve qué comprobantes esperan
  su revisión y cada participante sabe en qué punto está su pago. **Sin migración, sin dependencias
  y sin variables nuevas**; API y web se despliegan juntas.
  - Regla derivada, nunca guardada: hay un *comprobante por revisar* cuando el reto cobra cuota,
    existe un comprobante y ningún pago registrado lo cubre (el pago no está registrado, o es
    parcial y el comprobante se subió después del último pago). Registrar el pago lo saca de la
    cola; desmarcarlo con el comprobante guardado lo devuelve. No suma a lo recaudado.
  - `GET /api/challenges/:id/finance` añade `proofsToReview` y, por fila, `proofToReview` y
    `proofUploadedAt` (el resto no cambia). El resumen previo al cierre usa la misma regla: un pago
    parcial con un comprobante más nuevo ahora aparece también en `proofsToReview`.
  - `me` (lecturas de retos) añade `paymentStatus`: `pending`, `in_review`, `partial` o `paid`,
    calculado en el servidor solo para la inscripción propia; `me` pasa de seis a siete claves.
  - Web, participantes del admin: tarjeta **Por revisar**, filtros Todos / Por revisar / Sin pagar /
    Parciales / Pagados con contador, e insignia "Comprobante por revisar · subido el ...".
  - Web, participante: "pendiente de pago", "comprobante en revisión", "pago parcial" (con lo que
    falta) y "pagado"; un reto sin cuota dice "Este reto no tiene cuota" y oculta el botón de subir.
  - Casos de QA TC-FIN-08, TC-FIN-09 y TC-PART-07; actualizados TC-SEC-07, TC-PART-05 y TC-CHAL-19.

## [1.8.0] — 2026-10-09

El admin puede descargar el acta de un reto cerrado en CSV, y el repositorio gana un escaneo de
secretos y un comando de formato. **No trae migraciones ni variables nuevas.** Para volver a la
1.7.0 se redespliegan API y web juntas.

### Interno

- **Escaneo de secretos** (`scripts/scan-secrets.mjs`): sin dependencias, rechaza `.env` reales,
  claves privadas, tokens, JWT y URLs de base de datos con contraseña en servidores remotos.
  Corre en el job Backend de la CI y en la batería local.
- **Comando de formato** (`scripts/format.mjs`, Prettier configurado en `.prettierrc.json`): exige
  el formato solo a los archivos nuevos, porque el código existente nunca se formateó y
  reformatearlo de golpe taparía los cambios reales. `--changed` revisa también los modificados y
  `--write` formatea.
- La batería local pasa de 11 a 13 pasos (los dos anteriores).
- Regla de trabajo "Evitar trabajo redundante y gasto de tokens" en `CLAUDE.md`.

### Añadido

- **Acta del reto cerrado en CSV** (cambio `challenge-export-csv`):
  - Nuevo `GET /api/challenges/:id/export?format=csv`: solo admin, solo retos cerrados (400 en
    otro estado), solo lectura. Una fila por participante en el orden del ranking, con días, km,
    puntaje, estado y monto de pago, si ganó (según la premiación guardada) y su premio.
  - Archivo UTF-8 con BOM, separado por comas, con los textos que empiezan con `=`, `+`, `-` o `@`
    neutralizados contra fórmulas, y nombre `acta-reto-AAAA-MM.csv`. No incluye enlaces a
    comprobantes.
  - En el Ranking de un reto cerrado, el admin ve **Descargar acta (CSV)**.
  - Runbook §5.4: acta mensual como copia del resultado fuera de Seenode (no reemplaza los
    respaldos de la base).
  - Sin migraciones ni variables nuevas.

## [1.7.0] — 2026-10-08

Cerrar un reto ahora pasa por una revisión previa, y el almacenamiento de archivos deja de crecer
con fotos que ya nadie usa. **No trae migraciones.** Variable nueva opcional
`UPLOAD_DELETE_REPLACED_PROOFS` (por defecto los comprobantes reemplazados se conservan). Para
volver a la 1.6.0 se redespliegan API y web juntas.

**Seguridad:** `next` pasa a 15.5.27 (avisos moderados GHSA-4jqv-mc3x-m676 y GHSA-mcj8-r9mp-w47p,
envenenamiento de caché SSG/ISR) y `sharp` a 0.35.5 (aviso alto GHSA-wq5f-xc86-pv6w en librsvg),
ambos en producción del frontend; producción vuelve a 0 avisos.

### Añadido

- **Cierre asistido** (cambio `assisted-challenge-close`):
  - Antes de "Cerrar reto" y de "Guardar premiación", la web muestra una revisión con las
    actividades pendientes que no contarán, los comprobantes subidos sin pago registrado, quién no
    pagó o pagó en parte, y la proyección de ganadores, sorteo y reparto.
  - Con pendientes, el botón queda bloqueado hasta marcar "Cerrar de todas formas". Los impagos
    solo informan, porque quien no pagó puede ganar.
  - Reemplaza el `confirm()` del navegador.
  - Los errores del cierre y de la premiación se ven dentro del diálogo (antes la premiación no
    mostraba sus errores), con "Reintentar" si el cierre está en curso (409).
  - Nuevo endpoint `GET /api/challenges/:id/close-preview`: solo admin, solo lectura y solo para
    retos activos.
- **Limpieza de archivos** (cambio `upload-asset-cleanup`):
  - Retirar o borrar una actividad libera sus fotos del almacenamiento después de guardar el
    cambio. La respuesta (204) no cambia aunque el borrado falle: queda un aviso en los Logs.
  - Nunca se borra un archivo que otra foto o un comprobante sigue usando, ni las fotos importadas
    (`import/...`).
  - Los comprobantes de pago reemplazados se conservan por defecto; nueva variable opcional
    `UPLOAD_DELETE_REPLACED_PROOFS=true` para liberarlos.
  - Nuevo `scripts/cloudinary-orphans.mjs`: reporte de solo lectura de archivos huérfanos
    (Cloudinary o `--local`), con categoría, tamaño total y uso del plan. Mantenimiento mensual en
    el runbook (§5.3).

## [1.6.0] — 2026-10-05

El reto cerrado pasa a ser definitivo de verdad: nada que alimente su ranking o su pote cambia
después del cierre, y el sorteo es justo y queda guardado. **No trae migraciones.** Cambios de
comportamiento para quien use la API, sin efecto en la web de esta versión. Para volver a la
1.5.0 basta redesplegar la API.

**Integración continua:** imagen `ubuntu-24.04`, Node 22, actions v7, tiempos máximos por job y
cancelación de corridas viejas en los PR (#53). Los tres jobs (Backend, Frontend y E2E de UI) son
obligatorios para fusionar en `develop` y `main`.

**Seguridad:** `source-map-js` pasa a 1.2.2 en el frontend (aviso alto GHSA-68fv-2mgg-jv7q en
producción, vía `next` → `postcss`), con lo que producción vuelve a 0 avisos.

### Cambiado

- **El reto cerrado queda congelado** (cambio `closed-challenge-freeze`, primera parte):
  - Sus actividades ya no se validan, rechazan ni borran: responden 400 "El reto está cerrado; sus
    actividades son definitivas", también para el admin.
  - La importación (archivo y Google Sheets) marca en la vista previa las filas de un reto cerrado
    y no escribe nada de ellas, ni siquiera cuentas nuevas.
  - Las escrituras que dependen del estado del reto bloquean su fila y releen el estado, así que
    ninguna se confirma después del cierre: actividades, participantes, pagos, reglas, activación y
    cada fila importada.
  - Si una escritura espera más de 5 s al cierre, responde 409 "El reto se está cerrando; vuelve a
    intentarlo en unos segundos", nunca 500.
- **Cambios de comportamiento para quien use la API:**
  - Validar de nuevo una actividad ya validada de un reto cerrado responde 400; antes no hacía
    nada.
  - Borrar una actividad de un reto cerrado responde 400 para todos, también para el admin; antes
    el admin podía, y el dueño o un extraño recibían 403.
- **La importación hace una transacción por fila**, para que un cierre pueda intercalarse entre
  filas. Los contadores cuentan solo las filas confirmadas.
- **Sorteo justo y guardado al cerrar** (cambio `closed-challenge-freeze`, segunda parte):
  - El sorteo usa una permutación uniforme (Fisher–Yates con `crypto.randomInt`); antes usaba
    `Math.random`, que no reparte igual.
  - Al cerrar un reto que necesita sorteo, se sortea una sola vez dentro del cierre y los ganadores
    se guardan como premiación con la nota reservada "Sorteo automático al cierre". Las lecturas
    posteriores devuelven siempre esos ganadores, sin sorteo pendiente.
  - Una premiación posterior del admin reemplaza al sorteo automático.
- **Un solo paso de cierre:** `POST /close`, el PATCH con `status: COMPLETED` y `POST /awards`
  sobre un reto no cerrado pasan por el mismo paso, con bloqueo exclusivo de la fila. Los premiados
  se comprueban bajo ese bloqueo.
- **Más cambios de comportamiento para quien use la API:**
  - Cerrar o premiar un reto en borrador responde 400 "Solo se puede cerrar un reto activo"; antes
    lo cerraba.
  - Un PATCH de cierre con otros campos responde 400 "Para cerrar el reto envía solo el estado".
  - La nota "Sorteo automático al cierre" está reservada en `POST /awards` (400).

## [1.5.0] — 2026-10-05

La versión con la que se estrena producción: observabilidad básica para operar la API y
protección de las subidas a Cloudinary. **No trae migraciones.**

**Antes de desplegar (dueño):**
- **En Seenode:**
  - Start Command: `npx prisma migrate deploy && exec node dist/main.js`.
  - Health check en `/api/health`.
  - `SWAGGER_ENABLED` sin definir.
  - Un monitor externo sobre `/api/health/db`.
- **En Cloudinary:** activar la entrega de PDF y, antes de abrir la URL a los participantes,
  correr las verificaciones V1 a V5 del runbook.

**Para volver a la 1.4.2:** desplegar API y web juntas, porque cambia el contrato de subida.

### Añadido

- **Observabilidad básica** (cambio `ops-observability-baseline`, spec `platform-operations`):
  - Toda respuesta trae la cabecera `X-Request-Id`; si llega una válida se reutiliza.
  - Cada petición deja una línea `[HTTP]` en JSON con ruta, estado, duración y usuario, sin
    contraseñas, tokens ni query string.
  - Un error inesperado responde un 500 genérico en español con el código para soporte, sin el
    detalle interno, y deja una sola línea `ERROR` con ese código. Los errores de negocio no
    cambian.
  - Apagado ordenado: al redesplegar se cierra la conexión a la base y queda registrado.
  - Variable `SWAGGER_ENABLED`; `PUBLIC_URL` queda documentada.

### Cambiado

- **`GET /api/health/db` responde 503** cuando la base no responde (antes respondía 200 con
  `db: 'down'`). `GET /api/health` no cambia.
- **Swagger apagado en producción** por defecto: `/api/docs` responde 404 salvo con
  `SWAGGER_ENABLED=true`.
- **Start Command de la API:** `npx prisma migrate deploy && exec node dist/main.js`, para que la
  señal de apagado llegue al proceso. El health check de Seenode sigue en `/api/health`, y
  `/api/health/db` queda para un monitor externo.
- **Contrato de subida (rompe compatibilidad; API y web salen juntas):**
  - `POST /api/upload/sign` recibe `{ challengeId, purpose }` y responde además
    `allowedFormats` y `maxBytes`. Enviar `folder` o `resourceType` responde 400.
  - El endpoint de pago del admin ya no acepta campos de comprobante (400).

### Seguridad

- **Protección de subidas** (cambio `upload-guardrails`, spec `upload-guardrails`):
  - Solo los inscritos en un reto pueden firmar subidas: las fotos requieren un reto activo y los
    comprobantes un reto sin cerrar. Quien no participa recibe 403, admin incluido.
  - La carpeta la decide el servidor: `<base>/<reto>/<usuario>/<propósito>`.
  - Los formatos van firmados: JPG, PNG, WEBP y HEIC para las fotos; además PDF para los
    comprobantes.
  - Cada foto (incluida la captura de FC) y cada comprobante deben ser archivos propios subidos a
    esa carpeta. Una imagen de otro sitio o de otro participante responde 400. La importación del
    admin no cambia.
  - Límite de firmas por cliente y minuto: `UPLOAD_SIGN_LIMIT`, 30 por defecto.
  - El simulador local de desarrollo aplica las mismas reglas.
  - La web valida el tamaño antes de subir y muestra los errores de formato y tamaño en español.
  - **Antes de abrir la URL:** en Cloudinary, activar la entrega de PDF y correr las
    verificaciones V1 a V5 del runbook.

## [1.4.2] — 2026-10-04

Parche de seguridad previo al primer despliegue: cada participante ve solo sus propios datos de
pago y nadie ve el email de los demás, salvo el admin. **No trae migraciones**; volver a la 1.4.1
es solo volver a desplegar el código, API y web juntas.

### Seguridad

- **Privacidad de los participantes** (cambio `participant-data-privacy`): un participante ya no
  recibe el email ni los datos de pago de otras personas.
  - El ranking y los resultados muestran nombres y puntajes, sin email ni estado de pago. El pote
    sigue siendo público.
  - El detalle del reto y la lista de retos activos ya no traen la lista de inscritos al
    participante; su propio pago llega en el campo nuevo `me`.
  - El listado de inscritos es solo para el admin (403 al participante).
  - El detalle de una actividad es solo para su dueño o el admin (403 "No puedes ver esta
    actividad").
  - El admin conserva todo lo que veía.

### Cambiado

- **Contrato de la API:** para un participante, `GET /challenges/active/list`,
  `GET /challenges/active` y `GET /challenges/:id` ya no incluyen `participants` y suman `me`; las
  filas de `GET /challenges/:id/results` ya no incluyen `email` ni `paid`. La web de esta versión
  ya usa la forma nueva. Sin cambios en la base de datos.

## [1.4.1] — 2026-10-04

Versión de mantenimiento: solo herramientas de desarrollo. No cambia la aplicación, la API ni los
datos, y **no trae migraciones**; volver a la 1.4.0 es solo volver a desplegar el código.

### Cambiado

- **Herramientas de desarrollo del backend al día** (cambio `upgrade-dev-tooling`): Jest 30,
  typescript-eslint 8 y ts-loader 9.6. Con esto el advisory de `braces` ≤ 3.0.3
  (GHSA-vfj7-8cjw-p6xm), que no tiene versión corregida, deja de aparecer en el backend: `npm audit`
  pasa de 37 avisos altos a 0. En el frontend solo se aplicaron las correcciones menores; quedan 7
  avisos de la misma cadena en Tailwind 3 y en el plugin de ESLint de Next.js, aceptados porque
  ninguna versión actual los resuelve. Producción sigue sin avisos y no cambia nada de la
  aplicación.

## [1.4.0] — 2026-10-03

El premio se reparte con lo recaudado, el presupuesto se calcula solo con las cuotas y un reto
cerrado ya no acepta pagos. **Antes de desplegar: esta versión trae una migración** (la primera
desde la 1.0.0); tomar el respaldo de la base que indica el runbook. Volver a la 1.3.0 exige
restaurar ese respaldo.

### Cambiado

- **El premio se reparte con lo recaudado** (spec `challenge-finance`, cambio `pot-from-collected`):
  el pote de los resultados es la suma de los pagos confirmados, no el presupuesto. El premio es
  monetario cuando el reto cobra cuota; un reto con cuota y sin pagos muestra "aún no hay pagos
  registrados". Quien no pagó puede ganar igual.
- **Presupuesto automático:** por defecto es cuota × inscritos y se recalcula al inscribir o quitar
  personas o cambiar la cuota; el admin puede fijar otro monto y volver a automático. El resumen
  financiero informa `budgetMode` (`auto` o `manual`).
- **Un reto cerrado no acepta pagos ni comprobantes** (400): el pago tardío se registra en el reto
  siguiente, y el premio de un reto cerrado queda fijo.
- **Migración de base de datos** (la primera desde la 1.0.0): `Challenge.budgetTotal` pasa a ser
  opcional. Los presupuestos en 0 o iguales a cuota × inscritos se vuelven automáticos; el resto se
  conserva como monto fijado. Tomar respaldo antes de desplegar (ver el runbook).

### Corregido

- El panel de premiación no actualizaba los ganadores sugeridos si cambiaban sin que cambiara
  el puntaje tope. Ahora la preselección sigue a la sugerencia y se conserva lo que el
  administrador marcó mientras la sugerencia no cambie. El frontend queda sin avisos de lint.

## [1.3.0] — 2026-10-02

Backend sin avisos de seguridad (NestJS 11), tres acciones que solo existían por API ahora en
la web, y retos cerrados definitivos. Sin migraciones. **Antes de desplegar:** el build necesita
acceso a `cdn.sheetjs.com` y `JWT_*_EXPIRES_IN` deben ser duraciones válidas (ver el runbook).

### Añadido

- **Acciones que solo existían por API, ahora en la web** (spec `web-api-only-actions`):
  editar las reglas de un reto en borrador o activo (mismo formulario, mes y año fijos, solo se
  envía lo que cambió), registrar un pago parcial indicando el monto recibido, y retirar una
  actividad pendiente desde "Mis actividades" con confirmación. Resuelve la observación OBS-02.

### Seguridad

- **Backend sin avisos de dependencias** (antes 12, cinco altos). NestJS 10 → 11.2.7 (Express 5,
  multer 2.4), `js-yaml` 5.4.2 por `overrides` y `xlsx` 0.20.3 desde el CDN oficial de SheetJS.
  La CI ahora falla ante cualquier aviso moderado o mayor.

### Cambiado

- `JWT_ACCESS_EXPIRES_IN` y `JWT_REFRESH_EXPIRES_IN` deben ser duraciones válidas (`900`, `15m`,
  `7d`): un valor mal escrito hace fallar el arranque con un mensaje claro.
- Instalar las dependencias del backend requiere acceso a `cdn.sheetjs.com`.
- **Un reto cerrado es definitivo:** la API rechaza (400) cualquier cambio a un reto cerrado,
  incluido devolverlo a borrador; registrar su premiación sigue permitido y volver a cerrarlo no
  es un error. Resuelve la observación OBS-03. Las herramientas de prueba borran sus retos de
  prueba en la base local (`scripts/lib/test-db.mjs`) en vez de reabrirlos.

### Corregido

- Editar un reto no comprobaba que el inicio fuera anterior al fin, como sí lo hace al crearlo.

## [1.2.0] — 2026-10-02

Los resultados de los retos cerrados se consultan en la web y el encabezado funciona en el
celular. Sin cambios de base de datos, de API ni de variables: actualizar es desplegar.

### Añadido

- **Retos cerrados en el Ranking** (spec `challenge-lifecycle`). Cualquier usuario elige un reto
  cerrado en el Ranking y ve su ranking final, los ganadores y el premio final, en solo
  lectura. La dirección (`/dashboard/results?reto=<id>`) se puede compartir, el reto activo
  del encabezado no cambia y, sin retos activos, la página ofrece los cerrados. Resuelve la
  observación OBS-01 del catálogo de casos.

### Corregido

- El encabezado no entraba: con las siete secciones del administrador el selector cortaba el
  nombre del reto, y en el celular el selector, el interruptor de tema y "Salir" quedaban fuera
  de la pantalla. Ahora la marca y los controles van arriba y las secciones en una fila propia
  que se desplaza.

## [1.1.0] — 2026-10-02

Modo claro, sesiones estables ante picos de tráfico y un catálogo de casos de prueba validado
contra las suites reales. Sin cambios de base de datos ni de API: actualizar es desplegar.

### Añadido

- **Modo claro** (spec `web-theme`). La web tiene tema claro y oscuro en todas las pantallas.
  Por defecto sigue el tema del dispositivo; un interruptor en el encabezado lo cambia y
  cada navegador recuerda la elección, aplicada antes de pintar para que no haya parpadeos.
  El contraste de ambas paletas se mide en `npm test` (frontend).
- **Catálogo de casos de prueba validado** (`docs/qa/`): 99 casos con precondiciones, datos,
  pasos, resultado esperado y las pruebas exactas que validan cada uno.
  `node scripts/validate-test-cases.mjs` corre las suites, cruza cada caso con sus pruebas y
  regenera el catálogo (Markdown y CSV) y el reporte de validación; falla si un caso falla o
  si un enlace no encuentra su prueba.
- **Capturas en la guía interactiva**: 22 pantallas de la web real en modo claro, generadas por
  `e2e/guide/capture.spec.ts` sobre un reto de demostración, dentro de un marco de ventana de
  navegador y con visor ampliado.
  `scripts/build-guide-artifact.mjs` arma una versión autocontenida para publicar.
- **Pruebas nuevas**: `backend/test/platform-rules.e2e-spec.ts` (30 reglas de la API que solo
  estaban descritas a mano) y recorridos de Playwright para la renovación de tokens, un 429
  transitorio y un corte de red durante la renovación.
- Variables `TRUST_PROXY`, `THROTTLE_LIMIT` y `THROTTLE_TTL_MS` para el limitador de peticiones.

### Cambiado

- **En producción la API confía por defecto en un proxy delante** (`TRUST_PROXY=1`), que es lo
  que ocurre en Seenode y Render. Si el servicio recibe tráfico directo, sin proxy, define
  `TRUST_PROXY=false`.
- La documentación de Swagger (`/api/docs`) informa la versión real de la API.

### Corregido

- La importación CSV dañaba acentos y eñes ("OlvidÃ© el reloj"): los CSV se leen como UTF-8,
  con o sin BOM.
- Un 429 del limitador o un corte de red cerraban la sesión del usuario. Ahora solo un 401 (o
  un refresh token rechazado) la cierra, y la web reintenta los errores transitorios.
- Cambiar de página mientras se renovaba el token enviaba al login.
- Detrás de un proxy, todos los usuarios compartían el cupo de 100 peticiones por minuto: en
  producción la API confía en un proxy por defecto y limita por IP real.
- El ranking mostraba el tope en días aunque el reto puntuara en puntos.
- El panel de premiación sugería a los empatados por días validados en vez de los ganadores
  que dan las reglas del reto.
- La cuenta regresiva de "Mi reto" marcaba "Finalizado" la noche anterior al último día en
  zonas al oeste de UTC; ahora llega a cero al terminar ese día, que sigue admitiendo
  actividades.

## [1.0.0] — 2026-09-09

Primera versión estable. El MVP queda completo: las cuatro brechas del mapa de reglas están
resueltas, la importación tiene su segunda fase, y la plataforma llega al despliegue con una
batería automatizada de punta a punta.

### Añadido

- **Varios retos activos a la vez** (spec `challenge-lifecycle`). La activación es una
  transición explícita (`DRAFT → ACTIVE`, idempotente, sin reactivar cerrados) y pueden
  coexistir varios retos abiertos. Nuevo `GET /challenges/active/list` con `isParticipant`,
  y un selector en el encabezado que recuerda la elección del participante.
- **Regla de frecuencia cardíaca automática** (spec `activity-heart-rate-compliance`).
  Nuevo campo `heartRateMinutes` en la actividad; el registro se rechaza si no llega al
  mínimo del reto o falta la captura, y el admin solo puede validar una actividad que no
  cumple con un override y una nota que queda registrada. La importación reporta esas filas
  como advertencias en vez de errores.
- **Conciliación de cuota y presupuesto** (spec `challenge-finance`). Estado de pago por
  participante (`paid`, `partial`, `unpaid`), nuevo `GET /challenges/:id/finance` con los
  totales esperado, recaudado y pendiente más la cobertura del presupuesto, y el premio por
  ganador calculado en los resultados.
- **Reglas de puntaje configurables por reto** (spec `challenge-scoring`). Puntos por día y
  por kilómetro, mínimo de días para calificar, número de ganadores y regla de desempate
  (sorteo, kilómetros o repartir entre todos). Los valores por defecto reproducen el
  comportamiento anterior.
- **Importación directa desde Google Sheets** (spec `google-sheets-import`). Endpoints de
  estado, previsualización e importación con cuenta de servicio, reutilizando la misma
  validación e idempotencia que la carga por archivo. Sin credenciales configuradas, la
  integración queda deshabilitada y la carga por archivo sigue funcionando.
- **Simulador local de subidas** para desarrollar sin credenciales de Cloudinary.
- **Batería automatizada** con un solo comando (`node scripts/run-tests.mjs`): lint,
  unitarias, build, migraciones, e2e de API, tipos, sesiones paralelas y recorridos de UI.
- **Pruebas de interfaz con Playwright** (`e2e/`): 19 recorridos sobre navegador real, con
  subida de archivos de punta a punta. Corren también en integración continua.
- **Documentación**: guía de pruebas paso a paso, batería automatizada, Playwright,
  arquitectura, reglas del reto, plantilla de importación, seguridad y despliegue.

### Corregido

- **Arranque en producción**: la compilación dejaba la salida en `dist/src/main.js` mientras
  el comando de arranque documentado usaba `dist/main.js`. El despliegue habría fallado.
  Además, el archivo de compilación incremental fuera de `dist` provocaba builds vacíos en
  silencio.
- **Subida de archivos en producción**: el simulador local se activaba por la sola ausencia
  de credenciales y su endpoint no pedía sesión, así que un despliegue sin Cloudinary dejaba
  un punto público de escritura en disco. Ahora queda deshabilitado y el endpoint exige
  sesión.
- **CORS**: sin `CORS_ORIGIN` la API caía a comodín junto con credenciales. En producción ya
  no habilita ningún origen y avisa por registro.
- **Seed en producción**: creaba participantes de demostración con contraseña conocida y
  admitía una contraseña de administrador por defecto. Ahora exige `SEED_ADMIN_PASSWORD` y
  omite los datos de demostración salvo petición explícita.
- **Fechas desfasadas**: los días se mostraban corridos un día en zonas al oeste de UTC, y
  el formulario proponía la fecha de mañana por la noche.
- **Importación**: las fechas ISO de un CSV se interpretaban con desfase de zona horaria.
- **Accesibilidad**: los campos del formulario de actividad no estaban asociados a sus
  etiquetas.

### Cambiado

- Next.js de 14.2 a 15.5 y `postcss` forzado a 8.5 para cerrar una alerta crítica; el
  frontend queda sin vulnerabilidades conocidas.
- La base de datos local se expone en el puerto 5433 y el frontend de desarrollo en el 3005,
  para no chocar con otros proyectos.
- Integración continua: tres trabajos (backend, frontend y recorridos de UI) más una puerta
  que falla ante alertas críticas de dependencias.
- Node fijado a 20 o 22 en los tres paquetes.

### Conocido y pendiente

- El backend arrastra 12 alertas de dependencias (5 altas), once transitivas de NestJS 10
  que se resuelven subiendo a NestJS 12, y `xlsx` sin versión corregida en npm. Analizadas
  en `docs/security-owasp.md`.
- La subida real a Cloudinary y la lectura real de una hoja de Google no tienen cobertura
  automatizada: requieren credenciales y se verifican a mano.
- Preguntas de negocio abiertas en `docs/challenge-rules.md`: si quien no pagó puede ganar y
  si el premio debe salir de lo recaudado en vez del presupuesto.

## [0.1.0] — 2026-05-10

MVP inicial: autenticación con roles, retos mensuales, participantes y pagos, registro y
validación de actividades, resultados con ranking y premiación, importación masiva por
archivo, salud del servicio, pruebas y despliegue documentado.
