# platform-operations Specification

## Purpose
Operational behaviour of the API that the people running it rely on: health probes a monitor can
trust, a traceable id and one safe access-log line per request, error responses that never leak
internal details, graceful shutdown, and API docs controlled by environment.

## Requirements

### Requirement: Readiness reflects the real database state
`GET /api/health/db` SHALL answer 200 with `{ status: 'ok', db: 'up', timestamp }` when the
database answers, and 503 with `{ status: 'error', db: 'down', timestamp }` when it does not.
`GET /api/health` SHALL NOT depend on the database.

#### Scenario: Database reachable
- **WHEN** `GET /api/health/db` is requested and the database answers
- **THEN** the response is 200 with `db: 'up'`

#### Scenario: Database down
- **WHEN** the database does not answer
- **THEN** `GET /api/health/db` responds 503 with `db: 'down'`
- **AND** one ERROR line `[HTTP]` with the route and status 503 is written, carrying the same request id as the response header

#### Scenario: Liveness without the database
- **WHEN** the database is down
- **THEN** `GET /api/health` still responds 200

### Requirement: Every response carries a traceable request id
Every response the API process sends (including `/api/*`, unknown routes inside and outside the
prefix, `/uploads/*` and body-parser errors) SHALL carry `X-Request-Id`. An incoming header
matching `^[A-Za-z0-9._-]{1,64}$` SHALL be reused; otherwise a UUID v4 SHALL be generated. CORS
SHALL expose the header to the web.

#### Scenario: No incoming header
- **WHEN** a request arrives without `X-Request-Id`
- **THEN** the response carries a UUID v4 in `X-Request-Id`

#### Scenario: Valid incoming header
- **WHEN** a request arrives with `X-Request-Id: abc-123`
- **THEN** the response header and the access-log line use `abc-123`

#### Scenario: Invalid incoming header
- **WHEN** the header is longer than 64 characters or contains spaces or line breaks
- **THEN** it is ignored and a UUID v4 is generated

#### Scenario: Unknown routes and parser errors
- **WHEN** `GET /api/no-existe`, `GET /fuera-del-prefijo` or a malformed JSON `POST /api/auth/login` is requested
- **THEN** each response carries `X-Request-Id`, and the malformed JSON answers 400

### Requirement: Each request writes exactly one safe access-log line
Each request SHALL write exactly one JSON line tagged `[HTTP]` with `requestId`, `method`,
`route`, `status`, `ms` and `userId` (the JWT subject, or `null`), plus `aborted: true` with
status 499 when the client closes the connection first. `route` SHALL be the route template for
matched routes and the path without query for unmatched ones. The line SHALL NOT contain the
request body, the query string or any header other than the request id. The level SHALL be
`log` below 400 and for 401 and 404, and `warn` for the other 4xx, 499 and 5xx.

#### Scenario: Completed request
- **WHEN** an authenticated `GET /api/challenges/<id>?x=1` completes
- **THEN** there is exactly one `[HTTP]` line, with `route` equal to `/api/challenges/:id` and the caller's id in `userId`

#### Scenario: Aborted request
- **WHEN** the client closes the connection before the response ends
- **THEN** there is exactly one `[HTTP]` line for that request id, with status 499 and `aborted: true`

#### Scenario: No secrets in the log
- **WHEN** `POST /api/auth/login?token=secreto` is sent with a password in the body and `Authorization: Bearer abc.def.ghi`
- **THEN** no `[HTTP]` line contains the password, `secreto`, `Bearer` or the token

### Requirement: Unexpected errors do not leak internal details
Any error that is not a deliberate 4xx SHALL answer 500 with `{ statusCode: 500, message,
requestId }`, where `message` is in Spanish and includes the request id, and SHALL NOT include the
internal error message. Every 5xx SHALL write exactly one ERROR line with the request id (with the
stack for unexpected errors). Deliberate 4xx responses SHALL keep today's status and body and
SHALL NOT write ERROR lines.

#### Scenario: Unhandled error
- **WHEN** a service throws `Error('detalle interno')` while handling `GET /api/challenges`
- **THEN** the response is 500, `requestId` in the body equals the response header, `message` contains that id
- **AND** the body does not contain "detalle interno"
- **AND** exactly one ERROR line with the stack and that id is written, and no other component logs the error

#### Scenario: Business errors unchanged
- **WHEN** a payment is recorded on a `COMPLETED` challenge
- **THEN** the response is still 400 "No se puede modificar un reto cerrado"

