## 0. Approval

- [x] 0.1 The owner approves these artifacts (proposal, design D1–D6; P1–P2 defaults); no change to Dockerfiles or `package.json` before that
- [x] 0.2 Branch `chore/node22-base-image` from `develop`

## 1. Base image

- [x] 1.1 Resolve the multi-platform index digest of `node:22-bookworm-slim` from Docker Hub's official `node` image (`docker buildx imagetools inspect node:22-bookworm-slim`) (D2)
- [x] 1.2 `Dockerfile.single-service`: `FROM node:22-bookworm-slim@sha256:<digest>` plus a one-line comment with the refresh command; nothing else changes (D1, D2)
- [x] 1.3 `backend/Dockerfile`: both stages use the same pinned reference (D3)

## 2. Declared runtime

- [x] 2.1 `engines.node` → `">=22 <23"` in the root, `backend/`, `frontend/` and `e2e/` `package.json` (D4)
- [x] 2.2 `npm install --package-lock-only` in `backend/`, `frontend/` and `e2e/`; the lockfile diff touches only the root package's `engines` (D4)

## 3. Docs

- [x] 3.1 Node 20 → Node 22 in `README.md`, `docs/runbook-despliegue.md` (both "Node" rows), `docs/e2e-playwright.md`, `docs/test-cases.md`, `docs/despliegue/perfil-despliegue.json`, `docs/despliegue/DECISION-DESPLIEGUE.md`, `docs/despliegue/RUNBOOK-DESPLIEGUE.md` (D5)
- [x] 3.2 `docs/qa/catalog.mjs`: `TC-HEALTH-07` precondition `node >= 20` → `node >= 22`; regenerate `docs/qa/test-cases.md` (D5)

## 4. Verification

- [x] 4.1 Single-service image builds and `node -v` in the container prints `v22.*` (D6.1)
- [x] 4.2 Container with `--memory=512m --cpus=0.2` against the local database: smoke script `OK` exit 0; `TRUST_PROXY` variants of `TC-SEC-16`; manual steps of `TC-HEALTH-07` and `TC-HEALTH-08`; manual evidence re-recorded in the catalog (D6.2)
- [x] 4.3 `backend/Dockerfile` builds and its container prints `v22.*` (D6.3)
- [x] 4.4 `node scripts/run-tests.mjs` 13/13, `node scripts/validate-test-cases.mjs` ("Pruebas sin caso: 0") and `openspec validate --all --strict`; run recorded in `docs/testing.md` §6 (D6.4)

## 5. Release

- [x] 5.1 Shipped in the same release as `ci-publish-ghcr-image` or an earlier one, before the first deployment by image; CHANGELOG entry with the rollback (revert; no migration)
- [x] 5.2 Archived with `openspec archive node22-base-image -y` in the release branch
