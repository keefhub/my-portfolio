---
name: ship-this
description: "Take one feature, stated in plain words, all the way to a reviewed pull request: one short interview with the owner (edge cases, what must never happen, what done means, what may be added), then hands-off: the intent file, the stories (/agentic-discover), spec and build per slice (/agentic-run), the intent's acceptance tests, a /thermos review of the whole branch with its blocking findings fixed, and one pull request into develop. Asks the owner only in the interview; a stop nothing settles ends in a draft pull request. Never merges. Use when the owner says ship this, build this feature end to end, or gives a feature and wants a pull request back. Resumes from disk when run again."
---

# /ship-this

The owner's one way in: a feature in, a reviewed pull request out. It is a launcher over the autonomous chain,
which it runs unchanged, with a short interview in front and the thermos stage of `/agentic-run` at the end.

```
/ship-this "<feature in plain words>"   # interview, then run hands-off to a pull request
/ship-this <slug>                       # resume a run whose intent is already ready
/ship-this <slug> local                 # the same, but never push and never open a pull request
```

```
interview (asks the owner)   /agentic-intent <slug> short                 docs/requirements/<slug>-intent.md, ready
── hands-off from here ──
stories                      /agentic-discover <slug>                     docs/features/<slice>/story.md
spec, build, acceptance,     /agentic-run <slug>                          one branch, commits by slice
thermos, pull request                                                     one pull request into develop
```

## Procedure

1. **Slug.** For a new feature, derive a kebab-case slug that names the goal, and say it in one line. For a slug
   given, read what is on disk.
2. **Branch.** On `develop`, `main` or `master`, create `feat/<slug>` from the current `develop` before anything
   is written. Otherwise stay on the current feature branch.
3. **Pick the stage from the disk**, so that running it again resumes:

   | On disk | Do |
   | --- | --- |
   | no `docs/requirements/<slug>-intent.md`, or one not `Status: ready` | Follow [`/agentic-intent`](../agentic-intent/SKILL.md) in **short** mode for `<slug>`, with the owner's feature text as the opening statement. |
   | intent ready, no `docs/requirements/<slug>.md` | Follow [`/agentic-discover`](../agentic-discover/SKILL.md) for `<slug>`. |
   | decomposition present | Follow [`/agentic-run`](../agentic-run/SKILL.md) for `<slug>` (with `local` if given). It runs to the pull request, the thermos stage included. |

   Read each skill when you reach it, not before. Go straight from one stage to the next.
4. **Commits between stages.** `/agentic-intent` and `/agentic-discover` do not commit. After the owner confirms
   the intent, commit it alone (`docs(<slug>): intent`); after discovery, commit what it wrote, by explicit path,
   as that skill says. Never `git add -A` or `.`.
5. **Report** at the end: the pull request URL and whether it is a draft, the thermos verdict, the `[auto]`
   decisions by slice, any stop and what it needs, the human-only items, and the manual checks still pending.

## Rules

- **The interview is the only time the owner is asked.** After the owner confirms the read-back, never ask again:
  every later question is decided by the agent as `[auto]` or ends the run in a draft pull request.
- **Only what the interview approved may be added.** A new dependency, outside service, setting name or table
  not in intent §4 stops the run; it is never approved on the owner's behalf.
- **Never merge, approve or close a pull request.** The base is always `develop`.
- Every rule of the skills it runs, and of `CLAUDE.md` § Never violate, still holds.

## Red flags — stop

- Asking the owner anything after the read-back is confirmed
- Starting discovery before the owner's explicit yes on the read-back
- Approving anything intent §4 does not list
- A pull request marked ready while acceptance or the thermos stage is red or unrun