#### Scenario: Parser and payload errors
- **WHEN** malformed JSON or an oversized body is sent
- **THEN** the response is 400 or 413, not 500, and no ERROR line is written

#### Scenario: Rate limit unchanged
- **WHEN** the login rate limit is exceeded
- **THEN** the response is 429 with `{ statusCode: 429, message: 'ThrottlerException: Too Many Requests' }` and an `X-Request-Id`

### Requirement: Graceful shutdown
On SIGTERM or SIGINT the API SHALL run its shutdown hooks, close the database connection and log
"Conexión a la base cerrada" before the process ends.

#### Scenario: Termination signal
- **WHEN** the running API receives SIGTERM
- **THEN** "Conexión a la base cerrada" is logged and the process ends by the signal

#### Scenario: Application closed
- **WHEN** the application is closed programmatically
- **THEN** the database connection is closed and the same line is logged

### Requirement: API docs are controlled by environment
`/api/docs` SHALL be served when `SWAGGER_ENABLED=true`, SHALL NOT be served when
`SWAGGER_ENABLED=false`, and when the variable is unset SHALL be off with `NODE_ENV=production`
and on otherwise.

#### Scenario: Production default
- **WHEN** `NODE_ENV=production` and `SWAGGER_ENABLED` is unset
- **THEN** `GET /api/docs` responds 404 with an `X-Request-Id`

#### Scenario: Explicitly enabled
- **WHEN** `SWAGGER_ENABLED=true`
- **THEN** `/api/docs` is served in any environment

#### Scenario: Development and test
- **WHEN** `NODE_ENV` is not `production` and the variable is unset
- **THEN** `/api/docs` is served

### Requirement: Database backups are verified by restoring them
The repository SHALL provide `scripts/db-backup.mjs`, which dumps the database named by
`DATABASE_URL` (or `backend/.env`) in PostgreSQL custom format to a dated file, restores it into a
newly created temporary database on a local server, compares the row count of every table of the
`public` schema (including `_prisma_migrations`) between the source and the restored copy, drops
the temporary database and ends with `OK` and exit code 0 only when every count matches. It SHALL
use the PostgreSQL client tools of the PATH when available and otherwise the ones of the
`reto-constancia-db` container. It MUST refuse to run (exit code 2, no database created) when the
restore target is not local, and it MUST NOT write to the source database. It SHALL require no new
dependency and no new environment variable.

#### Scenario: Backup restores with the same counts
- **GIVEN** the local development database with the seed loaded
- **WHEN** the owner runs `node scripts/db-backup.mjs`
- **THEN** a file `backups/reto-YYYYMMDD-HHMM.dump` is written
- **AND** the report lists every table with equal source and restored counts
- **AND** the script prints `OK` and exits with code 0
- **AND** no `reto_restore_check_*` database remains on the local server

#### Scenario: A count differs
- **WHEN** the restored copy of any table has a different row count than the source, or a table is missing
- **THEN** the script prints `FALLO` naming the tables, exits with code 1, renames the dump to `*.unverified.dump` and drops the temporary database

#### Scenario: The database changes during the dump
- **WHEN** the source counts taken before and after the dump differ
- **THEN** the script prints `FALLO` "la base cambió durante el respaldo; repítelo en un momento sin actividad" and exits with code 1

#### Scenario: Non-local restore target
- **WHEN** the owner runs the script with `--target` pointing to a host that is not `localhost`, `127.0.0.1` or `::1`
- **THEN** the script exits with code 2 with the guard's message before creating any database or dump

#### Scenario: Restore target equals the source
- **WHEN** the source and the restore target are the same host, port and database
- **THEN** the script exits with code 2 without dumping or restoring

#### Scenario: No client tools, Docker available
- **GIVEN** a Windows machine without `pg_dump` on the PATH and the `reto-constancia-db` container running
- **WHEN** the owner runs the script
- **THEN** it dumps and restores through `docker exec` and reaches the same `OK`, without the database URL appearing on any command line

#### Scenario: Incompatible client version
- **WHEN** the source server's major version is newer than the client's
- **THEN** the script exits with code 2 explaining which client version is needed, before dumping

#### Scenario: Verifying a dump made elsewhere
- **GIVEN** a dump made with the runbook command in the service shell
- **WHEN** the owner runs `node scripts/db-backup.mjs --file <dump>`
- **THEN** the script restores it into a temporary local database, requires a non-empty `_prisma_migrations`, prints the counts and `OK (sin comparación con el origen)`, and drops the temporary database

#### Scenario: Truncated dump
- **WHEN** the owner verifies a truncated dump file with `--file`
- **THEN** the restore fails, the script prints `FALLO`, exits with code 1 and leaves no temporary database

