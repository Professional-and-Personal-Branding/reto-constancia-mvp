## ADDED Requirements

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
