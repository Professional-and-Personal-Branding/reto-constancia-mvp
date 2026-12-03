## Context

- **Upload path today.** `UploadService.signUpload` signs `{ allowed_formats, folder, timestamp }`
  and returns `uploadUrl = https://api.cloudinary.com/v1_1/<cloud>/image/upload`. PDFs go up as
  `image` resources (upload-guardrails). `isOwnedAsset` accepts only
  `https://res.cloudinary.com/<cloud>/image/upload/(v<n>/)?<id>.<ext>` in Cloudinary mode and
  `<PUBLIC_URL>/uploads/<id>.<ext>` in local mode.
- **Storage of a proof.** `ChallengeParticipant.paymentProofUrl`, `paymentProofCloudinaryId` and
  `paymentProofUploadedAt`. `PATCH /challenges/:id/participants/me/payment-proof` validates the
  pair with `assertOwnedAsset`, writes it under the challenge lock and, only with
  `UPLOAD_DELETE_REPLACED_PROOFS=true`, releases the previous id after the commit.
- **Where the URL leaves the server.** `me` (`privacy.ts`, `OWN_FIELDS`) for every role; the raw
  admin rows of `GET /challenges/:id` and `GET /challenges/:id/participants` (URL **and** storage
  id). The finance summary, the close preview, the renewal and the CSV export carry no URL.
- **Internal readers of the URL.** The "proof to review" rule (`finance.service.ts`,
  `challenges.service.ts` close preview, `privacy.ts` `paymentStatus`) only tests that a proof
  exists. They keep reading the column.
- **Deletion and report.** `deleteAsset` calls `destroy(id, { resource_type: 'image',
  invalidate: true })` with no `type`, so it targets `upload`. `scripts/cloudinary-orphans.mjs`
  lists `cloudinary.api.resources({ type: 'upload', … })` only.
- **Local mode.** `saveLocal` writes `backend/uploads/<folder>/<uuid>.<ext>`; `main.ts` serves
  `/uploads` with `useStaticAssets` and no authentication. The simulator is disabled in production.
- **Web.** `lib/cloudinary.ts` posts the signed fields to `sig.uploadUrl`. The dashboard and the
  admin participants page render `<a href={paymentProofUrl} target="_blank" rel="noopener
  noreferrer">`. The web CSP only sets `frame-ancestors`, `base-uri`, `object-src` and
  `form-action`; there is no service worker or PWA manifest. `Referrer-Policy` is
  `strict-origin-when-cross-origin`.
- **Seed and tests** store external proof URLs (`https://placehold.co/…`, `https://x/…`) with
  `seed/...` ids. They must keep working.
- **Rate limiting.** A global `ThrottlerGuard` already applies to every route.
- **Deployment.** API and web ship in one service (single-service deploy), so a contract change
  between them needs no ordering. Production has no real data yet.

## Cloudinary facts this design relies on

Checked against the official documentation on 2026-12-03:

| # | Fact | Source |
|---|------|--------|
| C1 | An `authenticated` asset (original and derived) is reachable only through a signed delivery URL (`/s--SIGNATURE--/`); a wrong signature answers 401. On-the-fly transformations are not available, only eager ones. | "Control access to media" (`control_access_to_media`) |
| C2 | The documentation gives **no expiry** for signed delivery URLs: expiry exists only for token-based access and for `private_download_url`. A leaked `s--…--` URL therefore works forever. **This confirms the owner's hypothesis that `type=authenticated` alone is not enough.** | same page |
| C3 | Token-based access (and cookie-based) is a premium feature that requires the **Advanced plan or higher** and enabling by support. | same page |
| C4 | `private_download_url(public_id, format, options)` builds a signed, time-limited URL to the API `download` endpoint. It supports `type` `upload`, `private` or `authenticated` (**default `private`**, so `type: 'authenticated'` must be passed), `resource_type` (default `image`), `expires_at` (default one hour) and `attachment` (default false: the file is displayed). Each request is an authenticated API call, is **not cached by the CDN** and costs about twice the bandwidth; Cloudinary advises against embedding these URLs in pages. No plan restriction is stated. | same page |
| C5 | The delivery type is set at upload with `type`; changing it later needs `rename` with `to_type`, which gives a new delivery URL. | same page |
| C6 | A signed upload signs every parameter except `api_key`, `resource_type`, `cloud_name` and `file`; so `type` is part of the signature. | "Upload images" (`upload_images`, authenticated requests) |
| C7 | `destroy` takes `type` with **default `upload`** and `resource_type` with default `image`. | `image_upload_api_reference_destroy_by_public_id` |
| C8 | Admin API `resources` takes `type` (`upload`, `private`, `authenticated`, …, default `upload`) and `prefix`. | `admin_api_resources_get_resources` |

