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
- The participant has no say: a capture they consider sensitive gets the same permanent link as a
  landscape photo.

`private-payment-proofs` (PR #127, open) made payment proofs private and listed activity photos as
its follow-up. Production has no real data yet, so this is the cheapest moment: before the first
real participant uploads a capture.

## What Changes

- **The participant chooses, for each photo, whether it is private when uploading it** (owner
  decision P1). The choice is **private by default** and applies to every `PhotoType`, captures
  included. The web shows a selector next to each photo with a clear Spanish warning for "No
  privada", stronger on the heart-rate capture.
  - **Private:** stored with the `authenticated` delivery type plus two eager derivatives (a
    thumbnail and a view-size JPEG). No stored or returned value opens it; it opens only through
    links minted by the API that expire (10 minutes for thumbnails, 5 for the view).
  - **Not private:** stored with public delivery, as today: its Cloudinary link is permanent and
    opens without login. Only the link changes: inside the app it is still shown only to its owner
    and the admins, never to another participant.
- **The delivery type is fixed at upload.** Changing it later means uploading the photo again; no
  asset is renamed. In a resubmission, kept photos keep their privacy.
- **Signature:** `POST /api/upload/sign` accepts an optional `visibility` (`private` by default;
  `public` only for `activity`). A private signature also covers `type=authenticated` and the
  `eager` list; the web forwards them exactly as signed.
- **Ownership check:** an `activity` photo is accepted in either delivery shape of the
  participant's own folder, nothing else. A private one is stored without its `s--…--` delivery
  signature. **No new column:** privacy is read from the stored URL.
- **Responses:** each photo gains `isPrivate` and `thumbUrl` (an expiring API link for private
  photos, the public thumbnail URL for the rest).
- **New API route** `GET /api/upload/photo?id&variant&exp&sig` streams private photos (eager
  derivative fetched by the server with a signed delivery URL that never leaves it), and **new
  endpoint** `GET /api/activities/:id/photos/:photoId/link` (owner or admin) returns the view-size
  link on click.
- **Deletion** tries `authenticated` and then `upload` for every managed file; the orphan report
  covers private local files too.
- **Local mode is equivalent:** private files are saved apart and never served statically; public
  activity photos keep the static route.
- **Docs:** runbook (checks V10 to V16, pre-deploy count, rollback, cost), QA catalog, guide,
  `docs/security-owasp.md`, `docs/architecture.md`, CHANGELOG.

> **Flags for the owner:**
> - **Depends on PR #127 (`private-payment-proofs`)**: it reuses its delivery classifier, its
>   per-process HMAC key, its `openPaymentProof` helper and its deletion and orphan-report changes,
>   and the spec deltas below are written on top of #127's. #127 must be merged first.
> - No schema change and **no migration**; `@@unique([month, year])` is untouched; **no new
>   dependency**; **no new environment variable**.
> - **API contract change:** `POST /upload/sign` accepts `visibility`; every photo object gains
>   `isPrivate` and `thumbUrl`. API and web ship together (single service).
> - **Accepted risk (owner):** a participant may mark a health capture as not private; it is then
>   reachable by anyone with its link, forever.

## Non-goals

- Changing the privacy of an already uploaded photo (renaming assets between delivery types).
- Cloudinary token-based or cookie-based access (Advanced plan or higher).
- Handing out Cloudinary signed delivery URLs (`/s--…--/`) to browsers: they never expire.
- Access to a private original at full resolution from the web (the view derivative is up to
  2000 px).
- Admin-imported photos (external URLs given by the admin in the CSV): unchanged (owner decision P4).
- Re-typing existing files automatically. Production has none.
- Reducing the size of stored originals.
- An access log of who opened which photo.

## Capabilities

### New Capabilities
- `activity-photo-access`: the participant chooses each photo's privacy at upload; private photos
  are shown and opened only through expiring links minted for the owner or an admin.

### Modified Capabilities
- `upload-guardrails`: the `activity` signature carries the chosen delivery type (and the eager
  list for private photos); the ownership check accepts both delivery shapes of the own folder;
  the local simulator never serves private files statically; deletion tries `authenticated` first
  for every managed file.
- `challenge-lifecycle`: the activity detail keeps its access rule; its photo objects carry
  `isPrivate` and `thumbUrl`.

## Impact

- Backend: `upload/upload-policy.ts`, `upload/upload.service.ts`, `upload/upload.controller.ts`,
  `upload/dto` (sign body), `main.ts` (static route and private-path middleware),
  `activities/activities.service.ts`, `activities/activities.controller.ts`.
- Web: `lib/cloudinary.ts`, `lib/types.ts`, `lib/resubmission.ts`, the helper of #127 generalized,
  `app/dashboard/upload/page.tsx` (selector), `app/dashboard/admin/validations/page.tsx`.
- Script: `scripts/cloudinary-orphans.mjs` (local private directory).
- Tests: unit, API e2e in local mode, one Playwright journey, fixtures, QA catalog.
- Docs: runbook §1.6, §4 and §5.3; `docs/security-owasp.md`; `docs/architecture.md`; guide;
  CHANGELOG `[Sin publicar]`.
