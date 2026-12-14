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
