# Seguridad y OWASP (autenticación)

Resumen de los controles implementados, mapeados a principios de OWASP
(ASVS / Top 10 / Authentication Cheat Sheet) y dónde viven en el código.

## Controles implementados

- Hashing de contraseñas con Argon2 (no se guardan en claro):
  - `backend/src/auth/auth.service.ts` (`argon2.verify`) y `backend/src/auth/password-hash.ts`
    (`hashPassword`, el único camino para hashear contraseñas).
- Verificación argon2 constante en el login: con un email inexistente o un usuario inactivo se verifica
  contra un hash señuelo (mismos parámetros, calculado al arrancar), de modo que la latencia no revela
  qué correos tienen cuenta activa (TC-AUTH-24).
  - El hash nunca se devuelve al cliente (`sanitize()` quita `passwordHash`;
    además `SAFE_USER_SELECT` en `backend/src/users/users.service.ts`).
- Política de contraseñas (mínimo 8, letra + número, máximo 72):
  - `backend/src/auth/dto/register.dto.ts`.
- Rate limiting global y específico anti fuerza bruta:
  - Global: `ThrottlerModule` (100 req/min) en `backend/src/app.module.ts`.
  - Login/Register: 5 intentos/min; Refresh: 20/min en
    `backend/src/auth/auth.controller.ts` (`@Throttle`).
- Mensajes de error genéricos en login (no se revela si el correo existe o si
  la contraseña es la incorrecta): "Credenciales inválidas" en `auth.service.ts`.
- Tokens JWT con expiración corta y refresh separado:
  - Access token: `JWT_ACCESS_EXPIRES_IN` (default 15m) en
    `backend/src/auth/auth.module.ts`.
  - Refresh token: secreto distinto (`JWT_REFRESH_SECRET`) y
    `JWT_REFRESH_EXPIRES_IN` (default 7d) en `auth.service.ts`.
  - Los tokens terminan al cambiar la contraseña: el access token y el refresh token llevan una huella
    (`pwv`, HMAC-SHA256 del hash con `JWT_REFRESH_SECRET`, 22 caracteres). `JwtStrategy` la compara en
    cada petición (con la misma lectura por id que ya hace) y responde 401 "Sesión no válida" si falta
    o no coincide; `refresh` rechaza igual un token sin huella o con una huella vieja. Vale para el
    cambio desde "Mi cuenta", el reinicio del admin y el reinicio por el seed: la sesión que cambia la
    contraseña recibe tokens nuevos y las demás dejan de servir en su próxima petición. El hash nunca
    llega a `req.user`. Sin migración. Rotar `JWT_REFRESH_SECRET` cierra además todos los access
    tokens al instante (antes, solo al renovar): hay que iniciar sesión de nuevo.
  - `PATCH /users/me/password`: 5 intentos/min por IP (como el login), 400 si la contraseña actual
    es incorrecta (no 401, para que la web no confunda el error con una sesión vencida), misma regla
    de contraseña que el registro (8 a 72 caracteres, con letra y número) y nueva distinta de la actual.
  - `PATCH /users/me` solo acepta `name` (2 a 80 caracteres, recortado); `role`, `active` o `email`
    se rechazan con 400 por `forbidNonWhitelisted`.
  - Verificación de firma y expiración del access token en
    `backend/src/auth/strategies/jwt.strategy.ts` (`ignoreExpiration: false`).
  - Cada petición autenticada comprueba que el usuario exista y esté activo y usa su rol vigente
    de la base (no el del token): desactivar o degradar surte efecto en la siguiente petición. Nadie
    puede desactivar su propia cuenta ni dejar la plataforma sin administrador activo.
- Control de acceso por roles (RBAC):
  - `RolesGuard` + `@Roles(UserRole.ADMIN)` en endpoints sensibles
    (retos, validaciones, importación).
  - Verificado por test e2e (participante recibe 403 en rutas de admin).
  - La inscripción en bloque (`POST /challenges/:id/participants/bulk`) y la renovación mensual
    (`GET .../renewal-preview`, `POST .../renew`) son solo de administrador: el bloque tiene un tope de
    200 ids por petición y nadie puede inscribirse a sí mismo. La renovación copia solo una lista
    explícita de reglas (nunca pagos, comprobantes, actividades ni premios) y su unicidad por mes y año
    evita duplicados aun con dos peticiones simultáneas.
- Reenvío de actividades rechazadas (`PUT /activities/:id/resubmission`): solo su dueño, con el cuerpo
  cerrado por `forbidNonWhitelisted` (sin fecha, reto ni estado); las fotos nuevas deben ser subidas
  propias del participante a ese reto (`assertOwnedAsset`), las conservadas se comparan por id y url, y el
  historial de rechazos se entrega sin la identidad del admin (`rejectedById` queda interno). Las
  decisiones se toman con la fila de la actividad bloqueada (`FOR UPDATE`) tras el lock del reto.