### Requirement: The runbook makes the verified backup a deploy gate
`docs/runbook-despliegue.md` §5.1 SHALL instruct running `scripts/db-backup.mjs` before deploying
any release with a migration and SHALL forbid deploying such a release without an `OK` from it. It
SHALL document how to run the script on Windows with Docker, where to keep the dump files (outside
the repository and the hosting, as they contain personal data), how long to keep them and how to
restore one. `backups/` SHALL be ignored by git.

#### Scenario: Release with a migration
- **GIVEN** a release whose notes list a migration
- **WHEN** the owner follows the deploy checklist
- **THEN** the checklist points to §5.1 and requires the `OK` of the script before the deploy step

#### Scenario: Dumps are never committed
- **WHEN** the owner runs `git status` after a backup
- **THEN** the files under `backups/` are not listed

### Requirement: Release images are published only from release tags or a manual dispatch
The repository SHALL provide a workflow, separate from the required CI workflow, that builds
`Dockerfile.single-service` and publishes it to GHCR as `ghcr.io/<owner>/reto-constancia`. It SHALL
run only on the push of a tag matching `vX.Y.Z` and on a manual dispatch, and SHALL NOT run on pull
requests nor on branch pushes. On a tag push, before building, it MUST fail without publishing when,
in this order, the tag is not `vX.Y.Z`, differs from `v` plus the `version` of
`backend/package.json`, or points to a commit that is not reachable from `main`.

#### Scenario: Release tag
- **GIVEN** the release `X.Y.Z` merged to `main` and the tag `vX.Y.Z` on its merge commit
- **WHEN** the tag is pushed
- **THEN** the image is built, scanned and published with exactly the tags `X.Y.Z` and `sha-<commit>`

#### Scenario: Pull request
- **WHEN** a pull request is opened or updated against `develop` or `main`
- **THEN** the publication workflow does not run and nothing is pushed to the registry

#### Scenario: Tag that does not match the version
- **GIVEN** `backend/package.json` declares `1.16.0`
- **WHEN** the tag `v1.16.1` is pushed
- **THEN** the run fails before building and nothing is pushed

#### Scenario: Tag outside main
- **WHEN** a tag `vX.Y.Z` matching the version is pushed on a commit that is not reachable from `main`
- **THEN** the run fails before building and nothing is pushed

### Requirement: Manual dispatch publishes only commit images
A manual dispatch on a branch SHALL publish only the tag `sha-<commit>` and SHALL NOT apply the
version or ancestry guards. A manual dispatch on a tag ref MUST fail before building.

#### Scenario: Dispatch on a branch
- **WHEN** the workflow is dispatched on a branch whose commit has no image yet
- **THEN** the image is published only with the tag `sha-<commit>`

#### Scenario: Dispatch on a tag
- **WHEN** the workflow is dispatched on a tag ref
- **THEN** the run fails before building and nothing is pushed

### Requirement: The published image is a single linux/amd64 manifest with traceable labels
The image SHALL be built for `linux/amd64` only, without provenance or SBOM attestations, so that its
digest identifies one image manifest. It SHALL carry the OCI labels `source` (repository URL),
`revision` (commit), `version` and `created`. The workflow SHALL NOT publish the `latest` tag.

#### Scenario: Inspecting a release image
- **WHEN** the image `X.Y.Z` is inspected in the registry
- **THEN** it has one manifest, for `linux/amd64`
- **AND** its `revision` label equals the commit of the tag `vX.Y.Z`, which is the image's identity
- **AND** its `version` label is `X.Y.Z`, except when the digest was promoted from a dispatch of the
  same commit, where it keeps `sha-<commit>`
- **AND** the package has no `latest` tag

### Requirement: Published tags are never overwritten and the lookup fails closed
Before building, the workflow SHALL look up every tag it would publish, and SHALL repeat the lookup
right before pushing. Only a "not found" answer, as defined in the design, SHALL count as absent. When
every tag exists with the commit's `revision` and one digest, the run SHALL push nothing, report
"already published" with the existing digest, tags and revision, and end successfully. When some tags
exist with the commit's `revision` and one digest and the others are absent, the run SHALL add the
missing tags to that digest without rebuilding, scanning it first when a version tag is missing. When
any tag exists with another `revision`, found tags have different digests, a tag changed state
between the two lookups, or the lookup fails for any other reason, the run MUST fail without pushing.
Runs of the same commit MUST NOT execute concurrently.