The owner's hypothesis is **confirmed**: signed upload with `type=authenticated`, plus an
authorized endpoint that mints an expiring `private_download_url`. A proxy through the API stays as
the fallback (D5).

**Not verified, to check on the real account before the first real proof** (runbook V6 to V9, same
style as V1 to V5):

- **V6:** a proof uploaded with the signed `type=authenticated` returns a `secure_url` of the form
  `https://res.cloudinary.com/<cloud>/image/authenticated/s--<sig>--/v<n>/<id>.<ext>`; the same
  path without the `s--…--` segment answers 401; removing or changing `type` in DevTools answers
  "Invalid Signature". (The exact signature length and the presence of the signature in the upload
  response are not documented.)
- **V7:** the link from the access endpoint opens a PDF and a JPG **inline** in a new tab, and
  fails after 5 minutes. Also check that it works with the account's "PDF and ZIP delivery"
  setting as it is (V3 already depends on it for public delivery; whether the download API is
  affected is not documented). If either fails, apply the D5 fallback.
- **V8:** `destroy` with `type: 'authenticated'` answers `ok` for an authenticated proof and
  `not found` without `type` (the exact `not found` string is only known from the 1.6.0 behaviour
  with `upload` assets). Check it on a test asset; it only matters if
  `UPLOAD_DELETE_REPLACED_PROOFS` is ever enabled.
- **V9:** `node scripts/cloudinary-orphans.mjs` lists an unreferenced authenticated proof with
  category `payment-proof`.

## Goals / Non-Goals

**Goals:** a proof can be opened only by its owner or an admin, through a link that expires in
minutes; no stored or returned value opens a proof on its own; the e2e suites can prove it in local
mode; nothing changes in the payment rules; no migration.

**Non-Goals:** see the proposal.

## Decisions

1. **D1 - Proofs are uploaded as `authenticated`.**
   - `signUpload` for `payment-proof` signs `{ allowed_formats, folder, timestamp, type:
     'authenticated' }` (alphabetical order, as the SDK requires) and returns `type:
     'authenticated'` in the signature response. For `activity` nothing changes and the response
     has no `type`.
   - The upload endpoint stays `…/image/upload`: the delivery type is a parameter, not a path.
   - The web appends `type` to the form **only when the signature carries it**, exactly as
     received. Altering it breaks the signature (C6).
   - Local mode returns `type` too, and the simulator ignores it (privacy is enforced by D6).
