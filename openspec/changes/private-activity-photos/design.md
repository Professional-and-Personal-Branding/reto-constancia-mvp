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
  `PUT /activities/:id/resubmission`. The web uploads the activity slot and the heart-rate slot
  with purpose `activity`; no web form produces `METRICS` (only the API accepts it).
- **Ownership.** `isOwnedAsset` for `activity` accepts `https://res.cloudinary.com/<cloud>/image/upload/(v<n>/)?<id>.<ext>`.
- **Where a photo URL leaves the server.** Every activity response includes `photos` with the raw
  rows (`id`, `activityId`, `url`, `cloudinaryId`, `type`, `uploadedAt`): `GET /activities`
  (admin), `/activities/me`, `/activities/pending` (admin), `/activities/:id` (owner or admin) and
  the responses of create, validate, reject and resubmit. The calendar, the ranking, the export,
  the close preview and the renewal carry no photos.
- **Readers in the web.** The validation queue (`<a href={p.url}><img src={p.url}>`, full
  originals as thumbnails) and the resubmission form (`existing.url`, "Otras fotos"). The
  resubmission body sends back `{ url, cloudinaryId, type }` of kept photos and the API keeps a
  photo when both equal a stored row.
- **Imports.** Admin-imported photos keep external URLs and `import/...` ids; they never pass the
  ownership check and are never deleted by the platform.
- **Rate limit.** A global `ThrottlerGuard` (default 100 requests per minute per IP) applies to
  every route. A queue with 50 pending activities and two photos each would hit it if every
  thumbnail were an API request under the global limit.
- **Web.** No `img-src` in the CSP, no service worker, `Referrer-Policy:
  strict-origin-when-cross-origin`; API and web share an origin in the single-service deploy.
- **Tests.** Fixtures build owned photo URLs in local shape without real files.

## Cloudinary facts this design relies on

Checked against the official documentation on 2026-12-03 (#127's C1 to C8 still apply; only new or
re-checked facts are listed):

| # | Fact | Source |
|---|------|--------|
| C9 | "You can't create on-the-fly transformations for authenticated assets." Only derived assets generated ahead of time (eager, at upload or with `explicit`) are reachable, always with a signature. | https://cloudinary.com/documentation/control_access_to_media (Authenticated media assets) |
| C10 | Signed delivery URLs are not documented to expire; "Once a URL is exposed … anyone with it can access the asset." | same page (Signed delivery URLs) |
| C11 | `private_download_url`: the file "isn't cached on the CDN" and such URLs "cost twice the bandwidth"; default expiry one hour; `type` `upload`, `private` or `authenticated`. No transformation parameter is documented for it. | same page (Providing time-limited access) |
| C12 | Token- and cookie-based access "require the Advanced plan or higher". | same page |
| C13 | A delivery signature "covers both the public ID and the transformations in the URL"; a mismatch answers 401; SDKs build it with `sign_url: true`. | https://cloudinary.com/documentation/delivery_url_signatures |
| C14 | Upload `type` accepts `upload`, `private`, `authenticated`; `eager` is "a list of transformations to create for the uploaded asset, instead of lazily creating them" (pipe-separated); `eager_async` (default `false`) generates them in the background. | https://cloudinary.com/documentation/image_upload_api_reference_upload |
| C15 | Free plan: 25 monthly credits; one credit = 1,000 transformations, or 1 GB managed storage, or 1 GB image bandwidth. | https://cloudinary.com/pricing |
| C16 | `private` delivery: derived versions are public by default unless Strict Transformations is enabled. | control_access_to_media (Private media assets) |

**Could not confirm in the documentation** (checked on the real account before the first real
photo, runbook V10 to V15):

- that `eager` is part of the upload signature like any other parameter (#127's C6 says every
  parameter except `api_key`, `resource_type`, `cloud_name` and `file` is signed, which includes it,
  but the upload reference does not say so explicitly);
