---
name: agentic-intent
description: "Interview the owner and write the intent file that starts an autonomous run: docs/requirements/<slug>-intent.md, created from the reference template. It captures the goal thoroughly from the business point of view (the problem and its cost, why now and what success looks like, the users, the business rules, what must never go wrong), the non-goals, the hard constraints and an observable definition of done, and records technical decisions only when the goal needs a significant dependency or infrastructure change (those become the pre-approved decisions that let the later run proceed without asking). Ends with a read-back the owner must confirm before the file is marked ready. Use when asked to start an autonomous or hands-off feature, define goals and a definition of done, or write or refine an intent file. Does not decompose the goal into features (agentic-discover), does not write code, and never commits."
---

# /agentic-intent

The one conversation in an autonomous run. The owner is asked here so that nobody is asked later: everything the pipeline would otherwise stop and ask about is either settled in the intent file or becomes a draft pull request. The file is feature-agnostic; the interview is an interview, not a form.

```
/agentic-intent <slug>      # interview the owner and write docs/requirements/<slug>-intent.md
/agentic-intent <slug> edit # refine an existing intent file, and read it back again
/agentic-intent <slug> short # one round of questions, for /ship-this (see Short mode)
```

## Procedure

1. **Slug.** Kebab-case, names the goal, never changes. If `docs/requirements/<slug>-intent.md` exists and the user did not say `edit`, stop and offer `edit`.
2. **Create the file** by copying [references/INTENT-TEMPLATE.md](references/INTENT-TEMPLATE.md) verbatim to `docs/requirements/<slug>-intent.md`, every section present. Never write an intent file free-hand.
3. **Prepare.** Follow [references/INTERVIEW-GUIDE.md](references/INTERVIEW-GUIDE.md) § Before the first question: read the standing docs and the repo briefly, and draft the stop predictions. Do not read `.env`.
4. **Interview** the owner theme by theme, in the guide's order, in business words. Use `AskUserQuestion` for choices (recommended option first); ask open questions in plain chat. Write each section as its theme closes, from the owner's own answers: record what they said, tightened, never invented. Reflect each theme back in one line before the next.
5. **Close the stop predictions.** Every prediction that fired is asked about in business terms and recorded in §4 (approved, with reason, alternatives ruled out, cost or risk accepted), or ruled out in §3 or §5, or left to the agent with the owner's explicit say-so.
6. **Check** the file against [references/INTENT-TEMPLATE.md](references/INTENT-TEMPLATE.md) § Quality bar, items 1–9. A failed check goes back to the owner as a question, never fixed silently.
7. **Read back** the whole intent in at most twelve lines and ask whether it is what they mean and whether anything is missing or wrong. Apply corrections and read back again. Only the owner's explicit yes sets `Status: ready`.
8. **Report** the file path, any section marked `TODO`, the stop predictions closed, and the next command: `/agentic-discover <slug>`.

## Short mode

For `/ship-this`: the owner has stated a feature and wants it run hands-off. Steps 1–3, 6 and 7 are unchanged;
the interview (steps 4 and 5) is **one round**, sent as one `AskUserQuestion` call where the options are
knowable, with the recommended answer first in every question, so the owner can accept them all:

1. **Edge cases.** The few the agent judges most likely to matter for this feature, each with its proposed
   behaviour. Answers are recorded as business rules (§2.4) or failure behaviour (§2.5); everything not asked is
   left to `/agentic-discover`.
2. **Must never happen.** The worst outcomes the standing context implies, offered to accept, edit or drop
   (§5 hard constraints).
3. **Done means.** The observable result, proposed as definition-of-done lines (§6).
4. **Approvals.** Every stop prediction that fired, as a yes or no with the recommendation and its reason (§4).
   With none fired, say so in one line and ask nothing.

Fill the rest of the template from the owner's feature text and the standing docs, and mark what was inferred
rather than said as such in §8. Problem, why now and people (§2.1–2.3) take one line each when the feature text
does not give more; scope (§3) is what the feature text leaves out. Then read back and wait for the explicit yes,
as in step 7; a correction may take one more round. A feature too large for one pull request is said so in the
read-back, with a proposed split into separate features for the owner to agree.

## Rules

- **Business first.** §1 and §2 capture the problem, why now, the people, the rules and what must never happen, in business words, thoroughly. A vague answer is probed until it is observable; do not move on with "better" or "secure".
- **Technical only where it is significant.** Technical content lives in §4 alone and only for a significant change to dependencies or infrastructure (a new library, service, data store, sign-in or hosting change). Never ask or record design, files, components, screens or how to build it.
- **Goal level only.** The file never lists features, slices, screens or tasks, and the interview never brainstorms scenarios or edge cases; that is `/agentic-discover`'s, autonomously. The one exception is short mode's handful of edge cases, offered with proposed answers and recorded as rules.
- **Pre-approved decisions are the safety boundary.** Whatever the pipeline would otherwise stop on is allowed only if the owner approved it here, in §4. Never add, widen or infer an entry; never approve on the owner's behalf. Anything not listed still stops the run.
- **Secrets are never in the file.** Only names and where the owner sets them; the values are the owner's, and are §7 human-only items.
- **Every definition-of-done line is observable from outside** and testable without reading the code; a line that is not is rewritten with the owner or moved to §7.
- **Size questions for this app** (CLAUDE.md § Domain facts). Ask the owner only what changes what is stored, who may see or do something, what a person sees, what it costs, or what is approved to be added. Decide scale concerns the simple way and note them in §8.
- **Standing context is not overridden.** A conflict with `docs/features/OVERVIEW.md` §2 or §3, with an earlier answer, or with another intent file is raised and ruled on by the owner.
- Writes one file. Never touches `CLAUDE.md`, `.env`, the story or spec folders, and never runs `git add` or `git commit`.
