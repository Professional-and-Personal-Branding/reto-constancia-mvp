## 0. Approval and prerequisites

- [x] 0.1 The owner approves these artifacts (proposal, design D1–D12; P1–P7 resolved, P8–P9 defaults); no workflow before that
- [x] 0.2 Branch `chore/ci-publish-ghcr-image` from `develop` (done as `feature/publish-ghcr-image`)
- [ ] 0.3 The separate Node 22 base-image change (P5) ships in the same release as this workflow or before, and before the first deployment by image (D12)

## 1. Workflow

- [x] 1.1 Resolve the full commit SHAs of the pinned versions of `docker/setup-buildx-action`, `docker/login-action`, `docker/metadata-action`, `docker/build-push-action` and `aquasecurity/trivy-action`, and a Trivy binary version, from each project's official repository (D6, D7)
- [x] 1.2 `.github/workflows/publish-image.yml`: triggers `push.tags: ['v*.*.*']` and `workflow_dispatch`; `permissions: {}`; `runs-on: ubuntu-24.04` and `timeout-minutes` on every job; concurrency per commit `publish-image-${{ github.sha }}` without cancel (D1, D5, D11)
- [x] 1.3 Job `prepare` (`contents: read`, `packages: read`): guards and tags per event (tag: format, version, ancestor of `origin/main`; dispatch on a branch: `sha-*` only; dispatch on a tag: fail); `metadata-action` with `flavor: latest=false`; checkout `fetch-depth: 0`, `persist-credentials: false`; tag and ref through `env` (D2, D4, D7)
- [x] 1.4 Registry lookup in `prepare` for **every** tag to publish, per the D5 table: not found = `manifest unknown` or `name unknown`, or `denied`/`unauthorized` only while the organization's container package listing does not include `reto-constancia`; `denied` with the package listed, and any other error → fail; all found (same revision, one digest) → "already published"; partly found → completion; other revision or different digests → fail. (verified by static review, and the real answer for a missing package by 4.1) — note: `buildx imagetools inspect` prints the registry's 404 (`MANIFEST_UNKNOWN`) as `ERROR: <ref>: not found`; that exact line also counts as not found (D5 wording to be confirmed by the owner)
- [x] 1.5 Job `build-scan` (`contents: read`, plus `packages: read` only for completion; no write): build `Dockerfile.single-service` for `linux/amd64`, `load: true`, `provenance: false`, `sbom: false`, no GHA cache; `docker save` first, record tar SHA-256 and image ID; then Trivy on the tar with pinned binary, fail on fixable CRITICAL, HIGH and unfixed CRITICAL to the summary, database failure fails; upload the tar as a 1-day artifact; on completion, pull the existing digest and scan it instead (D3, D5, D6, D7)
- [x] 1.6 Job `push` (`contents: read`, `packages: write`): download, verify SHA-256 and image ID (fail on mismatch), load, repeat the lookup (fail if any tag changed state), login with `GITHUB_TOKEN`, push or complete tags (`imagetools create --prefer-index=false` on the existing digest `D`, then fail unless every new tag resolves to `D`), summary (reference by digest, tags, commit, uncompressed size, scan result, warning at ≥ the `env` threshold of 700 MB) and `digest` output (D7, D8)
- [x] 1.6b Implementation notes: (a) the REST package listing (`package_type=container`, all pages) must answer 200 or the run fails; a non-200 never counts as "package absent"; (b) `push` needs an `if:` that runs it when `build-scan` was skipped (completion of a `sha-` tag only), and in that case requires no tar or checksums; (c) the per-commit concurrency keeps one pending run, so a third run of the same commit cancels the pending one (harmless: the lookup is repeated)
- [x] 1.7 `.trivyignore` only if a justified exception is needed (CVE, reason, review date) — no exception needed so far; the file was not created

## 2. Pre-release review (in the workflow PR)

- [ ] 2.1 The PR shows only the 3 required jobs; the publication workflow does not run on it
- [x] 2.2 Static review against D1–D12: triggers, per-job permissions, no write permission in `build-scan`, save-before-scan and checksum check, SHA pins, Trivy binary pin, `latest=false`, per-commit concurrency, guard per event
- [x] 2.3 Static review (declared as the only evidence, not reproduced at runtime) of the scenarios "Existing tag from another commit" and found tags with different digests: provoking them needs a write credential outside the workflow, which this change does not create