- Usuarios deshabilitados no pueden autenticar (`active === false` -> 401)
  en `auth.service.ts` (login y refresh).
- Validación estricta de entrada (anti mass-assignment / payloads no esperados):
  - `ValidationPipe` con `whitelist` y `forbidNonWhitelisted` en
    `backend/src/main.ts` + DTOs con `class-validator`.
- Cabeceras de seguridad HTTP con Helmet (`app.use(helmet())` en `main.ts`).
- CORS restringido por entorno (`CORS_ORIGIN`) en `main.ts`.
- Secretos fuera del código, vía variables de entorno (`backend/.env.example`).
  En producción se generan fuertes: `openssl rand -base64 64`.
- Subidas de archivos a Cloudinary mediante firma temporal (el cliente no
  maneja el API secret): `backend/src/upload/`.
- Comprobantes de pago privados (datos bancarios): se suben con entrega `authenticated` (la firma
  cubre `type`), la base guarda la URL **sin** la firma de entrega y ninguna respuesta de la API lleva
  la URL ni el id (solo `hasPaymentProof`). Se abren con
  `GET /challenges/:id/participants/me/payment-proof` (el propio) o
  `.../participants/:userId/payment-proof` (solo ADMIN), que emiten un enlace que vence a los 5 minutos
  (`private_download_url`) y responden `Cache-Control: no-store`. En modo local `/uploads` no sirve los
  comprobantes y el enlace va firmado con HMAC y una clave por arranque. Límites conocidos: quien copie
  el enlace puede usarlo esos 5 minutos; no hay registro de quién abrió cada comprobante.
- Fotos de actividad (incluidas las capturas de frecuencia cardíaca, datos de salud): el participante
  elige por foto al subirla y por omisión es privada. Una privada se sube `authenticated` (la firma cubre
  `type` y `eager`), se guarda sin la firma de entrega y se sirve por `GET /upload/photo` con un enlace
  firmado con HMAC (clave por arranque) que vence: 10 a 15 minutos la miniatura, 5 la vista. La API pide
  la derivada con una URL firmada que nunca sale del servidor, porque esas URL no vencen. Los enlaces
  solo se emiten al dueño o a un admin; la privacidad se lee de la URL guardada y queda fijada al subir.
  En modo local lo privado va a `uploads/_private`, que la ruta estática no sirve.
  **Riesgo aceptado por el dueño del producto:** un participante puede marcar como «No privada» una
  captura con datos de salud; entonces su enlace abre sin sesión y no vence. Mitigaciones: privada por
  omisión, advertencia al elegir (reforzada en la captura) y, dentro de la plataforma, la ven solo su
  dueño y los administradores. Otros límites: un enlace privado copiado sirve hasta 15 minutos; no hay
  registro de quién abrió cada foto; las fotos importadas conservan su URL externa.

## Checklist de despliegue (revisar antes de producción)

- [ ] `JWT_SECRET` y `JWT_REFRESH_SECRET` fuertes, distintos entre sí y por entorno.
- [ ] `CORS_ORIGIN` apuntando solo al dominio real del frontend (sin `*`).
- [ ] `DATABASE_URL` con SSL y credenciales propias del proveedor administrado.
- [ ] Cambiar/retirar el usuario admin de demo (`SEED_ADMIN_*`); no usar passwords de ejemplo.
- [ ] HTTPS forzado (lo provee la plataforma de hosting / Seenode).
- [ ] Variables de entorno gestionadas como secretos en el panel del hosting (no en el repo).
- [ ] Revisar logs para no exponer datos sensibles.

## Estado de dependencias (revisión 2026-10-02)

Comando: `npm audit` (con y sin `--omit=dev`) en `backend/`, `frontend/` y `e2e/`.

| Proyecto | Estado | Cómo se llegó |
|---|---|---|
| Backend | **Sin vulnerabilidades** | NestJS 10 → **11.2.7** (Express 5, multer 2.4), `js-yaml` forzado a 5.4.2 con `overrides` y `xlsx` 0.20.3 desde el CDN oficial de SheetJS |
| Frontend | **Sin vulnerabilidades** | Next.js 15.5.x y `postcss` forzado a 8.5.x con `overrides` |
| E2E | **Sin vulnerabilidades** | — |

