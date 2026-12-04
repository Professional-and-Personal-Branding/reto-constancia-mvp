## Context

- `Dockerfile.single-service` (from `single-service-deploy`) reproduces the production single service
  locally and is the file `ci-publish-ghcr-image` will build and publish. It starts
  `FROM node:20-bookworm-slim`: unsupported since April 2026 and unpinned.
- `backend/Dockerfile` (API alone; kept for the alternative layout and plan B) uses the same tag in its
  two stages.
- CI (`.github/workflows/ci.yml`) runs Node 22 in its three jobs; Seenode runs the service on Node 22;
  the local environment is Node 22 (`docs/testing.md`).
- `engines.node` is `">=20 <23"` in the root, `backend/`, `frontend/` and `e2e/` `package.json`. The
  root one exists so the platform detects a Node project and picks a version in that range.
- `ci-publish-ghcr-image` lists this change as its prerequisite (P5, D12): same release or before, and
  before the first deployment by image.

## Goals / Non-Goals

**Goals:** every Dockerfile in the repository builds on a supported Node LTS, pinned so that two
builds of one commit start from the same base; the declared Node range matches what CI and production
run.

**Non-Goals:** multi-stage single-service image, smaller base, Node 24, Debian trixie, automated
digest updates, any change to CI, the publication workflow or the application.

## Decisions

### D1 — `node:22-bookworm-slim`, same Debian release

Node 22 is the LTS that CI and Seenode already run, so the container stops being the odd one out.
Bookworm is kept: the `apt-get` lines, OpenSSL 3 and Prisma 5's `debian-openssl-3.0.x` engine stay as
they are, so the only variable in this change is the Node major. Trixie or Node 24 would each be a
separate decision with its own verification.

### D2 — Tag plus digest of the multi-platform index

`FROM node:22-bookworm-slim@sha256:<digest>`. The tag stays for readability; Docker resolves by the
digest, so builds are reproducible. The digest is the one of the **multi-platform index** (what
`docker buildx imagetools inspect node:22-bookworm-slim` prints as `Digest:`), not of one platform's
manifest, so local builds on arm64 machines and the amd64 CI build resolve to the same reference. The
implementer resolves it at implementation time from Docker Hub's official `node` image and records
the date in the commit message. A comment above `FROM` says how to refresh it (same command, then
rebuild and re-run the smoke script).

### D3 — `backend/Dockerfile` moves too

Plan B and the runbook's exit path name `backend/Dockerfile`. Leaving it on Node 20 would keep an
unsupported runtime in the one file meant for an emergency. Both stages take the same pinned
reference as D2 (one digest for the whole repository). It is not rebuilt in CI, so it is verified by
a local build and `node -v` in the container.

### D4 — `engines.node` becomes `">=22 <23"`

The range now advertises a runtime nobody runs and that is out of support. Narrowing it:
- keeps the platform from ever choosing Node 20 for the root project;
- makes `npm install` warn (`EBADENGINE`) on a Node 20 machine. There is no `engine-strict` in the
  repository, so installs still work; the warning is the intended signal.

The upper bound `<23` is unchanged (moving to Node 24 is a separate decision). The `backend/`,
`frontend/` and `e2e/` lockfiles record the root package's `engines`; they are updated by `npm install
--package-lock-only` in each package so no dependency changes. The root `package.json` has no
lockfile.

### D5 — Docs

The places that present Node 20 as supported switch to Node 22: `README.md` (Docker section),
`docs/runbook-despliegue.md` (two "Node" table rows), `docs/e2e-playwright.md`, `docs/test-cases.md`,
`docs/despliegue/perfil-despliegue.json`, `docs/despliegue/DECISION-DESPLIEGUE.md`,
`docs/despliegue/RUNBOOK-DESPLIEGUE.md` and the precondition of `TC-HEALTH-07` in
`docs/qa/catalog.mjs` (`node >= 20` → `node >= 22`, regenerating `docs/qa/test-cases.md`). Archived
changes, the CHANGELOG and recorded test runs in `docs/testing.md` §6 are history and stay as they
are.

### D6 — Verification without new QA cases

The behavior of the service does not change, so the existing checks are the acceptance criteria:
1. `docker build -f Dockerfile.single-service -t reto-single .` succeeds;
   `docker run --rm reto-single node -v` prints `v22.*`.
2. The container under `--memory=512m --cpus=0.2` against the local database passes
   `node scripts/single-service-smoke.mjs http://localhost:3000` (`OK`, exit 0), with the
   `TRUST_PROXY` variants of `TC-SEC-16`, and the manual steps of `TC-HEALTH-07` and `TC-HEALTH-08`.
   Their manual evidence in the catalog is re-recorded with the Node 22 image.
3. `docker build -f backend/Dockerfile backend` succeeds and its container prints `v22.*`.
4. The test battery stays 13/13 (it does not build images, but `engines` and lockfiles changed).

## Risks / Trade-offs

- **Pinned digest ages**: the pin stops silent drift but also stops security fixes in the base until
  someone refreshes it. Mitigation: the refresh command lives next to `FROM` (D2) and the scan of
  `ci-publish-ghcr-image` fails on fixable HIGH/CRITICAL findings, which is the trigger to refresh.
  A scheduled refresh is P1.
- **Node 22 behavior differences** (for example, a newer bundled npm, deprecation warnings): CI and
  Seenode already run Node 22 with the same code, so the risk is limited to the container itself and
  is covered by D6.
- **Node 22 end of life (April 2027)**: this change buys months, not years; the move to the next LTS is
  a future change.
- **Node 20 developers** see an `EBADENGINE` warning (D4); accepted.

## Migration Plan

1. Owner approves; branch `chore/node22-base-image` from `develop`.
2. One PR: both Dockerfiles, `engines` and lockfiles, docs and catalog precondition; D6 verification
   recorded in `docs/testing.md` §6 and in the catalog's manual evidence.
3. Released in the same release as `ci-publish-ghcr-image` or an earlier one, and before the first
   deployment by image. No database migration. The CHANGELOG entry states the rollback.

**Rollback:** revert the commit (Dockerfiles back to the previous base, `engines` back to
`">=20 <23"`). No data, schema or configuration is involved; Seenode's Git deployment does not use the
Dockerfiles.

## Open Questions

- **P1 [NO BLOQUEANTE] — Automated digest refresh.** Options: (a) manual refresh when the image scan
  flags a fixable finding or at a release; (b) a `.github/dependabot.yml` with the `docker` ecosystem
  (weekly PRs for both Dockerfiles). **Recommendation: (a) in this change**, and (b) as its own small
  change after `ci-publish-ghcr-image` ships, since it adds a new repository configuration and a
  recurring PR source that the owner should accept explicitly.
- **P2 [NO BLOQUEANTE] — Release timing.** Default: the next release, ahead of
  `ci-publish-ghcr-image`, so the first published image already starts from Node 22. Shipping both in
  the same release also satisfies the owner's decision.