2. **D2 - Ownership check for proofs (Cloudinary mode).** `isOwnedAsset` keeps every current rule
   (own derived folder, length, no `..` or `\`, https, host `res.cloudinary.com`, no query or hash,
   allowed extension) and, for `payment-proof`, accepts only
   `^/<cloud>/image/authenticated/s--[A-Za-z0-9_-]+--/(v\d+/)?<id>\.(<exts>)$`. A public
   `/image/upload/` URL is rejected with the existing 400 "El comprobante debe subirse desde la
   plataforma". Activity photos keep the `/image/upload/` rule. Local mode is unchanged (the shape
   is `<PUBLIC_URL>/uploads/<id>.<ext>`).
   - Why trusting the client's URL shape is enough: the signature segment cannot grant anything we
     depend on. The server never serves the stored URL (D4); it rebuilds a link from the id and the
     format (D5). A forged segment only produces a dead value.
3. **D3 - The stored URL carries no access.** Before saving, the server removes the
   `s--…--/` segment: `paymentProofUrl` holds the canonical
   `https://res.cloudinary.com/<cloud>/image/authenticated/v<n>/<id>.<ext>`, which answers 401 on
   its own. The column keeps working as "a proof exists", as the source of the format and of the
   delivery type, and no database copy (backups included) can open a proof. No migration: the
   delivery type is derived from the stored URL (D5), so no new column is needed.
   - Trade-off accepted: after a rollback to 1.16 or earlier, proofs uploaded with this version
     cannot be opened from the old web (see Migration Plan). Storing the signed URL would make the
     rollback smoother but would put a permanent bearer link in every backup.
4. **D4 - No response carries a proof URL or storage id.**
   - `me` (`OWN_FIELDS`): `paymentProofUrl` is replaced by `hasPaymentProof` (true when the stored
     URL is not null). The key set becomes `paid`, `paidAt`, `amountPaid`, `hasPaymentProof`,
     `paymentProofUploadedAt`, `joinedAt`, plus `paymentStatus`.
   - Admin rows of `GET /challenges/:id` (`participants`) and `GET /challenges/:id/participants`:
     the same replacement, and `paymentProofCloudinaryId` is dropped. One projection function
     (`toAdminParticipantRow`) serves both, so a new endpoint cannot leak the raw row by accident.
   - `hasPaymentProof` is a payment field: it joins the list of fields that no response to a
     participant may carry about someone else.
   - The proof-to-review rule, `paymentStatus`, the finance summary and the close preview keep
     reading the columns; their outputs do not change.
5. **D5 - Access endpoints.**
   - Routes (in `ChallengesController`, `me` declared before `:userId`, like the existing PATCH):
     - `GET /challenges/:id/participants/me/payment-proof`: any authenticated user. Unknown
       challenge 404 "Reto no encontrado"; not enrolled 403 "No participas en este reto"; enrolled
       without a proof 404 "No hay comprobante cargado".
     - `GET /challenges/:id/participants/:userId/payment-proof`: `@Roles(ADMIN)`, so a participant
       gets 403 before any lookup and learns nothing about others. Unknown challenge 404; user not
       enrolled or without a proof 404 "No hay comprobante cargado".
   - Allowed in every challenge state, `COMPLETED` included: opening is a read and the proof is the
     financial evidence of a closed challenge.
   - Response 200 `{ url: string, expiresAt: string | null }` with `Cache-Control: no-store`. The
     global throttler applies; no new limit.
   - `UploadService.proofAccess(storedUrl, publicId)` classifies the stored URL with a pure
     function in `upload-policy.ts`:
     - `authenticated` (Cloudinary path `/image/authenticated/`): `cloudinary.utils.
       private_download_url(publicId, <ext of the stored URL>, { type: 'authenticated',
       resource_type: 'image', expires_at: now + 300 })`. It is computed locally (an HMAC with the
       API secret), so minting costs no Cloudinary call; `attachment` stays false so it opens
       inline. The URL carries the API key, which is not a secret, and never the API secret.
     - `public-legacy` (Cloudinary `/image/upload/`) and `external` (any other host, such as the
       seed): the stored URL as is, `expiresAt: null`. They are already public; returning them
       only through an authorized call is still strictly better than today.
     - `local` (local mode, `<PUBLIC_URL>/uploads/…`): the D6 signed link.
   - Lifetime: a constant `PROOF_LINK_TTL_SECONDS = 300` (P2). The link is used at once (D8).
   - **Fallback if V7 fails** (download not inline, or blocked by the account settings): the same
     endpoints return a URL to an API route that streams the bytes after the same authorization,
     fetched from Cloudinary with a server-side `private_download_url`. Not built unless V7 fails.
6. **D6 - Local mode keeps proofs private.**
   - `main.ts`: a middleware mounted before `useStaticAssets` answers 404 to any `/uploads/` path
     with a `/payment-proof/` segment. Activity photos stay static.
   - `GET /api/upload/local/file?id=<publicId>&exp=<unix>&sig=<hex>` (UploadController, no bearer:
     the link must open in a new tab). It exists only in local mode (404 otherwise), checks
     `sig = HMAC-SHA256(key, id + '\n' + exp)` with a constant-time compare and `exp >= now`, and
     answers 403 "Enlace vencido o no válido" otherwise. It resolves the file with the same
     path-containment rule as `deleteAsset` (never outside `uploads/`), and serves it with the
     content type of its extension, `Content-Disposition: inline`, `Cache-Control: no-store`,
     `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`.
   - The key is `randomBytes(32)` at boot: no environment variable, and links die on restart,
     which is fine in development.
7. **D7 - Deletion and the orphan report know the delivery type.**
   - `deleteAsset(publicId)`: when the id has a `/payment-proof/` segment, `destroy` with
     `type: 'authenticated'`; on `not found`, retry once with `type: 'upload'` (legacy public
     proofs). Activity ids use `upload` only. The outcome contract (`deleted`, `not_found`, throw)
     does not change, and the outcome is `not_found` only if neither type has the file. Local mode
     is unchanged.
   - `cloudinary-orphans.mjs` pages through `resources` for `type: 'upload'` and then
     `type: 'authenticated'` with the same prefix, tags each entry with its delivery type and keeps
     categories, totals and exit codes. Local mode is unchanged.
8. **D8 - Opening a proof from the web.** A helper `openPaymentProof(path)` used by both pages:
   1. on click, synchronously `const w = window.open('', '_blank')`, then `w.opener = null` (the
      user activation is still valid, so popup blockers allow it, Safari included);
   2. `await api(path)`; on success `w.location.replace(url)`; on failure `w.close()` and show
      "No se pudo abrir el comprobante. Intenta de nuevo." next to the link;
   3. if `window.open` returned `null` (blocked), show a link "Abrir comprobante" with the minted
      URL, `target="_blank"` and `rel="noopener noreferrer"`, valid for the same 5 minutes.
   - The controls become buttons styled as links (they no longer navigate by themselves), with the
     current texts "Ver comprobante cargado" and "Ver comprobante de pago" and `aria-busy` while
     loading. The "Reemplazar comprobante" label reads `hasPaymentProof`.
   - No CSP change: `connect-src` and navigation are not restricted. No service worker exists; the
     `no-store` header keeps any future one from caching links.
9. **D9 - Files already uploaded.**
   - Legacy public proofs and external seed URLs keep opening through D5, as stored.
   - Before the first deployment of this version, the runbook counts legacy public proofs in
     production: `SELECT count(*) FROM "ChallengeParticipant" WHERE "paymentProofUrl" LIKE
     '%/image/upload/%';`. **Expected: 0** (no real data yet), and nothing else is done.
   - If it is not 0 (single recommendation, by hand, nothing built): for each id, Cloudinary
     `rename` with `to_type: 'authenticated'` and `invalidate: true` (C5) from the Media Library or
     the Admin API, then update that row's `paymentProofUrl` to the canonical authenticated URL of
     D3. The proof keeps its id and upload date, so its review state does not change.
10. **D10 - Tests in local mode, with the login limit in mind.**
    - API e2e (`backend/test/payment-proof-access.e2e-spec.ts`): reuses one login per role in
      `beforeAll` (the limit is 5 per minute per IP). Covers: static 404 for a proof and 200 for an
      activity photo; owner and admin get a link that serves the bytes; another participant gets
      403 on both routes; no proof gives 404; an expired or tampered link gives 403; `me` and the
      admin rows have `hasPaymentProof` and no URL or id; a public `/image/upload/` proof URL is
      rejected (unit level, Cloudinary mode).
    - Playwright: one journey that reuses the stored sessions of the fixtures (no extra logins):
      the participant uploads a proof and opens it, the admin opens it from "Por revisar"; both
      assert the popup URL, a 200 response and `window.opener === null`.

## Risks / Trade-offs

- **Twice the bandwidth and no CDN cache** for every proof opened (C4). Proofs are opened a few
  times per participant per month; the monthly usage check of §5.3 covers it.
- **The download link leaks for 5 minutes** if someone copies it. Accepted: it is the same window
  any expiring link has, and it is far smaller than today's permanent URL.
- **HEIC proofs** open as HEIC, which most browsers outside Safari cannot display. This is already
  true today and authenticated delivery cannot use `f_auto`; out of scope.
- **API key in the link.** It is public by design in Cloudinary; the secret never leaves the server.
- **Undocumented details** (V6 to V9) are checked on the real account before the first real proof,
  as V1 to V5 already are. D5 has a fallback if V7 fails.
- **Rollback degrades proofs uploaded with this version** (D3); see below.

## Migration Plan

- **No schema migration, no data migration.** The column keeps its name and meaning ("a proof
  exists, and where it lives"); only its content for new proofs changes shape.
- **Deployment order:** API and web together (single service: one redeploy). In the two-service
  layout of the runbook's Appendix A, deploy both before letting participants in: an old web
  against the new API cannot upload proofs (it does not forward `type`) and shows no proof link.
- **Before the first real proof:** run V6 to V9 and the D9 count.
- **Rollback** to the previous tag (code only; nothing to restore):
  - uploads go back to public delivery and the old link behaviour;
  - legacy and external proofs open as before;
  - proofs uploaded with this version are stored without signature (D3): the old web shows the
    link but it answers 401. The admin can open them in the Cloudinary Media Library meanwhile;
    rolling forward restores access. Nothing is lost;
  - with `UPLOAD_DELETE_REPLACED_PROOFS=true` the old `deleteAsset` reports `not_found` for those
    files and keeps them (evidence is never lost); the old orphan report does not list them.
  - The runbook §4 gets this note for the version that ships the change.

## QA cases (to add to `docs/qa/catalog.mjs` during implementation)

- **TC-UP-10 - Comprobantes con entrega autenticada** (Alta, Seguridad, guía 4.3). Pre: participante
  de un reto activo. Datos: `POST /api/upload/sign` con `payment-proof` y `activity`. Pasos: pedir
  ambas firmas; enviar un comprobante con URL `/image/upload/` (Cloudinary). Esperado: la firma del
  comprobante incluye `type: authenticated` y la de actividad no; la URL pública se rechaza con 400
  "El comprobante debe subirse desde la plataforma"; la URL guardada no tiene segmento `s--…--`.
  Pruebas: unitarias de `upload-policy.spec.ts` y `upload.service.spec.ts`.
- **TC-UP-11 - Borrado y huérfanos con los dos tipos de entrega** (Media, Funcional, guía 8.4).
  Esperado: `deleteAsset` de un comprobante usa `authenticated` y reintenta con `upload`; el
  reporte lista ambos tipos. Pruebas: unitarias del servicio; humo del script en modo local.
- **TC-FIN-10 - Abrir un comprobante con un enlace temporal** (Alta, Seguridad, guía 3.3). Pre:
  participante con comprobante, otro participante, admin. Pasos: pedir el enlace propio, el de
  otro (como participante) y el de cualquiera (como admin); abrirlo; abrirlo vencido o alterado.
  Esperado: dueño y admin reciben `{ url, expiresAt }` y el archivo; el otro participante 403; sin
  comprobante 404 "No hay comprobante cargado"; vencido o alterado 403 "Enlace vencido o no
  válido"; la ruta estática del comprobante da 404. Pruebas: e2e de API de D10.
- **TC-FIN-11 - Ver el comprobante desde la web** (Alta, UI, guía 3.3). Esperado: "Ver comprobante
  cargado" y "Ver comprobante de pago" abren una pestaña nueva sin `opener` con el archivo; si
  falla, "No se pudo abrir el comprobante. Intenta de nuevo.". Pruebas: recorrido de Playwright de
  D10 y prueba del helper en la web.
- **TC-SEC-17 - Ninguna respuesta expone la URL ni el id de un comprobante** (Alta, Seguridad, guía
  6.1). Esperado: `me` trae `hasPaymentProof` y no `paymentProofUrl`; las filas del admin no traen
  `paymentProofUrl` ni `paymentProofCloudinaryId`. Pruebas: `privacy.spec.ts`,
  `e2e/tests/11-privacy.spec.ts` (listas de claves) y el e2e de API.

## Open Questions

- **P1 [NO BLOQUEANTE] - Activity photos and heart-rate captures.** Heart-rate captures are health
  data and stay public with this change.
  - Options: (a) leave all activity photos public; (b) a follow-up change for every activity photo;
    (c) a follow-up change for heart-rate and metrics captures first.
  - **Recommendation: (c)**, as its own change right after this one and before opening the
    platform to real participants. Thumbnails of authenticated assets need eager transformations
    (C1) and non-cached download links double the bandwidth (C4), so doing all photos at once
    weighs on the free quota; the captures are few per activity and carry the sensitive data.
    This change does not block on it.
- **P2 [NO BLOQUEANTE] - Link lifetime.** Default **5 minutes** (constant, no variable): long enough
  to open a large PDF on a slow phone, short enough that a copied link is useless soon. Options
  were 1, 5 or 60 minutes (Cloudinary's default).
- **Declared defaults (no answer needed unless the owner disagrees):** participants keep seeing
  their own proof (today's behaviour); opening is allowed on closed challenges; the stored URL
  drops the delivery signature (D3) at the cost of a degraded rollback; no access log.
