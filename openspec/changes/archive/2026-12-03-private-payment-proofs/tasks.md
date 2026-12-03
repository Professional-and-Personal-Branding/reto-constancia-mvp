## 0. Approval

- [x] 0.1 Owner approves the proposal (answers or accepts the defaults of P1 and P2 in the design). No code before this.

## 1. Upload policy and storage

- [x] 1.1 `upload-policy.ts`: authenticated proof URL shape for `payment-proof` in Cloudinary mode (D2), canonical stored URL without `s--…--` (D3), pure classifier `authenticated | public-legacy | local | external` with the format (D5); unit tests (own authenticated URL accepted, `/image/upload/` proof rejected, activity rule unchanged, signature stripped, seed URL classified as external)
- [x] 1.2 `UploadService.signUpload`: `type: 'authenticated'` signed and returned for `payment-proof` only (D1); unit tests with the signature of the four parameters and none for `activity`
- [x] 1.3 `UploadService.deleteAsset`: `authenticated` first and `upload` on `not found` for `payment-proof` ids, `upload` for the rest, same outcome contract (D7); unit tests for both types, legacy fallback and missing file
- [x] 1.4 `UploadService.proofAccess(storedUrl, publicId)`: `private_download_url` with `type: 'authenticated'`, `resource_type: 'image'`, `expires_at` now + 300 s; stored URL with `expiresAt: null` for legacy and external; local signed link (D5, D6); unit tests (type and expiry passed, never the stored URL for authenticated)
- [x] 1.5 Local mode (D6): middleware in `main.ts` that answers 404 for `/uploads/**/payment-proof/**`; `GET /upload/local/file` with per-boot HMAC key, constant-time compare, expiry, path containment and the response headers; 404 outside local mode; unit tests

## 2. Challenges API

- [x] 2.1 `uploadPaymentProof` stores the canonical URL (D3); unit test
- [x] 2.2 Projections (D4): `OWN_FIELDS` with `hasPaymentProof` instead of `paymentProofUrl`; one admin row projection for `GET /challenges/:id` and `GET /challenges/:id/participants` without URL or storage id; `privacy.spec.ts` and `enrollment.spec.ts` key lists updated
- [x] 2.3 Access routes (D5) in `ChallengesController` (`me` before `:userId`, admin route with `@Roles(ADMIN)`), messages and status codes of the spec, `Cache-Control: no-store`, Swagger annotations; unit tests
- [x] 2.4 API e2e `backend/test/payment-proof-access.e2e-spec.ts` in local mode (D10): one login per role in `beforeAll`; static 404 for a proof and 200 for an activity photo; owner and admin get the bytes; other participant 403 on both routes; no proof 404; expired and tampered link 403; `me` and admin rows without URL or id; closed challenge still opens
- [x] 2.5 Review the existing e2e and fixtures that read `paymentProofUrl` from responses (`challenge-finance`, `asset-cleanup`, `e2e/fixtures/api.ts`, `e2e/guide/capture.spec.ts`) and adapt them; seed unchanged

## 3. Web

- [x] 3.1 `lib/cloudinary.ts` forwards `type` only when signed; `lib/types.ts` with `hasPaymentProof` and the signature `type`
- [x] 3.2 `openPaymentProof` helper (D8): synchronous blank tab with `opener = null`, `location.replace` on success, close and Spanish error on failure, fallback "Abrir comprobante" link when blocked; web unit test
- [x] 3.3 Dashboard and admin participants page use the helper and `hasPaymentProof` (labels unchanged, "Reemplazar comprobante" from `hasPaymentProof`)
- [x] 3.4 Playwright journey (D10) reusing the stored sessions: participant uploads and opens the proof; admin opens it from "Por revisar"; popup URL, 200 and `window.opener === null`; update the key lists of `e2e/tests/11-privacy.spec.ts`

## 4. Script

- [x] 4.1 `scripts/cloudinary-orphans.mjs` lists `upload` and `authenticated` resources and prints the delivery type (D7); the local smoke test keeps passing

## 5. Docs and verification

- [x] 5.1 Runbook: V6 to V9 in §1.6; the D9 count (and the by-hand rename only if it is not 0) before the first deployment of this version; rollback note in §4 (D3 trade-off); §5.3 mentions both delivery types
- [x] 5.2 `docs/security-owasp.md` (proof access), `docs/architecture.md` (endpoint table), guide steps 3.3 and 4.3 (the link opens a temporary copy), CHANGELOG `[Sin publicar]` (contract change, no migration, no variables)
- [x] 5.3 QA catalog: TC-UP-10, TC-UP-11, TC-FIN-10, TC-FIN-11 and TC-SEC-17 as designed, with the test names of 1.x to 4.x
- [x] 5.4 Reset the DB; `node scripts/run-tests.mjs` (13/13); reset the DB; `node scripts/validate-test-cases.mjs` ("Pruebas sin caso: 0"); `openspec validate --all --strict`; record in `docs/testing.md`
- [x] 5.5 PR to `develop` with the 3 CI jobs green; the owner merges; archive the change in the next release
- [ ] 5.6 On the real account, before the first real proof: V6 to V9 and the D9 count (owner, with the runbook)
