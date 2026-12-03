## Context

- `ci.yml` runs three required jobs (Backend, Frontend, E2E de UI) on `push` to `main`/`develop`
  and on `pull_request`, on `ubuntu-24.04`, with `concurrency` cancelling superseded PR runs. It
  publishes nothing.
- `Dockerfile.single-service` (from `single-service-deploy`, target 1.16.0) is one stage based on
  `node:20-bookworm-slim` (unpinned tag), runs `npm run build` as `USER node`, has a `HEALTHCHECK`
  on `/api/health` and starts `scripts/start-prod.mjs`. It needs no build arguments and contains no
  secrets (runtime variables come from the platform). About 540 MB uncompressed.
- Releases follow `docs/gitflow.md` and `CLAUDE.md`: `release/X.Y.Z` (changes archived there) → PR to
  `main` (3 green checks, the owner merges) → annotated tag `vX.Y.Z` on the merge commit of `main` →
  back-merge. There are 19 `v*` tags today.
- GitHub runs a tag-push workflow from the file **in the tagged commit**, but offers
  `workflow_dispatch` only for workflows present on the **default branch** (`main`). Until a release
  carries the new workflow to `main`, it cannot be dispatched, and before the first tag that contains
  it, it never runs.
- The repository is **public** (organization `Professional-and-Personal-Branding`), so standard
  GitHub-hosted runners do not consume Actions minutes [S: GitHub's current policy].
- Annex C.6 of `docs/despliegue/ESTRATEGIA-MULTI-APP-2026-11-26.md` sketched this change. The owner
  approved writing the spec first and accepted the recommended defaults of P1–P7 (see Open Questions).

## Goals / Non-Goals

**Goals:** every release has one immutable, scanned, private `linux/amd64` image in GHCR, addressable
by version, by commit and by digest, so a later deployment change can deploy and roll back by digest.

**Non-Goals:** see the proposal (deployment, Dockerfile changes, signing, multi-arch, cleanup).

## Decisions

### D1 — Triggers: release tag and manual dispatch; never PRs or branch pushes
`on: push: tags: ['v*.*.*']` and `on: workflow_dispatch`. No `pull_request`, no `push` to branches.
What reaches production is a release (runbook §2), the release PR already passed the 3 required jobs,
and building on every merge to `develop` would fill the registry with images nobody deploys.
`workflow_dispatch` (usable once the workflow is on `main`) covers verification images and
re-running after an infrastructure failure. No temporary trigger and no direct PR to `main` is used to
test the workflow before its first release (see "Verification and archive").

### D2 — Guards, tags and identity per event
The `prepare` job computes everything from `github.event_name` and `github.ref`:

| Event | Ref | Guards | Tags pushed |
|---|---|---|---|
| `push` (tag) | `refs/tags/vX.Y.Z` | in this order: tag matches `^v\d+\.\d+\.\d+$`; equals `v` + `version` of `backend/package.json`; commit is an ancestor of `origin/main` (checkout with full history) | `X.Y.Z`, `sha-<40-char commit>` |
| `workflow_dispatch` | `refs/heads/<branch>` | no version or ancestry guard (verification images may come from any branch, including throwaway ones; P9) | `sha-<40-char commit>` only |
| `workflow_dispatch` | `refs/tags/*` | **fails** before building: a tag is published only by its own push | none |

Any failed guard ends the run before building, with nothing pushed. `docker/metadata-action` runs with
`flavor: latest=false` and explicit tag rules per event, so `latest` is never produced.

### D3 — `linux/amd64` only, single manifest, no layer cache
`platforms: linux/amd64` on an `ubuntu-24.04` GitHub-hosted runner (native amd64, no QEMU).
`provenance: false` and `sbom: false`: by default buildx wraps the image in an index with an
attestation manifest (`unknown/unknown`), which makes "the digest" ambiguous. With both off, the
pushed digest is the image manifest digest that a platform pulls. No `type=gha` cache: the Actions
cache is shared with the npm caches of `ci.yml` (10 GB per repository) and builds are per release.

### D4 — Name and labels; no `latest`
Image: `ghcr.io/<lowercased repository owner>/reto-constancia`. OCI labels:
`org.opencontainers.image.source` (repository URL, which links the package to the repository),
`revision` (commit), `version` (`X.Y.Z`, or `sha-<commit>` on a dispatch), `created`, `title`.
**No `latest`** (Annex B.5 forbids deploying it; moving it after a health check belongs to the
deployment change).

### D5 — Published tags are never overwritten; the lookup fails closed
Before building, `prepare` looks up **every** tag the run would publish (`X.Y.Z` and `sha-<commit>`
on a tag push, `sha-<commit>` on a dispatch) with `docker buildx imagetools inspect`. Each tag is
classified:

- **Not found:** only `manifest unknown` or `name unknown`, or the exact line
  `ERROR: <ref>: not found`, with `<ref>` the exact reference being looked up: it is how
  `imagetools inspect` prints the registry's 404 `MANIFEST_UNKNOWN`. Any other error fails (below).
  A `denied`/`unauthorized` answer counts as
  not found **only** when the GitHub Packages REST listing of the organization's container packages
  (read with the same token) does not include `reto-constancia`, which is the expected answer before
  the first publication [S: GHCR's exact answer for a missing package is recorded as evidence by task
  4.1]. This cannot lead to an overwrite: a token that cannot read the package cannot push to it, so
  the push itself would be denied.
- **Found:** the job reads its digest and `revision` label.
- **Any other result** (network, rate limit, 5xx, unparsable output, `denied` while the package is
  listed) **fails** the run.

Then:

| Lookup result | Action |
|---|---|
| Every tag not found | build, scan and push (D6, D7) |
| Every tag found, same `revision` as the commit and the same digest | nothing built or pushed; summary "already published" (digest, tags, revision; no size or scan: no local image); success |
| Some tags found (same `revision`, one digest), the rest not found | **complete**: no rebuild; the missing tags are added to the existing digest `D` in `push` with `imagetools create --prefer-index=false` (the default wraps it in a new index with another digest), then the job checks that every new tag resolves to exactly `D` and fails otherwise. When `X.Y.Z` is among the missing tags, `build-scan` first pulls that digest (`packages: read`) and scans it with the same gate. Covers "`X.Y.Z` pushed but `sha-` failed" and "the commit was already dispatched" |
| Any tag found with another `revision`, or found tags with different digests | **fail**: the registry no longer matches Git |

So a dispatch never re-publishes an existing `sha-<commit>`, and a release version is never moved. A
promoted digest keeps the labels of its original build (`version` may read `sha-<commit>`);
`revision` is the identity. A broken release image is fixed with a new patch version.

**Race between runs of one commit:** the concurrency group is per commit (D11), so a dispatch and a
tag run on the same commit never overlap; in addition, `push` repeats the lookup right before writing
and fails if any tag changed state since `prepare` (a re-run then resolves it through the table).

### D6 — Scan before push, block CRITICAL with a fix; pinned scanner
The image is scanned before any push. Fail on `CRITICAL` with `ignore-unfixed: true`; list `HIGH` and
unfixed `CRITICAL` in the summary without failing. The Trivy **binary** version is pinned explicitly
(the action's `version` input), not only the action. A vulnerability database that cannot be
downloaded fails the job (no silent pass). Exceptions go in a versioned `.trivyignore` with the CVE,
the reason and a review date, reviewed in the release PR.

### D7 — Three jobs; the write credential never meets the scanner
Workflow-level `permissions: {}`. Jobs:

1. `prepare` (`contents: read`, `packages: read`): guards (D2) and registry lookup (D5); outputs
   whether to build, the tags and the labels.
2. `build-scan` (`contents: read`; `packages: read` only for the completion case of D5; runs only
   when `prepare` says so): builds with `load: true`, then **first** `docker save` to a tar and
   records its SHA-256 and the image ID, **then** scans that tar (`trivy image --input`), so the
   scanned bytes are the uploaded bytes; uploads the tar as a workflow artifact with 1-day retention
   and outputs the SHA-256 and image ID. No registry write permission in this job.
3. `push` (`contents: read`, `packages: write`): downloads the tar, **fails if its SHA-256 or the
   loaded image ID differ** from `build-scan`'s outputs, repeats the lookup (D5), logs in to GHCR
   with `GITHUB_TOKEN`, pushes or completes the tags, writes the summary and the `digest` output.
   Re-running `push` after the artifact expired (1 day) fails; the runbook says to re-run the whole
   workflow instead (new build, new scan, new digest, valid while no tag of the run was pushed).

No PAT and no new secret. First-party actions follow `ci.yml` (`actions/checkout@v7`,
`actions/upload-artifact@v7` and the matching `actions/download-artifact`). Third-party actions
(`docker/*`, `aquasecurity/trivy-action`) are pinned by full commit SHA with the version in a comment.
`persist-credentials: false` on checkout; tag and ref reach scripts through `env`, never interpolated.

### D8 — Digest record and rollback contract
The `push` summary lists `ghcr.io/…/reto-constancia@sha256:<digest>`, the tags, the commit, the
uncompressed size and the scan result; the digest is also a job output. At 700 MB or more
(uncompressed) the job emits a non-failing warning (Seenode Basic disk is 750 MB); the threshold is a
workflow-level `env` value so a throwaway branch can lower it to verify the warning. The runbook's
registry (§8) records the deployed digest per release, and §4 gains "image path: redeploy the previous
release's `@sha256:` digest" (data rule unchanged: migrations only move forward).

### D9 — Private package
The package is private (owner's decision). The first publication creates it; a post-release step sets
and verifies "Private" and the repository's `Write` access. Until then its visibility follows GHCR's
default for a package from a public repository [S]; the image holds only what the public source
already contains, so that window is accepted.

### D10 — Retention
Release versions are kept indefinitely (rollback targets). Dispatch-only versions (`sha-*` without a
version tag, including verification images from throwaway branches) are deleted by hand after 30
days; the runbook documents the steps. No automated pruning.

### D11 — Isolation from the required CI
Separate file and triggers, own `concurrency` group **per commit** `publish-image-${{ github.sha }}`
with `cancel-in-progress: false` (a tag run and a dispatch of the same commit queue instead of
racing; D5), `timeout-minutes` on every job, fixed `runs-on: ubuntu-24.04`, not a
required check, never on PRs. `ci.yml` is not modified.

### D12 — Failed scan on a release tag
If `build-scan` fails on `vX.Y.Z`, no image exists for that version. The Git tag is **not** moved or
deleted. The release stays valid for the Git-based deployment (which does not use the image). The fix
ships as `X.Y.(Z+1)`: a base or dependency bump, or a justified `.trivyignore` entry reviewed in that
release PR. If the failure was infrastructure (for example, the vulnerability database), the run is
re-run as is. To make a first failure unlikely, the separate Node 22 base change (P5) ships **in the
same release or before** the first tag that carries this workflow, and in any case before the first
deployment by image.

## Verification and archive

The workflow cannot run before a release brings it to `main`. Therefore:

- **Before the release (workflow PR to `develop`):** static review only — triggers, permissions per
  job, SHA pins, Trivy binary pin, job order (scan in a job without registry write), `flavor:
  latest=false`, guards and lookup logic. The 3 required jobs green; the publication workflow absent
  from the PR's checks.
- **At the release (`release/X.Y.Z`):** the change is archived with `openspec archive` as usual, with
  tasks 0–3 done and section 4 ("post-release verification") intentionally unchecked; archiving does
  not wait for the tag. The archived `tasks.md` keeps section 4 as the checklist of record.
- **After the tag:** the tag run is the first verification; dispatch runs (now possible from `main`)
  and throwaway branches cover the negative cases. Evidence goes into the QA catalog (`TC-HEALTH-09`,
  `TC-SEC-17`, created then with real run links) and the runbook registry through **one `docs:` PR to
  `develop`** ("post-release verification of ci-publish-ghcr-image"), opened **after the release's
  back-merge to `develop`** (so the archived change is already there), which also ticks section 4 in
  the archived `tasks.md`. A finding that needs a workflow fix becomes a `fix/*` PR and a patch
  release.

## Risks / Trade-offs

- **Guards protect against mistakes, not against a writer** (accepted): anyone with write access can
  push a `v*` tag on a commit in `main`, dispatch the workflow, or change the workflow in a branch and
  dispatch it there, and a tag pushed on a commit that carries a modified workflow runs that modified
  file, guards included, so the guards cannot vouch for it. Only the unmodified workflow limits
  release tags to commits in `main`. The owner can add a tag ruleset restricting `v*` tags to admins
  (P8).
- **Base image `node:20-bookworm-slim`** is out of support since April 2026 and not pinned by digest:
  two builds of one commit can differ and the scan may fail. Mitigation: the digest is the identity
  (D8), D12, and the Node 22 change in the same release or before (P5).
- **Rebuild instead of promote**: the release image is built at the tag. Accepted: the release PR
  passed the 3 jobs on the same tree, and the recorded digest is the one deployed.
- **Third-party actions**: pinned by SHA, scanner without write credential (D7), Trivy binary pinned.
- **Artifact hop** (`docker save` → upload → load): a few extra minutes and 1-day artifact storage in
  exchange for keeping `packages: write` out of the scanning job. In a **public** repository, workflow
  artifacts can be downloaded by any signed-in GitHub user, so the image tar is effectively public for
  up to one day even though the package is private (accepted: it holds only what the public source
  already contains, like the window of D9). Integrity between jobs is checked by SHA-256 and image ID
  (D7).
- **Size ~540 MB** vs. 750 MB of disk on Seenode Basic: warned at ≥ 700 MB (D8).

## Migration Plan

No schema change, no data migration, nothing deployed. Merge the workflow to `develop` (static review);
the next release archives the change and carries the workflow to `main`; its tag publishes the first
release image; the post-release `docs:` PR records the verification. Rollback of this change: delete or
disable the workflow; published versions stay in GHCR and can be deleted by hand.

## Open Questions

- **P1 — When to publish. RESOLVED:** release tag + manual dispatch (D1).
- **P2 — Package visibility. RESOLVED:** private (D9).
- **P3 — Scan threshold. RESOLVED:** block CRITICAL with a fix; HIGH listed (D6).
- **P4 — Retention. RESOLVED:** releases forever; dispatch images deleted by hand after 30 days (D10).
- **P5 — Base image. RESOLVED:** Node 22 (and digest pin) in a separate change, in the same release
  or before the first tag that carries this workflow, and before the first deployment by image (D12).
- **P6 — Strategy document. RESOLVED:** versioned in its own `docs:` PR.
- **P7 — Runner. RESOLVED:** fixed `ubuntu-24.04` (D11).
- **P8 [NO BLOQUEANTE] — Tag ruleset.** A repository ruleset restricting creation, update and deletion
  of `v*` tags to admins. **Recommendation: yes**, as an owner action in the repository settings,
  outside this change; without it the risk "guards protect against mistakes" stays accepted.
- **P9 [NO BLOQUEANTE] — Dispatch on any branch.** Dispatch accepts any branch (D2) so throwaway
  branches can verify the negative cases; its images carry only `sha-*` and are deleted by hand.
  **Recommendation: keep.** An allow-list (`develop`, `main`, `release/*`) would make the
  negative-case verification impossible without changing the workflow on `main`.
