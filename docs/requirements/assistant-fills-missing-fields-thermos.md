# Thermos review: assistant-fills-missing-fields

Input: `git diff origin/develop...HEAD` (90 files), `.run-logs/assistant-fills-missing-fields/thermos-1-input.md`.
Reviewers: thermo-nuclear-review-subagent (bugs/security) and thermo-nuclear-code-quality-review-subagent (structure), Sonnet, in parallel.

## Round 1

| # | Finding | Class | Reason | Outcome |
| --- | --- | --- | --- | --- |
| Q1 | `src/lib/admin/assistantClient.ts` — each proposal shape declared twice (marked/unmarked) joined by local `eitherOf`/`Guarded`, duplicating `wire.ts`; should be an optional-field form of `wire.shape` | blocking | marked blocking by the code-quality reviewer | open — the file is owned by Steps of eleven assistant slices; no single Step owns the fix |
| Q2 | `src/lib/server/assistantStore.ts` `propose` — one long function (parse, board read, pick replay, repeat counter, model call, shaping) with a mutable `PickState` out-parameter | blocking | marked blocking by the code-quality reviewer | open — owned by Steps of several slices (chat-follow-ups 1, asks-when-unsure 2, task-fields 2, …); no single Step owns the refactor |
| Q3 | Two exported types named `AssistantAnswer` with different shapes (`assistantStore.ts`, `assistantClient.ts`) | blocking | marked blocking by the code-quality reviewer | open — spans two files owned by different Steps |
| B1 | `src/lib/admin/assistantSuggest.ts:107-119` — a value counts as typed if it appears anywhere in the owner's words, so a model-chosen value can go unmarked ("renew the domain in 3 days" → points 3 unmarked; "low-cost" → priority low unmarked) | blocking | weakens intent §5 line 2 ("every value the owner did not type is marked") in edge cases; errs toward unmarked, never toward an invented fact | open — `assistantSuggest.ts` is in the Files of Step 1 of four slices; no single Step owns the fix |
| B2 | `assistantStore.ts:173-196` — extra read-only database reads on every follow-up after a list reply | note | cost/latency only | note |
| B3 | `route.ts:19` — `x-assistant-turn` up to ~12 KB base64url, under Node's 16 KB limit, near some proxy limits | note | guarded by `turnFits` | note |
| B4 | `answer.ts` — prompt says "Never ask about a missing detail" while the server asks | note | consistent in practice (server asks); comment wanted | note |
| B5 | `taskSql.ts:52` — "recent" is `updated_at desc`; a move does not bump it | note | fine for the purpose | note |
| Q4–Q10 | `send` bypasses `restClient.request`; `position()` double parse and `-1` sentinel; loose `isQuestionReply`; unchecked casts and non-subject-aware `suggestible` in `assistantSuggest.ts`; hand-rolled base64url and three wire checks; summary read failure makes the assistant unavailable; `FACT_WORDS` keyed across subjects | note | maintainability | note |

The bugs/security reviewer traced every §5 hard constraint and found it held (owner-only before any read; Anthropic receives only the 30-task summary, column and sprint names and capped earlier turns; tags only from the board; facts never invented; nothing stored or logged; nothing saved before Approve; failures save nothing). `typecheck` and `lint:new` pass.

No round-1 fix was possible: every blocking finding spans files that several Steps own, and the thermos fix rule allows only a single owning Step. Round 2 was not run, as there was no new diff to review.

Result: stop

## Owner ruling (2026-12-14)

[human] The owner asked to finish the code review: fix the open blocking findings Q1, Q2, Q3 and B1 as one follow-up change on this branch, outside the single-owning-Step rule. A failing test for B1 is written first by a separate worker, then the fixes, then the gates (typecheck, lint:new, build, the assistant specs) and review round 2.

Fixed in e6b0f5c: B1 (a task's points or priority counts as typed only next to its cue; new spec `e2e/assistant-suggest-typed-values.spec.ts`, E2E-01 and E2E-02 failed before the fix), Q1 (`shapeWith` in `wire.ts`, each proposal shape declared once), Q2 (`propose` split into steps that return values), Q3 (client type renamed `AssistantClientAnswer`).

## Round 2

Input: `.run-logs/assistant-fills-missing-fields/thermos-2-input.md`. Same two reviewers, Sonnet, in parallel.

| # | Finding | Class | Reason | Outcome |
| --- | --- | --- | --- | --- |
| Q1 | resolved in `assistantClient.ts`; the same marked/unmarked pair remains in `assistantTaskWire.ts:21-28` | note | outside Q1's files, mechanical | note |
| Q2 | resolved; `isRefusal` is not a type predicate, so `replayPick` needs a cast and `askModel` repeats the check | note | small tidy-up | note |
| Q3 | resolved | — | — | fixed |
| B1 | holds for intent §5; the cue match is strict, so a few typed phrasings ("priority is high", "high-priority") stay marked Suggested; the command form can leave "make it high quality" unmarked | note | errs toward marking; far narrower than before | note |
| N1 | `assistantSuggest.ts:135-165` adds a per-subject branch in `keyTyped` instead of a field policy; regexes built per call | note | maintainability | note |
| V1 | three older doc-text tests (`assistant-edits-and-deletes-tasks` E2E-31, `assistant-manages-certifications` E2E-34, `assistant-manages-other-lists` E2E-46) looked for "no task, column or note", which slice 3 (5ce39f7) rightly replaced when column names became part of what is sent (intent §4) | blocking | a regression in the branch, found by this round's verification | fixed: the expected phrase is now the new wording "no task description, note, checklist item", equally strict |

Verification on the fixed branch: typecheck pass; lint:new pass; build pass; all 18 assistant spec files with one worker: 461 passed, 5 failed — the three V1 tests (pass after the fix) and two that pass when run alone, twice each (acceptance ACC-12, suggests-list-fields E2E-13: flaky under the long shared stand-in run).

No open blocking finding.

Result: pass
