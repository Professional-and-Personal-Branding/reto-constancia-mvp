# Ratificación del destino de despliegue — Reto de Constancia

**Fecha:** 2026-12-03. **Estado:** aprobada por el owner el 2026-12-03 (Seenode, tope de $8 por mes,
recarga de $10 sin auto-recarga antes de probar). Enmienda a
`docs/despliegue/DECISION-DESPLIEGUE.md` (2026-11-16).

**Método:** modo `ratificar`, profundidad `rapida`: dos proponentes y tres jueces (costo, seguridad,
operación), 5 agentes y unos 690.000 tokens (estimado: 450.000). Sin crítico aparte: lo hicieron los
jueces.

## Resultado

**La decisión por Seenode se mantiene, condicionada a la fase 1.** Un Web Service Basic y una base
PostgreSQL Basic: $8 por mes.

| Criterio            | Peso |  Seenode | Render $7 + Neon Free |
| ------------------- | ---: | -------: | --------------------: |
| Costo               |   20 |     3,00 |                  2,67 |
| Ajuste al stack     |   20 |     3,00 |                  2,33 |
| Seguridad           |   25 |     3,00 |                  2,67 |
| Operación           |   15 |     3,00 |                  2,00 |
| Reversibilidad      |   15 |     3,67 |                  3,00 |
| Esfuerzo            |    5 |     3,00 |                  2,33 |
| **Puntaje sobre 5** |      | **3,10** |              **2,53** |
| Primeros puestos    |      |   3 de 3 |                0 de 3 |

Sin vetos y sin necesidad de árbitro. **Plan B: Render + Neon**, que reemplaza al VPS como segunda
opción comparada hoy. El VPS no se volvió a evaluar.

## Por qué no Render + Neon

- **La cuota de Neon Free puede dejar la app caída hasta el mes siguiente.** Son 100 CU-horas: unas
  400 horas a 0,25 CU, contra 730 del mes. La API consulta la base en cada petición autenticada y el
  panel del administrador consulta cada 60 s (`frontend/app/dashboard/layout.tsx`): un panel dejado
  abierto mantiene la base despierta.
- **Cualquiera puede consumir esa cuota:** `/api/health/db` es público y el login con una cuenta
  inexistente también consulta la base.
- **Recuperación de solo 6 horas** y sin SLA en el plan gratuito.
- **La salida paga no entra en $8:** Neon Launch cuesta $0,106 por CU-hora; con la base siempre
  encendida, unos $26 en total.
- Más operación para una persona: dos paneles, vigilancia de cuota y respaldos más seguidos.

La guía `GUIA-RENDER-NEON.md` recomendaba este camino y no había contemplado el sondeo del panel ni
el consumo de la cuota por terceros.

## Lo que Seenode tiene en contra

- **Nada está probado allí.** El build, el disco, la memoria y el login con 0,25 vCPU siguen sin
  medir. Si Basic no alcanza, Standard lleva el total a $11 y Seenode queda fuera.
- **Sin margen:** $8 es el tope; un mes de 31 días da $8,15 y los impuestos se suman al pagar.
- **Hay que pagar antes de probar:** el trial ya no sirve y la recarga mínima es de $10.
- **No está documentado** que el acceso público a la base se pueda apagar, filtrar por IP o exigir
  SSL.
- **La base actual está suspendida** y Seenode puede borrarla si no se recarga en unos 7 días
  (alrededor del 2026-12-10). No tiene datos de participantes.

## Qué cambia respecto de la decisión del 2026-11-16

| Antes                            | Ahora                                                                                                                                                      |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Validar en el trial, sin tarjeta | Se valida pagando: la regla de corte 4 del runbook ya se cumplió y hay que enmendarla                                                                      |
| Tope de $10                      | Tope de $8                                                                                                                                                 |
| PostgreSQL 16 sin confirmar      | La 16.15 dejó de ofrecerse el 2026-12-22; solo queda la 18.6. La app se verificó contra la 18.6 (batería 13/13, `docs/testing.md` §6) y se usa esa versión |
| Plan B: VPS                      | Plan B: Render + Neon, tras medir el consumo de CU-horas                                                                                                   |

## Condiciones comunes a los dos candidatos

Valen cualquiera sea el destino:

- Probar `TRUST_PROXY` con dos redes y una cabecera falsa antes de invitar participantes.
- Respaldo propio con restauración verificada, cifrado y fuera del repositorio.
- Las migraciones corren solas al arrancar: auto-deploy apagado y respaldo previo.
- 2FA en GitHub, la plataforma, la base y Cloudinary, y un procedimiento escrito de rotación de
  secretos.
- Comprobantes y fotos privadas: resuelto en 1.16.0 (PR #127 y #128). Falta contar los archivos que
  ya sean públicos en la cuenta real de Cloudinary y correr V6 a V16 antes de cargar datos reales.
- La CI de los PR no construye `Dockerfile.single-service`.

## Regla y disenso

Decidió la **mayoría de primeros puestos**. Los tres jueces coincidieron en el orden y dejaron
reservas sobre Seenode:

- **Costo:** queda primero como destino vigente condicionado, no como opción comprobada.
- **Seguridad:** la fase 1 tiene que cortar si la base no ofrece SSL y algún control de acceso.
- **Operación:** si Basic no aguanta, no hay plan superior dentro del tope; la ratificación depende
  de la fase 1.

## Qué reabriría la decisión

- Basic no alcanza para el build, la memoria o el login.
- La base no ofrece ningún control del acceso público ni SSL.
- El respaldo verificado no se puede hacer contra Seenode.
- El costo real supera $8 y no aceptás el excedente.