#### Scenario: Re-running a published release
- **GIVEN** `X.Y.Z` already published from the tag commit with digest `D`
- **WHEN** the workflow runs again for the tag `vX.Y.Z`
- **THEN** nothing is built or pushed, `X.Y.Z` still resolves to `D` and the summary reports `D`

#### Scenario: Dispatch on an already published commit
- **GIVEN** `sha-<commit>` already published from that commit
- **WHEN** the workflow is dispatched again on the same commit
- **THEN** nothing is pushed and the summary reports the existing digest

#### Scenario: Version tag pushed, commit tag missing
- **GIVEN** `X.Y.Z` published with digest `D` and `revision` equal to the tag commit, and no `sha-<commit>`
- **WHEN** the workflow runs again for the tag `vX.Y.Z`
- **THEN** nothing is rebuilt, `sha-<commit>` is added pointing to `D` and `X.Y.Z` still resolves to `D`

#### Scenario: Existing tag from another commit
- **WHEN** the tag to publish exists with a `revision` different from the commit being published
- **THEN** the run fails and nothing is pushed

#### Scenario: Registry lookup error
- **WHEN** the lookup fails with an error other than "not found" (authentication, network, server)
- **THEN** the run fails and nothing is pushed

### Requirement: Images are scanned before they are published, without the write credential
The workflow SHALL scan the image with a pinned scanner version before pushing it, in a job that has
no registry write permission, and SHALL push only bytes whose checksum and image ID match the scanned
ones. It MUST NOT push when the scan finds a
CRITICAL vulnerability with a fix available, unless the vulnerability is listed with a reason in the
versioned ignore file. HIGH findings and unfixed CRITICAL findings SHALL be listed in the job summary
without failing. A scan that cannot run (for example, the vulnerability database is unavailable) MUST
fail the run.

#### Scenario: Fixable critical vulnerability
- **WHEN** the scan reports a CRITICAL vulnerability with a fixed version available
- **THEN** the run fails and the registry receives no new version

#### Scenario: Only high findings
- **WHEN** the scan reports HIGH vulnerabilities and no fixable CRITICAL one
- **THEN** the image is published and the HIGH findings appear in the job summary

#### Scenario: Vulnerability database unavailable
- **WHEN** the scanner cannot download its vulnerability database
- **THEN** the run fails and nothing is pushed

### Requirement: The publication uses minimal permissions and a private package
The workflow SHALL declare no default permissions; only the job that pushes SHALL hold
`packages: write`, and every job SHALL hold at most `contents: read` and the package permission it
needs. It SHALL authenticate to the registry with the workflow's `GITHUB_TOKEN` and use no other
secret. Third-party actions SHALL be pinned by full commit SHA. The GHCR package SHALL be private.

#### Scenario: Permissions of the workflow
- **WHEN** the workflow file is reviewed
- **THEN** the top-level permissions are empty and `packages: write` appears only in the push job
- **AND** every third-party action reference is a 40-character commit SHA

#### Scenario: Anonymous pull
- **WHEN** someone without credentials pulls `ghcr.io/<owner>/reto-constancia:X.Y.Z`
- **THEN** the registry denies it

### Requirement: The digest of each publication is recorded for rollback
Each run that publishes SHALL write to its job summary the image reference by digest
(`ghcr.io/<owner>/reto-constancia@sha256:…`), its tags, the commit, the uncompressed size and the
scan result, and expose the digest as a job output. It SHALL emit a non-failing warning when the
uncompressed size reaches the configured threshold (700 MB by default). Release versions SHALL NOT be
deleted automatically, so the digest of every previous release stays pullable for rollback.

#### Scenario: Rollback target
- **GIVEN** releases `X.Y.Z` and a later `X.Y.(Z+1)` published
- **WHEN** an operator pulls the digest recorded for `X.Y.Z`
- **THEN** the pull succeeds and the image's `revision` label is the commit of `vX.Y.Z`

#### Scenario: Large image
- **WHEN** the uncompressed image reaches the size threshold
- **THEN** the summary shows a warning and the run does not fail for that reason

### Requirement: The publication does not interfere with the required CI
The publication workflow SHALL NOT be a required check, SHALL use its own concurrency group without
cancelling a run in progress, and SHALL NOT modify the required CI workflow nor share its triggers.

#### Scenario: Release merge
- **WHEN** the release PR is merged to `main` and the tag is pushed
- **THEN** the required jobs (Backend, Frontend, E2E de UI) run as before on the push to `main`
- **AND** the publication runs as a separate workflow whose result does not gate any pull request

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
