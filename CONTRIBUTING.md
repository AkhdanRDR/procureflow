# Contributing: how four people share one repo without conflicts

## Ownership (enforced by `.github/CODEOWNERS`)
| Folder | Owner | Reviewer (cross-review) |
|---|---|---|
| `frontend/` | M1 | M2 |
| `core-api/`, `supplier-sim/`, `schema.sql`, `docker-compose*.yml` | M2 | M1 (schema.sql: M3) |
| `agent-service/` | M3 (+ M4) | M1 |
| `tests/`, `seed/` | M4 | M3 |
| `contracts/`, `DESIGN.md` | shared; **all consumers must approve** | – |

## Rules
1. **`main` is protected and always deployable.** No direct pushes; squash-merge PRs only; CI must be green.
2. **Branch per task, per folder**: `m1/approval-card`, `m2/optimizer`, `m3/replan-node`, `m4/seed-data`. Keep PRs small (< 400 lines) and merge daily.
3. **Stay inside your folder.** Need a change elsewhere? Open an issue or a PR to the owner. Shared files (`contracts/`, `schema.sql`, `DESIGN.md`) change **only** by PR reviewed by every consumer.
4. **Contract first.** To change an API or event: edit `contracts/*`, run `python scripts/validate_contracts.py`, get approvals, merge, *then* implement on both sides.
5. **Path-filtered CI** (`.github/workflows/ci.yml`) builds only what changed, so unrelated breakage never blocks you.
6. Commit messages: `feat(core): ...`, `fix(agent): ...`, `docs: ...`, `test(e2e): ...`, `chore(ci): ...`.
7. `git pull --rebase origin main` before pushing. Lock files (`package-lock.json`, `*.csproj`, `requirements.txt`) are conflict magnets: change them in small dedicated commits.
8. **Feature freeze: Dec 31.** After that only bug-fix PRs labelled `fix`. **Code lock: Jan 6, 12:00**; tag `v1.0-submission`.

## Branch protection (GitHub -> Settings -> Branches -> `main`)
Require PR, 1 approval, code-owner review, status checks (`contracts`, `frontend`, `core`, `sim`, `agent`), linear history, no force-push.