- whether a **signed** delivery URL can create a new derivative of an authenticated asset on the
  fly (C9 says no; the signatures page is silent): the design does not depend on it;
- whether signed delivery URLs of authenticated derivatives are cached by the CDN;
- that `destroy` with `invalidate: true` also removes and invalidates the derivatives of an
  authenticated asset;
- the upload latency of a synchronous eager list on a 10 MB HEIC;
- whether `private_download_url` accepts a transformation (not needed by the recommended option).

## Goals / Non-Goals

**Goals:** no stored or returned value opens a participant photo on its own; thumbnails and the
view-size image open only through links minted for the owner or an admin that expire in minutes;
the validation queue stays usable (many thumbnails, no rate-limit errors) and costs less than today;
the e2e suites prove it in local mode; no migration.

**Non-Goals:** see the proposal.

## Decisions

1. **D1 - Every participant photo is uploaded as `authenticated` (scope, P1).**
   - The delivery type is fixed at upload (C5 of #127) but the `PhotoType` is decided later and can
     be re-tagged on resubmission; a heart-rate screenshot can also sit in the activity slot. Making
     only `HEART_RATE`/`METRICS` private would need a second purpose and folder, a rule for
     re-tagging across delivery types (a Cloudinary `rename` with `to_type` per re-tag) and would
     still leave mistagged captures public. Covering the whole `activity` purpose covers
     `HEART_RATE` and `METRICS` first by construction, with one code path.
   - `signUpload('activity')` signs `{ allowed_formats, eager, folder, timestamp, type:
     'authenticated' }` (alphabetical) and returns `type` and `eager`. `payment-proof` is unchanged
     from #127 (no `eager`: proofs are opened with `private_download_url`).
   - The web forwards `type` and `eager` exactly as received, only when present.
2. **D2 - Two eager derivatives, generated synchronously.**
   - `PHOTO_EAGER` (constant in `upload-policy.ts`): `thumb` = `c_limit,h_480,w_480/q_auto/f_jpg`
     and `view` = `c_limit,h_2000,w_2000/q_auto/f_jpg` (final strings fixed during implementation
     with the SDK's own serialization, the same constant feeding the signature and the delivery
     URL). `c_limit` keeps the whole screenshot (no crop; the web crops with CSS); `f_jpg` makes
     HEIC readable in every browser, which authenticated delivery cannot do with `f_auto` (C9).
   - Synchronous (`eager_async` not sent): the derivatives exist before the participant can submit
     the activity, so the queue never asks for a missing one. If V12 shows uploads too slow, switch
     to `eager_async: true` and accept a transient 404 thumbnail (see Risks).
3. **D3 - Ownership and stored URL.** For `activity` in Cloudinary mode `isOwnedAsset` accepts only
   `^/<cloud>/image/authenticated/s--[A-Za-z0-9_-]+--/(v\d+/)?<id>\.(<exts>)$` (same rule as #127's
   D2 for proofs); a public `/image/upload/` URL is rejected with the existing 400 "La foto debe
   subirse desde la plataforma". Before saving, create and resubmit store the canonical URL without
   `s--…--/` (#127's function). Local mode keeps the `<PUBLIC_URL>/uploads/<id>.<ext>` shape.
   - Resubmission keeps a photo when `cloudinaryId` equals a stored row and the **canonical** form
     of the sent `url` equals the stored `url`. The web sends back what it received (already
     canonical), so the rule of `activity-resubmission` reads the same; normalizing on the server
     only avoids a spurious 400 if a client sends the signed form.
4. **D4 - Response shape: `thumbUrl` added, `url` kept but inert.**
   - One projection (`withPhotoLinks`) applied by `ActivitiesService` to every activity it returns
     with photos (create, findAll and its callers, findOne/findOneForViewer, validate, reject,
     resubmit). Each photo gets `thumbUrl: string`.
   - `url` and `cloudinaryId` stay because the resubmission body identifies kept photos with them
     (changing that is a second contract change for no privacy gain: for an authenticated photo the
     canonical `url` answers 401 and the id alone opens nothing, C9/C13). Removing them is rejected.
   - Classification of each photo with #127's classifier:
     - `authenticated` and `local`: `thumbUrl` is a signed link to D5's route, variant `thumb`;
     - `public-legacy` and `external` (imports, seed): `thumbUrl` equals the stored URL; they are
       already public.
   - Minting is a local HMAC (no Cloudinary call), so long lists cost nothing extra.
5. **D5 - Photo file route `GET /api/upload/photo`.**
   - Query: `id` (public id), `variant` (`thumb` or `view`), `exp` (unix seconds), `sig` (hex
     `HMAC-SHA256(key, 'photo\n' + id + '\n' + variant + '\n' + exp)`), with #127's per-process key;
     the `photo` prefix separates it from proof links. No bearer: it is loaded by `<img>` and by a
     new tab. Constant-time compare; expired or altered answers 403 "Enlace vencido o no válido"
     (#127's message); `id` must be a managed id (`isManagedId`, no `..`, no `\`).
   - Cloudinary mode: builds `cloudinary.url(id, { type: 'authenticated', sign_url: true, secure:
     true, resource_type: 'image', transformation: PHOTO_EAGER[variant] })` on the server, fetches
     it and streams the body. The signed delivery URL never leaves the server. Upstream 404 answers
     404 "Foto no encontrada"; any other upstream failure answers 502 "No se pudo cargar la foto".
   - Local mode: serves the original file of the id (same lookup and path containment as
     `deleteAsset`) for both variants; there are no derivatives.
   - Headers: `Content-Type` of the served image, `Content-Disposition: inline`,
     `Cache-Control: private, max-age=<seconds until exp>`, `X-Content-Type-Options: nosniff`,
     `Content-Security-Policy: sandbox`.
   - Rate limit: `@Throttle` of its own, `PHOTO_ROUTE_LIMIT = 600` per minute per IP (constant).
     Links are unforgeable and short-lived, so the limit only guards against abuse of a leaked
     link; the global 100/min would break a full queue.
   - Link lifetime, thumbnails: `exp` is rounded **up to the next 5-minute boundary** after
     now + 10 minutes (`PHOTO_THUMB_TTL_SECONDS = 600`, bucket 300). Two fetches of the queue within
     the same bucket mint identical URLs, so the browser cache answers instead of a new request to
     the API and Cloudinary.
6. **D6 - Opening a photo at view size.**
   - `GET /api/activities/:id/photos/:photoId/link`: the same access rule as
     `GET /activities/:id` (owner or admin; others 403 "No puedes ver esta actividad"; unknown
     activity 404 "Actividad no encontrada"; photo not of that activity 404 "Foto no encontrada").
     Allowed in every challenge state. Answers `{ url, expiresAt }` with `Cache-Control: no-store`:
     a D5 link with variant `view` and `PHOTO_VIEW_TTL_SECONDS = 300` for `authenticated` and
     `local`; the stored URL and `expiresAt: null` for `public-legacy` and `external`.
   - Why not `private_download_url` (as proofs do): twice the bandwidth and no CDN cache (C11), and
     a HEIC original would not display. The view derivative is a JPEG of at most 2000 px, enough to
     read a watch screenshot.
   - Web: #127's helper becomes `openPrivateLink(path, errorMessage)`; `openPaymentProof` calls it.
     In the queue each thumbnail is a button "Ver foto" (accessible name with the photo type) that
     opens the view link; on failure "No se pudo abrir la foto. Intenta de nuevo.".
7. **D7 - Delivery comparison (questions 1 and 2 of the brief).** Assumptions for a month: 30
   participants, 22 activities each, 2 photos per activity = 1,320 photos; originals ~3 MB; thumb
   ~30 KB; view ~300 KB; each pending activity shown ~3 times in the queue; the admin opens half the
   photos at view size. Credits per C15.

   | Option | Expires | CDN cache | Transformations | Cloudinary bandwidth / month | Verdict |
   |---|---|---|---|---|---|
   | Today: public originals as `<img>` | never | yes | 0 | 1,320 × 3 × 3 MB ≈ 11.9 GB ≈ **12 credits** | not private, and the most expensive |
   | A. Signed delivery URL of eager derivatives in the page | **never** (C10) | yes (not verified) | 2,640 ≈ 2.6 credits | ≈ 0.12 GB thumbs + 0.2 GB views ≈ **0.3 credits** | cheap, but a copied link opens health data forever |
   | B. `private_download_url` of originals | yes | **no** (C11) | 0 | 2 × 11.9 GB ≈ **24 credits** for thumbs alone | exceeds the free plan; HEIC unreadable |
   | C. Token-based access | yes | yes | — | — | Advanced plan (C12) |
   | **D. API proxy with HMAC links over eager derivatives (chosen)** | yes (10 min thumbs, 5 min view) | Cloudinary CDN yes (server fetch); browser cache per bucket | 2,640 ≈ 2.6 credits | ≈ **0.3 credits**, plus the same ~0.3 GB of app egress | private and cheap |

   - D adds ~0.33 GB of derived storage per month (≈ 0.33 credits, cumulative) and the same egress
     on the API host. Total ≈ 3 to 4 credits per month versus ~12 today, out of 25.
   - The originals keep using ~4 GB of storage per month (unchanged by this change; non-goal).
   - Seenode egress pricing for the app was not checked; at ~0.3 GB per month it is not expected to
     matter.
8. **D8 - Local mode.** `main.ts` no longer mounts `useStaticAssets('/uploads')`; #127's 404
   middleware becomes unnecessary and is removed with it. Photos open only through D5; proofs keep
   #127's route. The local simulator keeps saving to `backend/uploads/` and returns the same
   `<PUBLIC_URL>/uploads/…` `secure_url`, which no longer serves anything. The simulator returns
   `type` and `eager` in the signature and ignores them.
9. **D9 - Deletion and the orphan report.**
   - `deleteAsset(id)`: for every managed id, `destroy` with `type: 'authenticated'` and
     `invalidate: true`; on `not found`, retry once with `type: 'upload'` (legacy). This
     generalizes #127's D7 from `payment-proof` ids to all managed ids; the outcome contract is
     unchanged. Derivatives go with the asset (V13).
   - `scripts/cloudinary-orphans.mjs`: no change (already lists both types after #127). Derivatives
     are not separate resources and are not listed.
10. **D10 - Files already uploaded (question 3).**
    - Production has no real photos. Before the first deployment of this version the runbook counts
      public photos: `SELECT count(*) FROM "ActivityPhoto" WHERE url LIKE '%/image/upload/%';`
      **Expected: 0**, nothing else to do.
    - Test files in the real account (from the V checks of #127 and this change) are found with the
      orphan report and deleted by hand, as today.
    - If the count is not 0 (single recommendation, by hand, nothing built): for each id, `rename`
      with `to_type: 'authenticated'` and `invalidate: true`, then `explicit` with
      `type: 'authenticated'` and the same eager list, then update that row's `url` to the canonical
      authenticated URL. Until then those photos keep working as `public-legacy`.
    - Dev and CI databases: local URLs keep working through D5 (classified `local`).
11. **D11 - Authorization summary.** Thumbnails and view links are minted only inside responses or
    endpoints that already enforce owner-or-admin (`/activities/me`, `/activities/:id`, admin
    routes, the activity's own mutations); the link endpoint repeats the rule. No participant
    response contains another participant's photos (unchanged). The HMAC binds id, variant and
    expiry, not the viewer: a link copied during its 10 minutes opens the photo, accepted as in
    #127.
12. **D12 - Tests in local mode, with the login limit in mind.**
    - API e2e (`backend/test/activity-photo-access.e2e-spec.ts`), one login per role in `beforeAll`:
      `/uploads/...` of a photo answers 404; `thumbUrl` of the owner's and the admin's responses
      serves the file; the link endpoint gives the owner and the admin a working view link, another
      participant 403, an unknown photo 404; expired or altered link 403; a public
      `/image/upload/` photo URL is rejected (unit level, Cloudinary mode); 60 thumbnail requests in
      a row do not get 429.
    - Playwright: one journey reusing stored sessions: the participant registers an activity with a
      heart-rate capture; the admin sees both thumbnails loaded (`naturalWidth > 0`) in the queue
      and opens "Ver foto" in a tab without `opener`; the resubmission form shows the stored
      previews.

## Risks / Trade-offs

- **The API carries photo bytes** (~0.3 GB per month by D7) and one request per thumbnail.
  Thumbnails are small and the Cloudinary side is CDN-cached; the rounded expiry lets the browser
  cache repeat views. If it ever matters, option A for thumbnails only is the cheaper step back.
- **Per-process key:** links die on restart (the queue refetches) and a second API instance would
  reject the first one's links. The single-service deploy runs one instance; scaling out needs a
  shared key (an environment variable), flagged then.
- **A copied link opens the photo for up to 10 minutes.** Accepted, same reasoning as #127.
- **Synchronous eager slows the upload** of large files; V12 measures it. Fallback: `eager_async`
  and a placeholder for a 404 thumbnail.
- **If an eager derivative is missing** (failed generation, legacy file renamed by hand) the photo
  shows as unavailable; fallback, not built unless V11 fails: on upstream 404 the route calls
  `explicit` once with the eager list and retries.
- **Undocumented details** (V10 to V15) are checked on the real account before the first real
  photo.
- **Rollback degrades photos uploaded with this version** (canonical URL is inert); see below.

## Migration Plan

- **No schema migration, no data migration.** `ActivityPhoto.url` keeps its name and meaning;
  only its content for new photos changes shape.
- **Order:** #127 merged and deployed first (or together). API and web of this change together
  (single service: one redeploy).
- **Before the first real photo:** run V10 to V15 and the D10 count.
- **Rollback** to the previous tag (code only):
  - uploads go back to public delivery; legacy and external photos open as before;
  - photos uploaded with this version are stored without signature: the old web shows broken
    thumbnails for them. The admin can look at them in the Media Library; rolling forward restores
    access. Nothing is lost;
  - the old `deleteAsset` reports `not_found` for those files and keeps them; the orphan report
    still lists them (it already knows both types after #127).
  - The runbook §4 gets this note.

## Runbook checks (added to §1.6, after #127's V6 to V9)

- **V10:** an activity upload with the signed `type` and `eager` returns an authenticated
  `secure_url` and an `eager` array with two entries; changing `eager` in DevTools answers
  "Invalid Signature".
- **V11:** a server-side signed delivery URL of each variant answers 200 `image/jpeg`; the same URL
  with another transformation answers 4xx (no on-the-fly derivative, C9).
- **V12:** uploading a 10 MB HEIC with synchronous eager finishes in a reasonable time on a phone
  connection (target under 15 s); otherwise apply the `eager_async` fallback.
- **V13:** `destroy` with `type: 'authenticated'` and `invalidate: true` removes the asset and its
  derivatives (the signed derivative URL answers 404 afterwards).
- **V14:** the orphan report lists an unreferenced authenticated activity photo with category
  `activity`.
- **V15:** after a week of tests, the usage dashboard shows about two transformations per uploaded
  photo, and a repeated thumbnail fetch from the API shows a CDN hit in the response headers.

## QA cases (to add to `docs/qa/catalog.mjs` during implementation)

- **TC-UP-12 - Fotos de actividad con entrega autenticada** (Alta, Seguridad, guía 4.2). Pre:
  participante de un reto activo. Pasos: pedir la firma `activity`; crear una actividad con una URL
  `/image/upload/` (modo Cloudinary). Esperado: la firma incluye `type: authenticated` y `eager`; la
  URL pública se rechaza con 400 "La foto debe subirse desde la plataforma"; la URL guardada no
  tiene segmento `s--…--`. Pruebas: unitarias de `upload-policy.spec.ts`, `upload.service.spec.ts`
  y `activities.service.spec.ts`.
- **TC-UP-13 - Borrado de fotos autenticadas** (Media, Funcional, guía 8.4). Esperado:
  `deleteAsset` de una foto usa `authenticated` y reintenta con `upload`. Pruebas: unitarias del
  servicio.
- **TC-ACT-32 - Miniaturas con enlace temporal** (Alta, Seguridad, guía 5.1). Pre: actividad con
  foto y captura de FC. Pasos: leerla como dueño y como admin; pedir cada `thumbUrl`; pedirlo
  vencido o alterado; pedir `/uploads/...`. Esperado: 200 con la imagen y `Cache-Control: private`;
  vencido o alterado 403 "Enlace vencido o no válido"; `/uploads/...` 404; 60 miniaturas seguidas
  sin 429. Pruebas: e2e de API de D12.
- **TC-ACT-33 - Abrir una foto en tamaño de vista** (Alta, Seguridad, guía 5.1). Esperado: dueño y
  admin reciben `{ url, expiresAt }`; otro participante 403 "No puedes ver esta actividad"; foto
  ajena a la actividad 404 "Foto no encontrada". Pruebas: e2e de API de D12.
- **TC-ACT-34 - Cola de validación con fotos privadas** (Alta, UI, guía 5.1). Esperado: las
  miniaturas cargan, "Ver foto" abre una pestaña sin `opener`; si falla, "No se pudo abrir la foto.
  Intenta de nuevo."; el formulario de reenvío muestra las fotos guardadas. Pruebas: recorrido de
  Playwright de D12.
- **TC-SEC-18 - Ninguna respuesta trae un enlace permanente a una foto** (Alta, Seguridad, guía
  6.1). Esperado: cada foto trae `thumbUrl` firmado y vencible; `url` de una foto autenticada no
  abre nada. Pruebas: e2e de API y `11-privacy.spec.ts`.

## Open Questions

- **P1 [BLOQUEANTE] - Scope: which photos become private.**
  - Options: (a) only `HEART_RATE` and `METRICS` (a second upload purpose and folder for captures,
    plus a rule for re-tagging); (b) every photo uploaded by a participant, which covers
    `HEART_RATE` and `METRICS` first by construction (D1); (c) (b) now plus imported photos.
  - **Recommendation: (b).** The type is the participant's claim and can be re-tagged, so (a)
    leaves mistagged captures public and costs a second code path; (b) costs about the same as (a)
    (D7) and less than today. (c) is out of reach: imports are external URLs the admin supplies.
    Blocking because the spec deltas are written for (b); with (a) D1, D3 and the
    `upload-guardrails` deltas change.
- **P2 [NO BLOQUEANTE] - Thumbnail delivery.** Default **D (API proxy over eager derivatives)**, D7.
  Option A is cheaper for the API but hands out links that never expire; B exceeds the free plan.
- **P3 [NO BLOQUEANTE] - Link lifetimes.** Default thumbnails **10 minutes** (rounded to 5-minute
  buckets) and view links **5 minutes** (same as proofs), as constants: long enough for a queue
  session, short enough that a copied link dies soon.
- **P4 [NO BLOQUEANTE] - Imported photos.** Default: unchanged (external URLs supplied by the
  admin). The guide reminds the admin not to import links to captures with health data.
- **Declared defaults (no answer needed unless the owner disagrees):** synchronous eager (D2);
  view derivative capped at 2000 px with no access to the original from the web; `url` and
  `cloudinaryId` stay in photo objects (D4); per-process HMAC key shared with #127, no new
  environment variable (one instance); photo route limit 600 per minute per IP; no access log.
- **Dependency:** #127 must be merged before implementation starts; it is not a question for the
  owner but a precondition of task 0.