## 3. Docs

- [x] 3.1 `docs/runbook-despliegue.md`: §8 records the image digest per release; §4 adds "image path: redeploy the previous release's digest" (migrations rule unchanged); procedure for a failed scan on a tag (D12); re-running after the 1-day artifact expired means re-running the whole workflow (D7); after a half-done publication, re-run the tag run first, before any dispatch of that commit (D5); manual deletion of dispatch images after 30 days (D10)
- [x] 3.2 `docs/gitflow.md`: **create** a "Releases" section (it does not exist): order of steps per `CLAUDE.md`, pushing `vX.Y.Z` publishes the image, a broken image is fixed with a new patch version, never by moving the tag
- [x] 3.3 `CHANGELOG.md` entry in the next release section (new workflow, no migration, no application variable)
- [ ] 3.4 `npx --yes @fission-ai/openspec@1.14.0 validate --all --strict`; PR to `develop` with the 3 required jobs green; the owner merges
- [ ] 3.5 At the release: archive with `openspec archive ci-publish-ghcr-image -y` in `release/X.Y.Z`, leaving section 4 unchecked (see design "Verification and archive")

## 4. Post-release verification (after the tag; tracked here in the archived change, closed by one `docs:` PR to `develop` opened after the release's back-merge)

- [ ] 4.1 Tag run: record from its log GHCR's exact lookup answer for the not-yet-existing package (evidence for the D5 "not found" rule); tags `X.Y.Z` and `sha-<commit>` only (no `latest`); `docker buildx imagetools inspect` shows one `linux/amd64` manifest and the labels; `revision` equals the tag commit; `version` is `X.Y.Z` when the tag run built it, or `sha-<commit>` when the digest was promoted from a dispatch (identity is `revision`); record the digest in runbook §8
- [ ] 4.2 Package set to Private with repository `Write` access; an anonymous `docker pull` is denied (D9)
- [ ] 4.3 Re-run the tag run: nothing pushed, summary "already published" with the same digest; pulling `@sha256:<digest>` works
- [ ] 4.4 Dispatch from `main`: publishes only `sha-<commit>`, or reports it as already published when the tag run already pushed that commit; a second dispatch on the same commit pushes nothing
- [ ] 4.5 Dispatch on a tag ref fails before building
- [ ] 4.6 Tag outside `main`: on a throwaway branch from `develop` (which contains the workflow), a commit setting `backend/package.json` to `0.0.1` and the tag `v0.0.1` on it; the run fails on the ancestor guard before building
- [ ] 4.7 Tag different from the version: on the same throwaway branch, the tag `v0.0.2`; the run fails on the version guard before building; delete both tags and the branch afterwards (an admin does it if the P8 ruleset exists)
- [ ] 4.8 Size warning: dispatch on a throwaway branch with the size threshold `env` lowered to 100 MB; the summary shows the warning and the run succeeds; delete the resulting `sha-*` version
- [ ] 4.9 Database failure: dispatch on a throwaway branch with an invalid Trivy database repository; `build-scan` fails and nothing is pushed
- [ ] 4.9b Lookup error: dispatch on a throwaway branch whose registry host `env` points to an unresolvable host; `prepare` fails and nothing is pushed
- [ ] 4.9c Completion: at the next release, dispatch from `main` on the merge commit before pushing its tag; the tag run re-scans that digest and adds `X.Y.Z` to it without rebuilding (same digest in both summaries). May close in a later `docs:` PR
- [ ] 4.10 Scan gate: on the first run that trips it, or a dispatch on a throwaway branch whose Dockerfile uses an old vulnerable base, `build-scan` fails and nothing is pushed
- [ ] 4.11 `docs/qa/catalog.mjs`: `TC-HEALTH-09` "La release publica una imagen amd64 privada e inmutable en GHCR" (4.1–4.4; expected `revision` = tag commit and `version` = `X.Y.Z`, or `sha-<commit>` if promoted) and `TC-SEC-17` "Ningún PR publica imágenes y la publicación falla cerrada" (2.1, 4.5–4.10), both `manual` with run links as evidence; `node scripts/validate-test-cases.mjs` ("Pruebas sin caso: 0")
- [ ] 4.12 The `docs:` PR ticks this section in the archived `tasks.md` and deletes the throwaway `sha-*` versions
