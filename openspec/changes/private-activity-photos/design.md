## Context

This design assumes `private-payment-proofs` (PR #127) is merged. What it leaves in place and this
change reuses:

- `upload-policy.ts` has a pure classifier of a stored URL: `authenticated` (Cloudinary
  `/image/authenticated/`), `public-legacy` (Cloudinary `/image/upload/`), `external` (any other
  host) and `local` (`<PUBLIC_URL>/uploads/…`), plus the canonical-URL function that strips the
  `s--…--/` segment.
- `UploadService` holds a per-process HMAC key (`randomBytes(32)` at boot) and
  `GET /api/upload/local/file` serves proofs in local mode through signed, expiring links.
- `deleteAsset` tries `authenticated` then `upload` for `payment-proof` ids; activity ids use
  `upload` only. `scripts/cloudinary-orphans.mjs` lists both delivery types.
- `main.ts` answers 404 to `/uploads/**/payment-proof/**` and still serves activity photos
  statically.
- The web has `openPaymentProof(path)` (blank tab opened synchronously, `opener = null`,
  `location.replace` with the minted link) and `lib/cloudinary.ts` forwards `type` when signed.

What this change touches today:

- **Upload of photos.** All photo types go to the same `activity` folder with the same signature;
  the `PhotoType` is chosen afterwards, in the body of `POST /activities` or
  `PUT /activities/:id/resubmission`. The upload form uploads the selected files **when the
  participant submits** ("Registrar" / "Reenviar"), not when the file is picked. No web form
  produces `METRICS` (only the API accepts it).
- **Ownership.** `isOwnedAsset` for `activity` accepts `https://res.cloudinary.com/<cloud>/image/upload/(v<n>/)?<id>.<ext>`.
- **Where a photo URL leaves the server.** Every activity response includes `photos` with the raw
  rows (`id`, `activityId`, `url`, `cloudinaryId`, `type`, `uploadedAt`): `GET /activities`
  (admin), `/activities/me`, `/activities/pending` (admin), `/activities/:id` (owner or admin) and
  the responses of create, validate, reject and resubmit. The calendar, the ranking, the export,
  the close preview and the renewal carry no photos. No participant response contains another
  participant's photos.
- **Readers in the web.** The validation queue (`<a href={p.url}><img src={p.url}>`, full
  originals as thumbnails) and the resubmission form (`existing.url`, "Otras fotos"). The
  resubmission body sends back `{ url, cloudinaryId, type }` of kept photos and the API keeps a
  photo when both equal a stored row.
- **Imports.** Admin-imported photos keep external URLs and `import/...` ids.
- **Rate limit.** A global `ThrottlerGuard` (default 100 requests per minute per IP) applies to
  every route; a full queue of thumbnails through the API would hit it.
- **Web.** No `img-src` in the CSP, no service worker, `Referrer-Policy:
  strict-origin-when-cross-origin`; API and web share an origin in the single-service deploy.
  Messages use "tú" ("Intenta de nuevo").

## Cloudinary facts this design relies on

Checked against the official documentation on 2026-12-03 (#127's C1 to C8 still apply):

| # | Fact | Source |
|---|------|--------|
| C9 | "You can't create on-the-fly transformations for authenticated assets." Only derived assets generated ahead of time (eager, at upload or with `explicit`) are reachable, always with a signature. | https://cloudinary.com/documentation/control_access_to_media (Authenticated media assets) |
| C10 | Signed delivery URLs are not documented to expire; "Once a URL is exposed … anyone with it can access the asset." | same page (Signed delivery URLs) |
| C11 | `private_download_url`: the file "isn't cached on the CDN" and such URLs "cost twice the bandwidth"; default expiry one hour; `type` `upload`, `private` or `authenticated`. No transformation parameter is documented for it. | same page (Providing time-limited access) |
| C12 | Token- and cookie-based access "require the Advanced plan or higher". | same page |
| C13 | A delivery signature "covers both the public ID and the transformations in the URL"; a mismatch answers 401; SDKs build it with `sign_url: true`. | https://cloudinary.com/documentation/delivery_url_signatures |
| C14 | Upload `type` accepts `upload`, `private`, `authenticated`; `eager` is "a list of transformations to create for the uploaded asset, instead of lazily creating them" (pipe-separated); `eager_async` (default `false`) generates them in the background. | https://cloudinary.com/documentation/image_upload_api_reference_upload |
| C15 | Free plan: 25 monthly credits; one credit = 1,000 transformations, or 1 GB managed storage, or 1 GB image bandwidth. | https://cloudinary.com/pricing |
| C16 | With Strict Transformations enabled, new derivatives can only be created through eager transformations, signed delivery URLs, allowed named transformations or allowed referral domains. | control_access_to_media (Strict transformations) |

**Could not confirm in the documentation** (checked on the real account before the first real
photo, runbook V10 to V16):

- that `eager` is part of the upload signature like any other parameter (#127's C6 implies it; the
  upload reference does not say so explicitly);
- whether a **signed** delivery URL can create a new derivative of an authenticated asset on the
  fly (C9 says no; the signatures page is silent): the design does not depend on it;
- whether signed delivery URLs of authenticated derivatives are cached by the CDN;
- that `destroy` with `invalidate: true` also removes and invalidates the derivatives;
- the upload latency of a synchronous eager list on a 10 MB HEIC;
- that the account has Strict Transformations **off** (default), which public on-the-fly
  thumbnails need (C16).

## Goals / Non-Goals

**Goals:** each photo's privacy is the participant's explicit choice, private by default; no
stored or returned value opens a private photo on its own; private thumbnails and view images open
only through links minted for the owner or an admin that expire in minutes; inside the app every
photo, private or not, is shown only to its owner and the admins; the validation queue stays
usable and costs less than today; the e2e suites prove it in local mode; no migration.

**Non-Goals:** see the proposal.

## Decisions

1. **D1 - Per-photo privacy chosen at upload, private by default (owner decision P1).**
   - Applies to every `PhotoType`; `HEART_RATE` and `METRICS` can be marked not private too.
   - "Not private" changes only the link: the photo gets public delivery, as today, so its
     Cloudinary URL opens without login and never expires. Visibility inside the app does not
     change (owner and admins only).
   - The privacy is independent of the `PhotoType`: re-tagging a kept photo (resubmission) keeps
     its delivery type.
2. **D2 - The delivery type is fixed when the file is uploaded.**
   - The web uploads at submit time, so the selector can be changed freely while the form is being
     filled; the value at the moment of "Registrar" or "Reenviar" is the one signed and uploaded.
   - After that it cannot change. To change it, the participant uploads the photo again: in a
     resubmission, "Quitar" the stored photo and pick the file again with the other choice. No
     asset is renamed (`rename` with `to_type` would be an extra API call, a new URL and new
     derivatives for little value).
   - In the resubmission form a stored photo shows its privacy read-only ("Privada" or "No
     privada") with the hint "Para cambiarla, quítala y vuelve a subirla.".
   - An activity of a challenge that is no longer `ACTIVE` cannot be resubmitted, so its photos'
     privacy is final, like the rest of its data.
3. **D3 - How the choice travels in the signature.**
   - `POST /api/upload/sign` accepts an optional `visibility`: `private` (default when absent) or
     `public`. For `payment-proof` only `private` is accepted; `public` answers 400 "Los
     comprobantes siempre son privados". Any other unknown field keeps answering 400.
   - `activity` + `private`: signs `{ allowed_formats, eager, folder, timestamp, type:
     'authenticated' }` (alphabetical) and returns `type` and `eager`.
   - `activity` + `public`: signs `{ allowed_formats, folder, timestamp }` exactly as today and
     returns neither `type` nor `eager`.
   - `payment-proof`: unchanged from #127.
   - The web sends `visibility` from the selector and forwards `type` and `eager` exactly as
     received, only when present. Altering them breaks the signature (C13 / #127's C6).
   - Both shapes use the same derived folder `<base>/<challengeId>/<userId>/activity`: no folder
     per visibility, so no new folder pattern can be smuggled in.
4. **D4 - Ownership check accepts both shapes, nothing else.**
   - Cloudinary mode, `activity`: the pathname must match exactly one of
     `^/<cloud>/image/upload/(v\d+/)?<id>\.(<exts>)$` or
     `^/<cloud>/image/authenticated/s--[A-Za-z0-9_-]+--/(v\d+/)?<id>\.(<exts>)$`, where `<id>` is
     the escaped public id, which must start with the participant's own `activity` folder (every
     existing check stays: length, no `..` or `\`, https, host `res.cloudinary.com`, no query or
     hash). `payment-proof` keeps #127's authenticated-only rule.
   - Local mode, `activity`: `<PUBLIC_URL>/uploads/<id>.<ext>` (public) or
     `<PUBLIC_URL>/uploads/_private/<id>.<ext>` (private, D9).
   - A participant can only obtain signatures for their own folder, and can choose either
     visibility, so accepting both shapes grants nothing they could not get anyway; the privacy
     of a photo is whatever shape it was really uploaded with.
   - Private URLs are stored canonical (without `s--…--/`, #127's D3). Resubmission keeps a photo
     when `cloudinaryId` matches and the canonical form of the sent `url` equals the stored one.
5. **D5 - No new column: privacy is read from the stored URL.**
   - The stored URL already records the delivery type: `/image/authenticated/` or
     `/uploads/_private/` means private; `/image/upload/` or `/uploads/<id>` means public. #127's
     classifier gains the `/uploads/_private/` case, so it returns `private` (Cloudinary
     authenticated or local private), `public` (Cloudinary upload or local public, the former
     `public-legacy`) or `external`.
   - Correct because the type is fixed at upload (D2) and the URL is written once per photo row; a
     column would duplicate it and could drift. No migration.
   - Legacy public photos uploaded before this change are, by this rule, "not private", which is
     exactly what they are.
6. **D6 - Response shape.** One projection (`withPhotoLinks`) applied by `ActivitiesService` to
   every activity it returns with photos. Each photo keeps `id`, `url`, `cloudinaryId`, `type`,
   `uploadedAt` and gains:
   - `isPrivate: boolean` (D5);
   - `thumbUrl: string`:
     - private: a D7 link, variant `thumb`;
     - public in Cloudinary: the public URL of the thumbnail transformation, built by the server
       with the SDK (on the fly, CDN-cached, permanent like the photo itself);
     - public in local mode and external: the stored URL.
   - For a private photo `url` opens nothing (401 in Cloudinary, 404 in local mode); it stays
     because the resubmission body identifies kept photos with it.
7. **D7 - Private photo route `GET /api/upload/photo` (owner decision P2, option D).**
   - Query: `id`, `variant` (`thumb` or `view`), `exp`, `sig` = hex
     `HMAC-SHA256(key, 'photo\n' + id + '\n' + variant + '\n' + exp)` with #127's per-process key.
     No bearer (loaded by `<img>` and by a new tab). Constant-time compare; expired or altered
     answers 403 "Enlace vencido o no válido"; the id must be a managed id.
   - Cloudinary: builds `cloudinary.url(id, { type: 'authenticated', sign_url: true, secure: true,
     resource_type: 'image', transformation: PHOTO_EAGER[variant] })` on the server, fetches it and
     streams the body; the signed URL never leaves the server. Upstream 404 answers 404 "Foto no
     encontrada"; other failures 502 "No se pudo cargar la foto".
   - Local: serves the file saved under `uploads/_private/` for the id, both variants.
   - Headers: image content type, `Content-Disposition: inline`, `Cache-Control: private,
     max-age=<seconds until exp>`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy:
     sandbox`.
   - Only private photos are served here; a public id answers 404 (it has its own public URL).
   - Own `@Throttle`: `PHOTO_ROUTE_LIMIT = 600` per minute per IP (constant), since the global 100
     per minute would break a full queue.
   - Lifetimes (owner decision P3): thumbnails `PHOTO_THUMB_TTL_SECONDS = 600`, with `exp` rounded
     up to the next 5-minute boundary so repeated reads of the queue reuse the browser cache; view
     links `PHOTO_VIEW_TTL_SECONDS = 300`.
8. **D8 - Eager derivatives for private photos only.**
   - `PHOTO_EAGER`: `thumb` = `c_limit,h_480,w_480/q_auto/f_jpg`, `view` =
     `c_limit,h_2000,w_2000/q_auto/f_jpg` (final strings fixed with the SDK serialization; the same
     constant feeds the signature, the delivery URL and the public thumbnail URL). No crop; `f_jpg`
     makes HEIC readable, which authenticated delivery cannot do with `f_auto` (C9).
   - Synchronous (`eager_async` not sent): derivatives exist before the activity can be submitted.
     If V12 shows uploads too slow, switch to `eager_async: true` with a placeholder for a 404
     thumbnail.
   - Public photos need no eager: their thumbnail and view are created on the first request, which
     costs the same transformation count.
9. **D9 - Local mode.**
    - The simulator reads the forwarded `type`: `authenticated` saves the file under
      `backend/uploads/_private/<folder>/<uuid>.<ext>` and returns
      `<PUBLIC_URL>/uploads/_private/<folder>/<uuid>.<ext>`; otherwise it saves and returns the
      public path as today. `public_id` is `<folder>/<uuid>` in both cases.
    - `main.ts` keeps `useStaticAssets('/uploads')` for public activity photos and extends #127's
      404 middleware to any path starting with `/uploads/_private/`, before the static route.
      `_private` cannot collide with a base folder of real data because the base folder is
      validated by `normalizeBase` and documented; implementation rejects a base starting with
      `_private`.
    - The development-only signature carries no real signature; a participant tampering with
      `type` in development only changes their own photo's privacy.
10. **D10 - Opening a photo at view size.**
    - `GET /api/activities/:id/photos/:photoId/link`: the access rule of `GET /activities/:id`
      (owner or admin; others 403 "No puedes ver esta actividad"; unknown activity 404 "Actividad
      no encontrada"; photo not of that activity 404 "Foto no encontrada"). Allowed in every
      challenge state. Answers `{ url, expiresAt }` with `Cache-Control: no-store`: a D7 `view`
      link for private photos; for public ones the public URL of the view transformation (or the
      stored URL in local mode and for external photos) and `expiresAt: null`.
    - Web: #127's helper becomes `openPrivateLink(path, errorMessage)`; `openPaymentProof` calls
      it. In the queue each thumbnail is a button "Ver foto" (accessible name with the photo type
      and its privacy); on failure "No se pudo abrir la foto. Intenta de nuevo.".
11. **D11 - Selector text (Spanish, web).**
    - Each photo field of the upload form has a radio group labelled "Privacidad de la foto" with
      "Privada (recomendado)" checked by default and "No privada". Help under "Privada": "Solo tú y
      los administradores pueden verla, con enlaces que vencen en minutos."
    - When "No privada" is selected, a warning in a `role="status"` region: "Cualquier persona que
      tenga el enlace de esta foto podrá abrirla, sin iniciar sesión y sin vencimiento. En la
      plataforma solo la verán tú y los administradores."
    - On the heart-rate capture field the warning adds, first: "Esta captura puede mostrar datos de
      salud (frecuencia cardíaca, ritmo o ubicación)."
    - The choice is not remembered between activities: each new upload starts as private.
    - The validation queue shows a small "No privada" badge on public photos, so the admin knows the
      link is permanent.
12. **D12 - Deletion and the orphan report.**
    - `deleteAsset(id)`: for every managed id, `destroy` with `type: 'authenticated'` and
      `invalidate: true`; on `not found`, once more with `type: 'upload'`. Generalizes #127's D7 to
      activity ids; outcome contract unchanged. Local mode looks in `uploads/_private/<dir>` and then
      `uploads/<dir>`, with the same path containment.
    - `scripts/cloudinary-orphans.mjs`: Cloudinary side unchanged after #127 (both types). Local
      side also walks `uploads/_private/<base>` and reports those files as private.
13. **D13 - Delivery and cost comparison.** Assumptions for a month: 30 participants, 22
    activities each, 2 photos per activity = 1,320 photos; originals ~3 MB; thumb ~30 KB; view
    ~300 KB; each pending activity shown ~3 times in the queue; the admin opens half the photos.
    Credits per C15.

    | Option for private photos | Expires | CDN cache | Transformations | Bandwidth / month | Verdict |
    |---|---|---|---|---|---|
    | Today: public originals as `<img>` | never | yes | 0 | ≈ 11.9 GB ≈ **12 credits** | not private, most expensive |
    | A. Signed delivery URL of eager derivatives in the page | **never** (C10) | yes (not verified) | ≈ 2.6 credits | ≈ **0.3 credits** | a copied link opens forever |
    | B. `private_download_url` of originals | yes | **no** (C11) | 0 | ≈ **24 credits** for thumbnails alone | exceeds the free plan; HEIC unreadable |
    | C. Token-based access | yes | yes | — | — | Advanced plan (C12) |
    | **D. API proxy with HMAC links over eager derivatives (approved)** | yes | Cloudinary CDN yes; browser per 5-min bucket | ≈ 2.6 credits | ≈ **0.3 credits** + same app egress | private and cheap |

    - Public photos use the same two transformations on the fly and the same small derivatives, with
      no API egress, so the totals hold whatever mix participants choose: about 3 to 4 credits per
      month versus ~12 today, out of 25. Derived storage adds ~0.33 GB per month.
    - Seenode egress pricing was not checked; ~0.3 GB per month is not expected to matter.
14. **D14 - Files already uploaded.**
    - Production has no real photos. By D5 any photo uploaded before this version is "not private"
      and keeps working as today. The runbook still counts them before the first deployment:
      `SELECT count(*) FROM "ActivityPhoto" WHERE url LIKE '%/image/upload/%';` **Expected: 0**.
    - If it is not 0: nothing is migrated (by D2 privacy is not changed after upload); the owner
      decides whether to ask those participants to upload them again as private.
    - Test files in the real account are found with the orphan report and deleted by hand.
15. **D15 - Tests in local mode, with the login limit in mind.**
    - API e2e (`backend/test/activity-photo-access.e2e-spec.ts`), one login per role in
      `beforeAll`: a private photo's `/uploads/_private/...` and `/uploads/...` answer 404 and a
      public photo's `/uploads/...` answers 200; `isPrivate` matches each upload; the private
      `thumbUrl` serves the file to anyone holding it until it expires; the link endpoint gives the
      owner and the admin a link, another participant 403, an unknown photo 404; expired or
      altered link 403; `visibility: public` for a proof answers 400; a resubmission that keeps a
      private photo and re-tags it keeps it private; 60 thumbnails in a row get no 429.
    - Unit (Cloudinary mode): both URL shapes accepted, other folder or delivery type rejected,
      private stored canonical, signatures of both visibilities.
    - Playwright, reusing stored sessions: the participant registers an activity with a private
      activity photo and a heart-rate capture marked "No privada" (sees the health warning); the
      admin sees both thumbnails loaded (`naturalWidth > 0`), the "No privada" badge, and opens
      "Ver foto" in a tab without `opener`; the resubmission form shows each stored photo's privacy
      read-only.

## Risks / Trade-offs

- **Accepted by the owner: health data can be public by the participant's choice.** A participant
  may mark a heart-rate or metrics capture as not private; its link then opens without login and
  never expires. Mitigations: private by default, the warning of D11 (stronger on the capture), and
  inside the app it is still visible only to the owner and the admins.
- **Privacy cannot be changed after upload** (D2); the participant has to upload the photo again.
  Accepted for simplicity and to avoid renaming assets.
- **The API carries the bytes of private photos** (~0.3 GB per month at most). Option A for
  thumbnails only is the cheaper step back if it ever matters.
- **Per-process key:** links die on restart (the queue refetches) and a second instance would
  reject them; one instance today, a shared key would need an environment variable then.
- **A copied private link opens the photo for up to 15 minutes.** Accepted, as in #127.
- **Synchronous eager slows private uploads**; V12 measures it.
- **Public thumbnails break if Strict Transformations is enabled** on the account (C16); V16 checks
  it is off. Fallback: sign eager for public photos too.
- **A missing eager derivative** shows as unavailable; fallback, not built unless V11 fails: on
  upstream 404 the route calls `explicit` once with the eager list and retries.
- **Rollback degrades private photos uploaded with this version**; see below.

## Migration Plan

- **No schema migration, no data migration.**
- **Order:** #127 merged and deployed first (or together). API and web of this change together.
- **Before the first real photo:** run V10 to V16 and the D14 count.
- **Rollback** to the previous tag (code only):
  - all uploads go back to public delivery; public photos open as before;
  - private photos uploaded with this version are stored without signature: the old web shows
    broken thumbnails for them (local private files are not served). The admin can look at them in
    the Media Library; rolling forward restores access. Nothing is lost;
  - the old `deleteAsset` reports `not_found` for private files and keeps them; the orphan report
    (Cloudinary side) still lists them.
  - The runbook §4 gets this note.

## Runbook checks (added to §1.6, after #127's V6 to V9)

- **V10:** a private activity upload returns an authenticated `secure_url` and an `eager` array
  with two entries; changing `eager` or `type` in DevTools answers "Invalid Signature"; a public
  upload returns an `/image/upload/` URL.
- **V11:** a server-side signed delivery URL of each variant answers 200 `image/jpeg`; the same URL
  with another transformation answers 4xx (C9).
- **V12:** a private 10 MB HEIC uploads with synchronous eager in under 15 s on a phone connection.
- **V13:** `destroy` with `type: 'authenticated'` and `invalidate: true` removes the asset and its
  derivatives.
- **V14:** the orphan report lists an unreferenced private activity photo with category `activity`.
- **V15:** after a week of tests, the usage dashboard shows about two transformations per photo,
  and a repeated private thumbnail fetch shows a CDN hit in the upstream headers.
- **V16:** Strict Transformations is off on the account and a public thumbnail URL answers 200.

## QA cases (to add to `docs/qa/catalog.mjs` during implementation)

- **TC-UP-12 - Firma según la privacidad elegida** (Alta, Seguridad, guía 4.2). Pasos: pedir la
  firma `activity` sin `visibility`, con `private` y con `public`; pedir `payment-proof` con
  `public`. Esperado: sin valor y `private` incluyen `type: authenticated` y `eager`; `public` no;
  el comprobante público da 400 "Los comprobantes siempre son privados". Pruebas: unitarias de
  `upload.service.spec.ts` y e2e de API.
- **TC-UP-13 - Propiedad con las dos formas de entrega** (Alta, Seguridad, guía 4.2). Esperado:
  se aceptan la URL pública y la autenticada de la carpeta propia; otra carpeta, otro tipo de
  entrega o una URL alterada dan 400 "La foto debe subirse desde la plataforma"; la privada se
  guarda sin `s--…--`. Pruebas: `upload-policy.spec.ts`, `activities.service.spec.ts`.
- **TC-UP-14 - Borrado y huérfanos de fotos privadas** (Media, Funcional, guía 8.4). Esperado:
  `deleteAsset` prueba `authenticated` y luego `upload`; en modo local busca en `_private`; el
  reporte local lista las privadas. Pruebas: unitarias y humo del script.
- **TC-ACT-32 - Miniaturas privadas con enlace temporal** (Alta, Seguridad, guía 5.1). Esperado:
  el `thumbUrl` privado sirve la imagen hasta vencer; vencido o alterado 403 "Enlace vencido o no
  válido"; las rutas estáticas de una foto privada dan 404 y la de una pública 200; 60 miniaturas
  seguidas sin 429. Pruebas: e2e de API de D15.
- **TC-ACT-33 - Abrir una foto en tamaño de vista** (Alta, Seguridad, guía 5.1). Esperado: dueño y
  admin reciben `{ url, expiresAt }` (null en las públicas); otro participante 403 "No puedes ver
  esta actividad"; foto ajena a la actividad 404 "Foto no encontrada". Pruebas: e2e de API.
- **TC-ACT-34 - Selector de privacidad al subir** (Alta, UI, guía 4.2). Esperado: cada foto viene
  "Privada (recomendado)"; al elegir "No privada" aparece la advertencia, con la de datos de salud
  en la captura de FC; la cola muestra la insignia "No privada"; "Ver foto" abre una pestaña sin
  `opener`; el reenvío muestra la privacidad de las fotos guardadas sin permitir cambiarla.
  Pruebas: recorrido de Playwright de D15.
- **TC-ACT-35 - La privacidad no cambia al reenviar** (Media, Funcional, guía 4.4). Esperado: una
  foto privada conservada y reetiquetada sigue privada; para cambiarla hay que quitarla y volver a
  subirla. Pruebas: e2e de API.
- **TC-SEC-18 - Ninguna respuesta trae un enlace permanente a una foto privada** (Alta, Seguridad,
  guía 6.1). Esperado: cada foto trae `isPrivate` y `thumbUrl`; para las privadas el enlace vence y
  `url` no abre nada; ningún participante ve fotos de otro. Pruebas: e2e de API y
  `11-privacy.spec.ts`.

## Resolved Questions (owner, 2026-12-03)

- **P1 - Scope: resolved, changes the design.** The participant chooses per photo, at upload,
  whether it is private; private by default; any `PhotoType` can be marked not private, captures
  included. "Not private" changes only the link (permanent public Cloudinary URL, as today); inside
  the app only the owner and admins see it. Implemented by D1 to D5 and D11. The resulting risk is
  accepted by the owner (see Risks).
- **P2 - Thumbnail delivery: option D approved** (API proxy over eager derivatives, D7, D13).
- **P3 - Lifetimes approved:** 10 minutes for thumbnails (rounded to 5-minute buckets) and 5
  minutes for view links.
- **P4 - Imported photos approved unchanged.**

## Open Questions

- **P5 [NO BLOQUEANTE] - Remember the participant's last choice.** Default **no**: every new photo
  starts as private (D11). Remembering "No privada" would make the less safe option sticky for
  health captures; one extra tap per public photo is a small cost.
- **P6 [NO BLOQUEANTE] - Public photos in the admin queue.** Default: show the "No privada" badge
  (D11) and nothing more. Alternative: warn the admin when a heart-rate capture is public; not
  recommended, the owner already accepted the participant's choice and the badge informs enough.
- **Declared defaults (no answer needed unless the owner disagrees):** privacy fixed at upload and
  changed only by uploading again (D2); no new column (D5); synchronous eager for private photos
  only (D8); `url` and `cloudinaryId` stay in photo objects (D6); per-process HMAC key shared with
  #127, no new environment variable; photo route limit 600 per minute per IP; no access log.
- **Dependency:** #127 must be merged before implementation starts (task 0.1).
