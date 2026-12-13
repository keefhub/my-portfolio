# Overview assistant: thermos review record

Two rounds of `/thermos` on the product code of `feat/overview-assistant` against `develop`: `src`, `supabase`, `CLAUDE.md`, `Reference.md` and `package.json`, 33 files and about 5,600 added lines. The factory tooling under `scripts/` and `docs/` is covered by its own specs (`e2e/factory-*.spec.ts`), not by this review.

## Round 1

**Bugs and security: no blocking finding.** What the review confirmed holds:
- The owner check runs before the body is read and before any model call.
- Only the instruction, the date and the tag names reach Anthropic.
- The server only reads; every save goes through a section's existing owner-only route after Approve.
- Deletes need a confirmation.
- A post the assistant adds is always a draft, and nothing calls Publish.
- An edit or delete re-reads the record and refuses a stale write.
- The key stays on the server.
- No public page imports the assistant.

| Finding | Severity | Outcome |
| --- | --- | --- |
| A tech stack tool may have an empty icon (editor and public read) | should-fix | Kept: the owner ruled "allow no icon" (assistant-manages-other-lists, Decision 4). Recorded in CLAUDE.md, the unused message removed (25ae63d) |
| The stale check is client-side, so not atomic | should-fix | Follow-up: a write from another tab in the gap between check and write can be overwritten; the saved versions keep the old state |
| CLAUDE.md described only tasks | should-fix | Fixed (25ae63d): every section, exactly what is sent to Anthropic, who saves, nothing published |
| Two comparers for the profile; strict prose guard; tag names sent | nit | Follow-up / accepted |

**Code quality: "do not merge as is".** The seven slices, each built alone, copied the same helpers into six modules. The review also found larger structural duplication.

| Finding | Severity | Outcome |
| --- | --- | --- |
| Emoji, normalise, quoting, ambiguity, left-out and typed-in helpers copied into six modules | blocking | Fixed (25ae63d): `src/lib/admin/assistantText.ts`, 228 lines removed, messages byte-for-byte the same |
| Certifications are a parallel copy of the generic list stack | blocking | Deferred to a follow-up pull request (structural, no behaviour change) |
| `assistantClient.ts` hand-rolled wire validator | blocking | Deferred (as above) |
| Reply kinds repeated in four layers; the route and store parse per kind | blocking | Deferred (as above) |
| `AssistantChat.tsx` mixes four approval models | blocking | Deferred (as above) |
| Tech stack icon change | blocking | See bugs row 1 |
| Approve modules' mixed imports and error matching; assistantBoard wrappers; one-line system prompt | should-fix | Follow-up |

## Round 2

**Bugs and security: no blocking or should-fix finding.** 25ae63d changes no behaviour: every replaced helper was compared with its replacement, including the © ® ™ handling and the strict and lenient typed-in checks. CLAUDE.md is true of the code.

**Code quality: no blocker.** The deferrals were judged safe: none changes behaviour, and the e2e specs cover the contracts. Fixed in the same branch:
- the leftover `flat()` in `assistantListSections.ts`;
- the unclear names of the two foreign-emoji checks;
- the `typedInValue` aliases.

The icon change is called out in the pull request.

## Verification

- Typecheck and `lint:new` pass, with only the known baseline.
- The seven slice specs, the acceptance spec, the tech stack and Posts-list specs and the repo policy spec pass, each run in isolation (319 tests after round 1).
