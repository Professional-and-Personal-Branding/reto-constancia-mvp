## ADDED Requirements

### Requirement: Container images build on a supported, pinned Node runtime
Every Dockerfile in the repository (`Dockerfile.single-service` and `backend/Dockerfile`, in every
stage) SHALL start from the official `node:22-bookworm-slim` image referenced by tag and by the digest
of its multi-platform index, so that two builds of the same commit start from the same base. The
Node range declared in `engines.node` of the root, `backend/`, `frontend/` and `e2e/` `package.json`
MUST be `">=22 <23"`, matching the Node major used by CI and production.

#### Scenario: Single-service image runs Node 22
- **GIVEN** the image built from `Dockerfile.single-service`
- **WHEN** `node -v` runs inside the container
- **THEN** it prints a `v22.` version

#### Scenario: Base image pinned by digest
- **WHEN** the `FROM` lines of `Dockerfile.single-service` and `backend/Dockerfile` are read
- **THEN** each one has the form `node:22-bookworm-slim@sha256:<64 hex characters>` and all of them use the same digest

#### Scenario: Behavior unchanged under the plan's limits
- **GIVEN** the Node 22 image and the local database
- **WHEN** it runs with `--memory=512m --cpus=0.2` and `scripts/single-service-smoke.mjs` targets it
- **THEN** the smoke script prints `OK`, exits with code 0 and the container did not restart

#### Scenario: Declared range excludes unsupported Node
- **WHEN** the `engines.node` field of the root, `backend/`, `frontend/` and `e2e/` `package.json` is read
- **THEN** it is `">=22 <23"` in all four
