---
name: ship-this
description: "Take one feature, stated in plain words, all the way to a reviewed pull request: one short interview with the owner (edge cases, what must never happen, what done means, what may be added), then hands-off: the intent file, the stories (/agentic-discover), spec and build per slice (/agentic-run), the intent's acceptance tests, a /thermos review of the whole branch with its blocking findings fixed, and one pull request into develop. Asks the owner only in the interview; every stop or blocker goes back to the orchestrator, which decides it and carries on (docs/factory/stop-routing.md). Never merges. Use when the owner says ship this, build this feature end to end, or gives a feature and wants a pull request back. Resumes from disk when run again."
---

# /ship-this

The owner's one way in: a feature in, a reviewed pull request out. It is a launcher over the autonomous chain,
which it runs unchanged, with a short interview in front and the thermos stage of `/agentic-run` at the end.

```
/ship-this "<feature in plain words>"   # interview, then run hands-off to a pull request
/ship-this <slug>                       # resume: <slug> is a slug only when docs/requirements/<slug>-intent.md exists
/ship-this ... local                    # either form, but never push and never open a pull request
```

## Procedure

1. **Slug.** For a new feature, derive a kebab-case slug that names the goal, and say it in one line. For a slug
   given, read what is on disk.
2. **Branch.** On a protected branch (`.claude/repo-profile.md` § Branches), create `feat/<slug>` from the current
   `develop` before anything is written. Otherwise stay on the current feature branch.
3. **Pick the stage from the disk**, so that running it again resumes:

   | On disk | Do |
   | --- | --- |
   | no `docs/requirements/<slug>-intent.md`, or one not `Status: ready` | Follow [`/agentic-intent`](../agentic-intent/SKILL.md) in **short** mode for `<slug>`, with the owner's feature text as the opening statement. |
   | intent ready, no `docs/requirements/<slug>.md` | Follow [`/agentic-discover`](../agentic-discover/SKILL.md) for `<slug>`. |
   | decomposition present | Follow [`/agentic-run`](../agentic-run/SKILL.md) for `<slug>` (with `local` if given). It runs the design stage first (one design for the whole goal, `npm run factory -- design <slug>`); its build stage then hands each slice to the `factory-orchestrator` agent (the conveyor); a stop (a failed `step`, or `npm run factory -- stop <slice> <reason> --pr`) is decided by the orchestrator, which resumes the run ([docs/factory/stop-routing.md](../../../docs/factory/stop-routing.md)); a draft pull request the conveyor opened is updated by `/agentic-run`, never duplicated or waited on. It runs to the pull request, the thermos stage included, then the after-action review (`npm run factory -- review-run <slug> --pr`). |

   Read each skill when you reach it, not before. Go straight from one stage to the next.
4. **Commit the intent.** `/agentic-intent` never commits: once the owner confirms the read-back, commit the
   intent file alone, by path (`docs(<slug>): intent`), so the later stages start from a clean tree.
5. **Report** as `/agentic-run` § Report says, with the thermos verdict and the after-action review: what went wrong, what went right, what could be done better, and the suggested factory improvements, for the owner to choose from.

## Rules

- **The interview is the only time the owner is asked.** After the owner confirms the read-back, never ask again:
  every later question, stop or blocker is decided by the orchestrator (`[auto]`, or a ruling as [docs/factory/stop-routing.md](../../../docs/factory/stop-routing.md) says) and the run carries on. It never ends for the owner.
- Every rule of the skills it runs, and of `CLAUDE.md` § Never violate, still holds: in particular only what intent
  §4 approves may be added, and a pull request is never merged.

## Red flags — stop

- Asking the owner anything after the read-back is confirmed
- Starting discovery before the owner's explicit yes on the read-back
- Approving anything intent §4 does not list
- A pull request marked ready while acceptance or the thermos stage is red or unrun
