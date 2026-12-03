## 0. Preconditions and approval

- [x] 0.1 Owner answers P1 to P4 (2026-12-03: per-photo choice, private by default; option D; 10/5 minutes; imports unchanged)
- [ ] 0.2 PR #127 (`private-payment-proofs`) merged into `develop`; merge `develop` into this branch and re-check that the deltas still match #127's final text
- [ ] 0.3 Owner approves this revised proposal (accepts or changes the defaults of P5 and P6). No code before this

## 1. Upload policy and storage

- [ ] 1.1 `upload-policy.ts`: both delivery shapes for `activity` in Cloudinary and local mode, proofs authenticated only (D4); classifier `private | public | external` including `/uploads/_private/` (D5); `PHOTO_EAGER`, lifetime and rate-limit constants; reject a base folder starting with `_private`; unit tests (both shapes accepted, other folder or delivery type rejected, private stored canonical)
- [ ] 1.2 Sign body accepts `visibility` (D3): private signs `type` and `eager`, public signs as today, public proof 400 "Los comprobantes siempre son privados"; unit tests of the three signatures
- [ ] 1.3 Local simulator saves `type=authenticated` files under `uploads/_private/` and returns the private path (D9); `main.ts` 404 middleware for `/uploads/_private/**` next to #127's; static route kept for public photos
- [ ] 1.4 `deleteAsset`: `authenticated` then `upload` for every managed id; local looks in `_private` then the public path (D12); unit tests
- [ ] 1.5 Photo links (D7): mint `thumb`/`view` links with the per-process key and the `photo` prefix, rounded expiry; unit tests
- [ ] 1.6 `GET /upload/photo` (D7): signature and expiry, managed and private id only, Cloudinary fetch of the signed derivative (never returned), local private file with path containment, headers, own `@Throttle`; unit tests with a mocked fetch

## 2. Activities API

- [ ] 2.1 Create and resubmit store private URLs canonical; resubmit compares canonical forms and never changes a kept photo's URL (D2, D4); unit tests
- [ ] 2.2 `withPhotoLinks` projection with `isPrivate` and `thumbUrl` on every response with photos (D6); unit tests per classification
- [ ] 2.3 `GET /activities/:id/photos/:photoId/link` (D10) with the access rule and messages of the spec; unit tests
- [ ] 2.4 API e2e `backend/test/activity-photo-access.e2e-spec.ts` in local mode (D15), one login per role in `beforeAll`
- [ ] 2.5 Adapt the e2e, fixtures and scripts that build or read photo URLs (`platform-rules`, `asset-cleanup`, `activity-heart-rate`, `activity-calendar`, `e2e/fixtures/api.ts`, `scripts/parallel-session-test.mjs`); seed unchanged

## 3. Web

- [ ] 3.1 `lib/cloudinary.ts` sends `visibility` and forwards `type` and `eager` when signed; `lib/types.ts` (`isPrivate`, `thumbUrl`, signature fields)
- [ ] 3.2 Upload form: privacy radio group per photo with the texts of D11, private by default, value read at submit; resubmission shows stored privacy read-only (`lib/resubmission.ts` keeps the body unchanged); web unit tests
- [ ] 3.3 Generalize #127's helper to `openPrivateLink(path, errorMessage)`; web unit test
- [ ] 3.4 Validation queue: `thumbUrl`, "Ver foto" button, "No privada" badge, Spanish error
- [ ] 3.5 Playwright journey (D15) reusing stored sessions; key lists of `e2e/tests/11-privacy.spec.ts`

## 4. Script

- [ ] 4.1 `scripts/cloudinary-orphans.mjs` also walks `uploads/_private/<base>` in local mode and prints the delivery type; local smoke test with a private orphan

## 5. Docs and verification

- [ ] 5.1 Runbook: V10 to V16 in §1.6, the D14 count before the first deployment, rollback note in §4, cost note in §5.3
- [ ] 5.2 `docs/security-owasp.md` (photo access and the accepted risk), `docs/architecture.md` (endpoint table), guide (privacy selector with its warning, validation queue, resubmission, import note), CHANGELOG `[Sin publicar]` (contract change, no migration, no variables)
- [ ] 5.3 QA catalog: TC-UP-12 to TC-UP-14, TC-ACT-32 to TC-ACT-35 and TC-SEC-18 as designed
- [ ] 5.4 Reset the DB; `node scripts/run-tests.mjs` (13/13); reset the DB; `node scripts/validate-test-cases.mjs` ("Pruebas sin caso: 0"); `openspec validate --all --strict`; record in `docs/testing.md`
- [ ] 5.5 PR to `develop` with the 3 CI jobs green; the owner merges; archive after #127 in the next release
- [ ] 5.6 On the real account, before the first real photo: V10 to V16 and the D14 count (owner, with the runbook)
