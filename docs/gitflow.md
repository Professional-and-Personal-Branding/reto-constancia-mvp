# Project Gitflow

Branching model to keep `main` always deployable.

## Main branches

| Branch | Purpose | Deploys to |
|---|---|---|
| `main` | Stable, releasable code. Only receives merges from `release/*` or `hotfix/*`. | Production |
| `develop` | Continuous integration of finished features. | Staging |

## Supporting branches

| Prefix | Branches from | Merges into | Use |
|---|---|---|---|
| `feature/*` | `develop` | `develop` | New features (e.g. `feature/bulk-import`) |
| `fix/*` | `develop` | `develop` | Non-urgent fixes |
| `release/*` | `develop` | `main` + `develop` | Prepare a release (bump, changelog, QA) |
| `hotfix/*` | `main` | `main` + `develop` | Urgent production fix |

## Typical feature flow

```bash
git checkout develop
git pull
git checkout -b feature/my-feature
# ...work + commits...
git push -u origin feature/my-feature
# Open a PR into develop. Requires: green CI (lint + build + test) and 1 review.
```

## Commit convention

We use Conventional Commits:

- `feat:` new feature
- `fix:` bug fix
- `chore:` maintenance (deps, config)
- `docs:` documentation
- `test:` tests
- `refactor:` refactor with no functional change
- `ci:` pipeline

Example: `feat(import): bulk import of participants from CSV/XLSX`

## Rules

- Never commit directly to `main`.
- `develop` and `main` are protected: merge only via PR with green CI.
- One feature = one branch = one small, reviewable PR.

## Releases

Order of steps (the detail is in `CLAUDE.md`):

1. Branch `release/X.Y.Z` from `develop`; archive the merged OpenSpec changes.
2. Bump the version (`backend/`, `frontend/`, `e2e/`, API docs, guide, runbook, `CHANGELOG.md`).
3. `npm audit --omit=dev` in the three packages, then run the verification and record it.
4. Merge `origin/main` into the release branch and open the PR into `main` (the owner merges it).
5. Create the annotated tag `vX.Y.Z` on the merge commit of `main` and push it.
6. Back-merge the same release branch into `develop` and republish the guide and the runbook.

Pushing `vX.Y.Z` publishes the container image to GHCR (workflow `publish-image.yml`). The run fails
if the tag does not match the `version` of `backend/package.json` or its commit is not reachable from
`main`. A broken release image is fixed with a new patch version, never by moving or deleting the tag.
See `docs/runbook-despliegue.md` §8.
