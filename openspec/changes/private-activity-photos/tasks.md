## 0. Preconditions and approval

- [ ] 0.1 PR #127 (`private-payment-proofs`) merged into `develop`; rebase-free: merge `develop` into this branch and re-check that the deltas still match #127's final text
- [ ] 0.2 Owner approves the proposal (answers P1, accepts or changes the defaults of P2 to P4). No code before this

## 1. Upload policy and storage

- [ ] 1.1 `upload-policy.ts`: authenticated URL shape for `activity` in Cloudinary mode (D3), `PHOTO_EAGER` constants (D2), lifetime and rate-limit constants (D5, D6); unit tests (own authenticated photo accepted, `/image/upload/` photo rejected, local shape unchanged)
- [ ] 1.2 `UploadService.signUpload('activity')` signs and returns `type` and `eager` (D1); unit test with the signature of the five parameters; `payment-proof` unchanged
- [ ] 1.3 `deleteAsset`: `authenticated` then `upload` for every managed id (D9); unit tests
- [ ] 1.4 Photo links (D5): mint `thumb`/`view` links with the per-process key and the `photo` prefix, rounded expiry; unit tests (deterministic within a bucket, tampering detected)
- [ ] 1.5 `GET /upload/photo` (D5): signature and expiry check, managed id, Cloudinary fetch of the signed derivative (never returned), local file lookup with path containment, headers, own `@Throttle`; unit tests with a mocked fetch
- [ ] 1.6 `main.ts`: remove the static `/uploads` route and #127's proof middleware (D8)

## 2. Activities API

- [ ] 2.1 Create and resubmit store the canonical URL; resubmit compares canonical forms (D3); unit tests
- [ ] 2.2 `withPhotoLinks` projection on every response with photos (D4); unit tests per classification
- [ ] 2.3 `GET /activities/:id/photos/:photoId/link` (D6) with the access rule and messages of the spec, `Cache-Control: no-store`, Swagger; unit tests
- [ ] 2.4 API e2e `backend/test/activity-photo-access.e2e-spec.ts` in local mode (D12), one login per role in `beforeAll`
- [ ] 2.5 Adapt the e2e and fixtures that read photo URLs (`platform-rules`, `asset-cleanup`, `activity-heart-rate`, `activity-calendar`, `e2e/fixtures/api.ts`, `scripts/parallel-session-test.mjs`); seed unchanged

## 3. Web

- [ ] 3.1 `lib/cloudinary.ts` forwards `eager` when signed; `lib/types.ts` (`thumbUrl`, signature `eager`)
- [ ] 3.2 Generalize #127's helper to `openPrivateLink(path, errorMessage)`; web unit test
- [ ] 3.3 Validation queue: thumbnails from `thumbUrl`, "Ver foto" button with the helper and the Spanish error
- [ ] 3.4 Resubmission form: previews from `thumbUrl`, body unchanged (`lib/resubmission.ts` tests)
- [ ] 3.5 Playwright journey (D12) reusing stored sessions; key lists of `e2e/tests/11-privacy.spec.ts`

## 4. Docs and verification

- [ ] 4.1 Runbook: V10 to V15 in §1.6, the D10 count before the first deployment, rollback note in §4, cost note in §5.3
- [ ] 4.2 `docs/security-owasp.md`, `docs/architecture.md` (endpoint table), guide (validation queue, resubmission, import note of P4), CHANGELOG `[Sin publicar]` (contract change, no migration, no variables)
- [ ] 4.3 QA catalog: TC-UP-12, TC-UP-13, TC-ACT-32, TC-ACT-33, TC-ACT-34 and TC-SEC-18 as designed
- [ ] 4.4 Reset the DB; `node scripts/run-tests.mjs` (13/13); reset the DB; `node scripts/validate-test-cases.mjs` ("Pruebas sin caso: 0"); `openspec validate --all --strict`; record in `docs/testing.md`
- [ ] 4.5 PR to `develop` with the 3 CI jobs green; the owner merges; archive after #127 in the next release
- [ ] 4.6 On the real account, before the first real photo: V10 to V15 and the D10 count (owner, with the runbook)
