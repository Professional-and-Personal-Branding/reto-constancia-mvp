## Why

Payment proofs are bank receipts: names, account numbers, amounts. Today anyone who gets hold of a
proof link can open it, forever, without logging in:

- `UploadService.signUpload` signs only `allowed_formats`, `folder` and `timestamp` and uploads to
  `/image/upload`, so every proof is stored with Cloudinary's **public** delivery type.
- The database keeps that `secure_url` in `paymentProofUrl`, and the API returns it in `me`
  (`privacy.ts`, `OWN_FIELDS`) and in the admin participant rows (`GET /challenges/:id`,
  `GET /challenges/:id/participants`, which also return `paymentProofCloudinaryId`). The web puts it
  in a plain `<a href>` (participant dashboard and admin participants page).
- A URL leaks easily: browser history, a forwarded screenshot of the address bar, a shared device,
  proxy logs. Nothing ever revokes it.
- In local mode `main.ts` serves `/uploads` statically without authentication, so the e2e suites
  cannot even express "a proof is private".

This was a conscious deferral, never an accepted permanent risk: `participant-data-privacy`
(2026-10-04) listed "Signed or authenticated Cloudinary delivery" as a non-goal and its design said
"Payment proofs remain public URLs -> follow-up with Cloudinary delivery work". `upload-guardrails`
did not pick it up, and the deployment ratification of 2026-12-03 flagged it again. Production has
no real data yet, so this is the cheapest moment to close it: before the first real proof is
uploaded.

## What Changes

- **Proofs are uploaded with the `authenticated` delivery type.** The `payment-proof` signature
  also covers `type=authenticated`, the response carries `type`, and the web forwards it exactly as
  signed. Activity photos are unchanged (see Non-goals and P1 of the design).
- **The ownership check for proofs requires the authenticated delivery URL** of the participant's
  own `payment-proof` folder. A public `/image/upload/` URL is no longer accepted for new proofs.
  The server stores the URL **without** its `s--…--` delivery signature, so the database never
  holds a link that opens the file.
- **No API response carries a proof URL or storage id any more.** `me` and the admin participant
  rows expose `hasPaymentProof` (boolean) instead of `paymentProofUrl`, and the admin rows drop
  `paymentProofCloudinaryId`. The "proof to review" rule and `paymentStatus` keep reading the stored
  columns, so neither changes.
- **New authorized access endpoints** that mint a link valid for 5 minutes:
  - `GET /api/challenges/:id/participants/me/payment-proof` (the participant, own proof);
  - `GET /api/challenges/:id/participants/:userId/payment-proof` (admin only).
  Both answer `{ url, expiresAt }` with `Cache-Control: no-store`. For an authenticated asset the
  link is a Cloudinary `private_download_url` (signed, expiring, available without a paid plan);
  legacy public proofs and external seed URLs are returned as stored, with `expiresAt: null`.
- **Deletion and the orphan report know the delivery type.** `deleteAsset` targets
  `authenticated` for proofs (falling back to `upload` for legacy files) instead of reporting a
  silent `not_found`; `scripts/cloudinary-orphans.mjs` lists both `upload` and `authenticated`
  assets.
- **Local mode becomes equivalent.** `/uploads/**/payment-proof/**` is no longer served
  statically; the local link is an HMAC-signed, expiring API URL whose key is random per process.
  This lets the API e2e and Playwright suites cover the whole flow.
- **Web:** "Ver comprobante cargado" and "Ver comprobante de pago" call the endpoint on click and
  open the link in a new tab without `window.opener`, with a Spanish error when it fails.
- **Docs:** runbook (new checks V6 to V9 for the real account, a pre-deploy count of legacy public
  proofs, rollback note), QA catalog, guide, `docs/security-owasp.md`, `docs/architecture.md`,
  CHANGELOG.

> **Flags for the owner:** no schema change and **no migration**; `@@unique([month, year])` is
> untouched; **no new dependency** (the `cloudinary` SDK is already installed); **no new
> environment variable** (the 5-minute lifetime is a constant and the local HMAC key is generated
> at boot). **API contract change:** `paymentProofUrl` leaves `me` and the admin rows, and
> `paymentProofCloudinaryId` leaves the admin rows, so API and web ship together (automatic with
> the single service).

## Non-goals

- **Activity photos**, including heart-rate captures (health data). They are shown as thumbnails in
  several views, authenticated delivery forbids on-the-fly transformations, and download links are
  not cached by the CDN. They deserve their own change; see P1 in the design.
- Cloudinary token-based authentication or cookie-based access (Advanced plan or higher).
- Proxying proof bytes through the API in Cloudinary mode (kept only as the fallback if V7 fails).
- Re-typing or migrating existing files automatically. Production has none; the runbook covers the
  unlikely case by hand.
- An access log of who opened which proof.
- Changing the CSV export, renewal or close preview: they already carry no proof links.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `upload-guardrails`: the signature covers the delivery type for proofs and the web forwards it;
  the local simulator keeps proofs private; deletion and the orphan report handle both delivery
  types.
- `challenge-finance`: proofs must be authenticated uploads; no response carries a proof URL or id;
  new short-lived, authorized access to a proof, which the web uses to open it.
- `challenge-lifecycle`: the `me` projection and the admin rows of challenge reads expose
  `hasPaymentProof` instead of the proof URL and id.

## Impact

- Backend:
  - `upload/upload-policy.ts` (authenticated URL shape, canonical stored URL, delivery
    classification);
  - `upload/upload.service.ts` (`signUpload`, `deleteAsset`, access link, local signed link);
  - `upload/upload.controller.ts` (local signed file route, development only);
  - `main.ts` (static `/uploads` without `payment-proof` paths);
  - `challenges/privacy.ts`, `challenges/challenges.service.ts` (`uploadPaymentProof`,
    `listParticipants`, admin projection), `challenges/challenges.controller.ts` (two GET routes).
- Web: `lib/cloudinary.ts` (forward `type`), `lib/types.ts`, a small `openPaymentProof` helper,
  `app/dashboard/page.tsx`, `app/dashboard/admin/participants/page.tsx`.
- Script: `scripts/cloudinary-orphans.mjs`.
- Tests: unit (policy, service, privacy), API e2e in local mode (both routes, static 404, expiry
  and tampering), one Playwright journey (participant and admin open the proof), the key lists of
  `e2e/tests/11-privacy.spec.ts`, QA catalog.
- Docs: runbook §1.6, §4 and §5.3; `docs/security-owasp.md`; `docs/architecture.md` (endpoint
  table); guide steps 3.3 and 4.3; CHANGELOG `[Sin publicar]`.