**Por qué NestJS 11 y no 12.** Las dos ramas traen las mismas dependencias corregidas (multer
2.4, Express 5.2), así que NestJS 11 cierra los 9 avisos de NestJS con un solo salto mayor y la
guía de migración oficial. NestJS 12 exige además TypeScript 6 (sus *schematics* no resuelven
con TypeScript 5), lo que suma un segundo cambio mayor sin ganancia de seguridad. Se comparó
resolviendo ambos árboles con `npm install --package-lock-only` y `npm audit` antes de tocar el
proyecto.

**`xlsx` desde el CDN de SheetJS.** SheetJS dejó de publicar en npm en la 0.18.5, que arrastra
las alertas de *prototype pollution* y ReDoS. La versión corregida (0.20.3) se instala desde
`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, que es el canal oficial del fabricante;
`package-lock.json` guarda su hash de integridad, así que un archivo alterado no se instala.
Consecuencias:

- `npm audit` no conoce ese paquete: las alertas nuevas de SheetJS se siguen en
  <https://cdn.sheetjs.com/advisories/> y en cada release se revisa si hay una versión nueva.
- El servidor que instala dependencias (CI, Seenode) necesita salida a `cdn.sheetjs.com`.

**Cambio de comportamiento a tener en cuenta.** `@nestjs/jwt` 11 exige que `JWT_ACCESS_EXPIRES_IN`
y `JWT_REFRESH_EXPIRES_IN` sean duraciones válidas (`900`, `15m`, `12h`, `7d`). Un valor mal
escrito ahora hace fallar el arranque con un mensaje que nombra la variable, en vez de emitir
tokens con una vigencia inesperada.

**CI.** El paso `npm audit --omit=dev` falla desde nivel **moderado** en backend y frontend, para
que cualquier aviso nuevo aparezca en el PR que lo introduce.

## Escaneo de secretos

`node scripts/scan-secrets.mjs` revisa los archivos versionados (o `--staged`, el índice antes de
commitear), sin dependencias. Rechaza archivos `.env` reales (solo se versiona `.env.example`),
claves privadas (`.pem`, `.key`, bloques `BEGIN PRIVATE KEY`), claves de AWS, Google y GitHub, tokens
de Slack, claves `sk-`, URLs de Cloudinary con secreto, JWT, URLs de base de datos con contraseña en
un servidor remoto y asignaciones `*_SECRET`, `*_PASSWORD` o `*_TOKEN` con un valor largo que no es un
ejemplo. Corre en la CI (job Backend) y en la batería local, y nunca imprime el valor completo. Un
falso positivo se marca con `secret-scan:allow <razón>` en la misma línea. Si un secreto real llega a
versionarse, rótalo: borrarlo del historial no lo vuelve a hacer privado.

## Reinicio de contraseña por el admin

`POST /api/users/:id/reset-password` (solo admin) entrega una contraseña temporal generada con
`crypto.randomInt` (12 caracteres sin confundibles, unos 69 bits). Controles: se muestra una sola vez
y solo se guarda su hash argon2; la respuesta lleva `Cache-Control: no-store` y `Pragma: no-cache`; la
contraseña nunca se escribe en logs, auditoría ni mensajes de error; el admin no puede reiniciar la
suya (usa Mi cuenta); el límite es de 5 por minuto por IP; el cambio de hash corta las sesiones del
usuario en su próxima renovación. Cada reinicio deja una línea `[Audit]` con `admin_password_reset`,
`actorId`, `targetId` y el `requestId` de la línea de acceso.

## Protecciones específicas de producción

- **Subida de archivos**: el simulador local solo funciona fuera de producción. Con
  `NODE_ENV=production` y sin credenciales de Cloudinary, la subida queda deshabilitada en
  vez de exponer un endpoint de escritura en disco. Además `POST /upload/local` exige sesión.
- **CORS**: sin `CORS_ORIGIN` la API no habilita orígenes cruzados en producción (en
  desarrollo refleja el origen del navegador). Nunca se usa el comodín junto con credenciales.
- **Seed**: en producción solo crea el administrador, exige `SEED_ADMIN_PASSWORD` y omite
  los datos de demo salvo que se pida explícitamente con `SEED_DEMO=true`.

## Mejoras futuras (no bloqueantes)

- Cambio de contraseña obligatorio al primer ingreso tras un reinicio del admin (necesita una
  migración con una columna `mustChangePassword`).
- Verificación de correo y flujo de "olvidé mi contraseña".
- Bloqueo temporal de cuenta tras N fallos (complementa el rate limiting por IP).
- Cabecera CSP afinada en Helmet para el frontend.
- Enumeración de cuentas por `POST /auth/register`: responde 409 "Email ya registrado" para un correo
  existente, un oráculo más barato que el tiempo de respuesta del login. Cerrarlo sin canal de correo
  rompe el alta (el 409 ayuda a los usuarios reales), y desactivar el registro público es una decisión
  de producto del owner (`login-timing-parity`, P1).
