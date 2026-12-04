## Why

`Dockerfile.single-service` builds on `node:20-bookworm-slim`. Node 20 reached end of life in April
2026, so the image no longer receives runtime security fixes, and the tag is not pinned: two builds
of the same commit can pull different base layers. CI already runs Node 22 and Seenode runs the
single service on Node 22, so the container used to reproduce production locally (and the image that
`ci-publish-ghcr-image` will publish) is the only place still on Node 20.

The owner decided (`ci-publish-ghcr-image`, P5) that the move to Node 22 with a digest pin is a
separate change, shipped in the same release as the image publication workflow or before, and in any
case before the first deployment by image.

## What Changes

- `Dockerfile.single-service`: base image `node:22-bookworm-slim`, pinned by the digest of its
  multi-platform index (`FROM node:22-bookworm-slim@sha256:<digest>`). Nothing else in the file
  changes (same packages, user, build, healthcheck and command).
- `backend/Dockerfile` (kept for the alternative layout and plan B): both stages move to the same
  pinned base, so no Dockerfile in the repository is left on an unsupported runtime.
- `engines.node` in the root, `backend/`, `frontend/` and `e2e/` `package.json` (and the matching
  entry of each lockfile): `">=20 <23"` → `">=22 <23"`.
- Docs that still name Node 20 as a supported runtime are updated to Node 22.
- Verification: the image builds, reports Node 22, and passes the existing single-service checks
  (smoke script under `--memory=512m --cpus=0.2`, `TC-SEC-16`, `TC-HEALTH-07`/`08`).

## Non-goals

- Multi-stage `Dockerfile.single-service`, image size reduction or a distroless/alpine base.
- Moving to Node 24 or to Debian trixie.
- Automated digest updates (Dependabot or similar); see design P1.
- Changes to CI (`ci.yml` already uses Node 22), the image publication workflow or Seenode settings.
- Application code, API contract, UI, Prisma schema or migrations.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `platform-operations`: adds a requirement that container images build on a supported Node LTS
  pinned by digest, and that the declared Node range matches the runtime used by CI and production.

## Impact

- **Files:** `Dockerfile.single-service`, `backend/Dockerfile`, four `package.json` and their
  lockfiles (`engines` only; the root has no lockfile), `README.md`, `docs/runbook-despliegue.md`,
  `docs/e2e-playwright.md`, `docs/test-cases.md`, `docs/despliegue/` (three files) and the
  `TC-HEALTH-07` precondition in `docs/qa/catalog.mjs`.
- **No schema change, no migration, no new dependency, no new environment variable.**
- **Developers on Node 20** get an `EBADENGINE` warning from npm (no `engine-strict` in the repo, so
  installs do not fail).
- **QA:** no new case; the manual evidence of `TC-SEC-16` and of the single-service health cases is
  re-recorded against the Node 22 image.
- **Release:** same release as `ci-publish-ghcr-image` or an earlier one; CHANGELOG entry with the
  rollback (revert the commit; no data involved).
- **Test battery:** unchanged (13/13); it does not build images.
