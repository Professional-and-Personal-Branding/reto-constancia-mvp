# Consolidación: Reto de Constancia en Seenode

**Situación:** decidido y sin desplegar. Decisión: [DECISION-DESPLIEGUE.md](DECISION-DESPLIEGUE.md).

Runbooks vigentes, en `D:\projects\rc-release-1160` (rama `release/1.16.0`):

- **Fases:** `docs/despliegue/RUNBOOK-DESPLIEGUE.md` (abajo, «F»).
- **Operación:** `docs/runbook-despliegue.md` (abajo, «O»).

**Todo lo que no se menciona acá sigue valiendo según F y O**: publicar, volver atrás, respaldos,
límites del plan, mantenimiento, problemas frecuentes y salida.

**Estado al 2026-12-03:** decisión aprobada. No hay aplicación creada. La base `reto-constancia-db`
está suspendida y el saldo es $0. `release/1.16.0` (`d953b5e`) incluye los comprobantes y fotos
privados; se fusionó en `main` el 2026-12-03 (#129, merge `77e0e6f`), antes de la Fase C. Se despliega
desde `main`.

**Vos:** cuentas, pagos, secretos y consolas. **Claude:** verifica y crea recursos solo con tu
confirmación, una por acción.

## Qué reemplaza del vigente (aprobado el 2026-12-03)

| Vigente                                                 | Ahora, y por qué                                                                                        |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| F, regla 3: tope de 10 USD                              | Tope de $8 por mes. Corta si la estimación del panel supera **$8,15 sin impuestos**                     |
| F, regla 4: no cargar tarjeta antes de cerrar la fase 1 | El trial ya no sirve. Se recarga $10 **sin auto-recarga** hasta cerrar la Fase C                        |
| F, fase 4 y O: se despliega `main`                      | Sin cambios: `main` ya es 1.16.0                                                                        |
| O §2: Seenode redespliega con cada push                 | Auto-deploy **apagado**; redeploy manual después del respaldo                                           |
| F, fase 4: respaldo antes de la primera migración       | La base nace vacía: el respaldo se prueba **después** del primer arranque, con datos ficticios (Fase C) |

## Reglas de corte

1. La estimación mensual supera $8,15 sin impuestos.
2. La base no admite lista de IP **ni** SSL. Poder apagar el acceso público ayuda, pero no alcanza:
   hay que abrirlo para respaldar.
3. El build se queda sin memoria, el disco pasa de 750 MB o la app se reinicia sola: Standard no
   entra en el tope.
4. No hay respaldo verificado `OK`: no se aplican migraciones nuevas ni se cargan datos reales.
5. Aparece un secreto o un dato real en un archivo versionado, en el historial de comandos o en un
   chat.
6. Una verificación de seguridad de F, fase 5, da un resultado distinto del esperado.
7. Ningún paso empuja a `main` sin tu fusión del PR.

**No cargues datos reales hasta cerrar la Fase C.**

## Fase A: cuenta (Vos)

1. Recargar $10 desde la facturación de Seenode, sin auto-recarga.
2. La base actual es PostgreSQL 18.6, la versión que se usa (Seenode ya no ofrece la 16) y no tiene datos. Tras recargar, comprobá si se reactiva; si no, borrala desde el panel y creá otra en **PostgreSQL 18**, o autorizá a Claude a crearla.
3. Activar 2FA en GitHub, Seenode y Cloudinary.

Con $10 y base más app, el saldo dura algo más de un mes. Revisalo cada semana y recargá cuando baje
de $3.

**Terminada cuando:** hay saldo, existe una sola base, en 16 y `RUNNING`, y las tres cuentas muestran
2FA activo.

## Fase B: acceso a la base (Vos y Claude)

1. Revisar en el panel si el acceso público se puede apagar, filtrar por IP o exigir SSL (regla 2).
2. Probar la conexión con SSL desde tu PC. Usá la cadena **pública** terminada solo en
   `?sslmode=require` (sin `schema=`, que `psql` rechaza). En PowerShell:

```powershell
docker compose up -d postgres
```

```powershell
$env:DATABASE_URL = Read-Host "Cadena publica con sslmode=require" -MaskInput
```

```powershell
docker exec -e DATABASE_URL reto-constancia-db sh -c 'psql "$DATABASE_URL" -tAc "select version()"'
```

```powershell
Remove-Item Env:DATABASE_URL
```

3. Cerrar el acceso público, o dejar solo tu IP.

**Acá no corras `db-backup.mjs`:** con la base vacía termina en `OK` con 0 tablas, y sin
`DATABASE_URL` respalda en silencio tu base local de `backend/.env`.

**Terminada cuando:** la consulta responde `PostgreSQL 18.x`, el control de acceso quedó anotado y el
acceso público está cerrado o limitado.

## Fase C: aplicación y verificación (Claude crea, vos cargás secretos)

1. Crear el Web Service Basic desde `main`: raíz del repositorio, Node 22, Build
   `npm run build`, Start `npm start`, puerto 3000, health `/api/health`, auto-deploy apagado.
2. Enlazar la base. Comprobar en el panel que `DATABASE_URL` use la red privada y tenga
   `schema=public&connection_limit=5`; el enlace automático puede no incluirlo.
3. Cargar las variables (F, «Valores»; F, fase 3), con `CORS_ORIGIN` igual a la URL asignada, y
   redesplegar.
4. Crear el administrador, rotar la contraseña en **Mi cuenta** y borrar `SEED_ADMIN_PASSWORD`
   (O §1.4; F, fase 1 fila 9).
5. Verificar sin sesión: F, fase 5 completa. Sus comandos son de **Git Bash**. Se esperan `200`,
   `200`, `401`, `404`, las cabeceras presentes y el límite de login con dos redes y cabecera falsa.
6. Humo automático (el `--skip-limit` es obligatorio contra Seenode):

```powershell
node scripts/single-service-smoke.mjs https://<servicio>.seenode.app --skip-limit
```

7. Tiempo de un login (responde 401, es lo esperado; mirá los segundos):

```powershell
curl.exe -s -o NUL -w "%{time_total}" -X POST https://<servicio>.seenode.app/api/auth/login -H "Content-Type: application/json" -d '{"email":"nadie@example.com","password":"incorrecta123"}'
```

8. Cloudinary y CORS (F, fase 6) y la prueba con datos ficticios (F, fase 7).
9. **Respaldo verificado**, con los datos ficticios cargados. Abrí el acceso público, cargá la cadena
   como en la Fase B y escribí una carpeta cifrada, fuera del repositorio:

```powershell
node scripts/db-backup.mjs --out <carpeta-cifrada>
```

El mensaje final puede nombrar `backups/` aunque hayas usado `--out`. Después, `Remove-Item
   Env:DATABASE_URL` y cerrá el acceso público. 10. Ver cómo redesplegar un commit anterior (F, fase 1 fila 7) y anotar tiempo de build, disco y
memoria (filas 5 y 6).

**Terminada cuando:** los puntos 5, 6 y 8 pasan; el login responde en menos de 3 s; en las métricas y
los registros del panel no hay reinicios en 24 h; el respaldo dice `OK` con más de 0 tablas y al
menos 1 fila en `_prisma_migrations`; y las mediciones están en el Registro de la fase 1 de F. Al
final, borrá los datos ficticios.

## Fase D: antes de datos reales (Vos y Claude)

- [ ] Restauración probada a mano en una base local, con los conteos iguales a los del respaldo:

```powershell
docker cp <carpeta-cifrada>\<archivo>.dump reto-constancia-db:/tmp/restaurar.dump
```

```powershell
docker exec reto-constancia-db createdb -U postgres reto_restore_manual
```

```powershell
docker exec reto-constancia-db pg_restore -U postgres --no-owner -d reto_restore_manual /tmp/restaurar.dump
```

```powershell
docker exec reto-constancia-db dropdb -U postgres reto_restore_manual
```

```powershell
docker exec reto-constancia-db rm /tmp/restaurar.dump
```

      Contá las filas **antes** de los dos últimos comandos, que borran la copia con datos.

- [ ] Archivos públicos ya existentes en la cuenta real de Cloudinary contados, y V6 a V16 en verde
      (O §1.6). Antes del primer comprobante o foto real.
- [ ] Monitor externo sobre `/api/health/db` cada 5 minutos, en verde.
- [ ] Respaldo semanal además del previo a cada migración (O pide mensual), cifrado y fuera de
      Seenode.
- [ ] Procedimiento escrito para rotar `DATABASE_URL`, los secretos JWT y la clave de Cloudinary, con
      su ruta anotada acá.

**Terminada cuando:** las cinco casillas están marcadas.

## Fase E: cerrar la release (Claude prepara, vos fusionás)

1. Registrar las mediciones y archivar `single-service-deploy` en la release siguiente.
2. Tag anotado `v1.16.0` y back-merge (#130): se hacen sin esperar la fase 1, porque #129 ya está en
   `main`.

**Terminada cuando:** las mediciones están registradas, el cambio archivado y el servicio corre un
commit de `main` que pasa F, fase 5.

## Plan B: Render + Neon

Se activa por las reglas 2 o 3. Guía en `../GUIA-RENDER-NEON.md` y borrador de propuesta en la rama
`feature/render-neon-deploy-proposal`. Antes de adoptarlo: una semana midiendo CU-horas (proyección
de hasta 60 por mes), sin sondeo continuo de la base, y aceptar las 6 horas de recuperación.

## Cierre

- [ ] Fases A a E terminadas.
- [ ] Brechas cerradas: saldo y base, recursos de Basic, control de acceso, respaldo, `TRUST_PROXY`,
      monitor.
- [ ] `.despliegue.json` actualizado.
