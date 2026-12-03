## Why

Activity photos include heart-rate and metrics captures (`PhotoType` `HEART_RATE` and `METRICS`):
screenshots of a watch or app with heart rate, zones, pace and sometimes location. They are health
data. Today anyone who gets hold of one of their links can open it, forever, without logging in:

- `UploadService.signUpload` signs only `allowed_formats`, `folder` and `timestamp` for the
  `activity` purpose, so every photo is stored with Cloudinary's **public** delivery type.
- The database keeps that `secure_url` in `ActivityPhoto.url` and every activity response returns
  it (`GET /activities`, `/activities/me`, `/activities/pending`, `/activities/:id` and the
  responses of create, validate, reject and resubmit). The admin validation queue puts it in
  `<img src>` and `<a href>`; the resubmission form uses it as a preview.
- In local mode `main.ts` serves `/uploads` statically without authentication.
- The type of a photo is the participant's claim, not a property of the file: the resubmission
  flow can re-tag a capture stored as `ACTIVITY` into `HEART_RATE` (spec `activity-resubmission`),
  and a participant can put a heart-rate screenshot in the activity slot. A privacy rule keyed on
  the type would leave health data public by mistake.

`private-payment-proofs` (PR #127, open) made payment proofs private and listed activity photos as
its follow-up (its design, P1, recommends "heart-rate and metrics captures first, before opening the
platform to real participants"). Production has no real data yet, so this is the cheapest moment:
before the first real participant uploads a capture.

## What Changes

- **Every photo a participant uploads is stored with the `authenticated` delivery type**, whatever
  its `PhotoType` (recommendation of P1 in the design: it covers `HEART_RATE` and `METRICS` without
  depending on the participant's tagging). The `activity` signature also covers
  `type=authenticated` and an `eager` list with two derived images (a thumbnail and a view-size
  JPEG), and the web forwards both exactly as signed.
- **The ownership check for photos requires the authenticated delivery URL** of the participant's
  own `activity` folder, and the server stores it **without** its `s--…--` delivery signature, as
  #127 does for proofs. Nothing stored opens a photo.
- **Activity responses carry a short-lived `thumbUrl` per photo.** The `url` and `cloudinaryId`
  keys stay (the resubmission form sends them back to keep a photo), but for an authenticated
  photo `url` no longer opens anything.
- **A new API route serves photo files through short-lived signed links**
  (`GET /api/upload/photo?id&variant&exp&sig`): it checks an HMAC minted by the API for a caller
  that was allowed to see the activity, fetches the eager derivative from Cloudinary with a
  server-side signed delivery URL and streams it. Legacy public photos and imported external URLs
  are returned as stored.
- **New authorized endpoint to open a photo at view size**:
  `GET /api/activities/:id/photos/:photoId/link` (owner or admin) answers `{ url, expiresAt }`
  with `Cache-Control: no-store`; the admin queue opens it in a new tab without `window.opener`,
  reusing the helper of #127.
- **Deletion** targets `authenticated` first and falls back to `upload` for every managed file (not
  only proofs), so withdrawing or resubmitting keeps releasing files. The orphan report already
  lists both delivery types after #127.
- **Local mode becomes equivalent:** the static `/uploads` route is removed altogether (after #127
  it only served activity photos); the signed photo route serves the local file.
- **Web:** the validation queue and the resubmission previews use `thumbUrl`; "Ver foto" calls the
  link endpoint on click.
- **Docs:** runbook (checks V10 to V15 on the real account, pre-deploy count of public photos,
  rollback note, cost note), QA catalog, guide, `docs/security-owasp.md`, `docs/architecture.md`,
  CHANGELOG.

> **Flags for the owner:**
> - **Depends on PR #127 (`private-payment-proofs`)**: it reuses its delivery classifier, its
>   per-process HMAC key, its `openPaymentProof` helper and its deletion and orphan-report changes,
>   and the spec deltas below are written on top of #127's. #127 must be merged first; if #127 is
>   rejected or changed, this proposal is revised before implementation.
> - No schema change and **no migration**; `@@unique([month, year])` is untouched; **no new
>   dependency**; **no new environment variable** (lifetimes, eager transformations and the photo
>   route's rate limit are constants).
> - **API contract change:** every photo object gains `thumbUrl`, and `url` stops being a working
>   link for new photos. API and web ship together (automatic with the single service).
> - **Cloudinary usage changes:** two eager transformations per uploaded photo; queue thumbnails
>   become ~30 KB derived images instead of the multi-MB originals, so bandwidth drops (estimate in
>   the design).

## Non-goals

- Cloudinary token-based or cookie-based access (Advanced plan or higher).
- Handing out Cloudinary signed delivery URLs (`/s--…--/`) to browsers: they never expire.
- Access to the original file at full resolution from the web (the view derivative is up to
  2000 px; the admin can use the Media Library if ever needed).
- Admin-imported photos (`import/...` ids with external URLs given by the admin in the CSV): they
  stay as given.
- Re-typing existing files automatically. Production has none; the runbook covers the unlikely
  case by hand.
- Reducing the size of stored originals (incoming transformations) or the storage they use.
- Unifying #127's local proof route with the new photo route.
- An access log of who opened which photo.

## Capabilities

### New Capabilities
- `activity-photo-access`: photos are shown and opened only through short-lived links minted for
  the owner or an admin; thumbnails and view-size images come from derived files.

### Modified Capabilities
- `upload-guardrails`: the `activity` signature covers the delivery type and the eager list, and
  the web forwards them; photos must be authenticated uploads, stored without delivery signature;
  the local simulator serves no file statically; deletion tries `authenticated` first for every
  managed file.
- `challenge-lifecycle`: the activity detail keeps its access rule but its photo objects carry
  `thumbUrl` and an inert `url`.

## Impact

- Backend:
  - `upload/upload-policy.ts` (authenticated URL shape for `activity`, eager constants);
  - `upload/upload.service.ts` (`signUpload`, `deleteAsset`, photo link minting and proxy fetch);
  - `upload/upload.controller.ts` (`GET /upload/photo`, own rate limit);
  - `main.ts` (no static `/uploads`);
  - `activities/activities.service.ts` (canonical stored URL, `thumbUrl` projection on every
    response with photos, link endpoint), `activities/activities.controller.ts` (one GET route).
- Web: `lib/cloudinary.ts` (forward `eager`), `lib/types.ts`, `lib/resubmission.ts`,
  `app/dashboard/admin/validations/page.tsx`, `app/dashboard/upload/page.tsx`, the helper of #127
  generalized to any private link.
- Script: none beyond #127 (`scripts/cloudinary-orphans.mjs` already lists both types).
- Tests: unit (policy, service, projection), API e2e in local mode, one Playwright journey, the
  fixtures that read photo URLs, QA catalog.
- Docs: runbook §1.6, §4 and §5.3; `docs/security-owasp.md`; `docs/architecture.md`; guide;
  CHANGELOG `[Sin publicar]`.
