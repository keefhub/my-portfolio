# Factory log: assistant-manages-other-lists

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-11T10:44:02.452Z | dispatch | - | spec-write | 1 | blocked | claude-sonnet-5-5 | 34/8874/1788368/146986 | 69.4s |
| 2026-12-11T10:44:18.482Z | stop | - | - | - | spec-blocked | - | - | - |
| 2026-12-11T12:31:59.646Z | dispatch | - | spec-write | 2 | done | claude-sonnet-5-5 | 68/115579/6489929/304106 | 717.3s |
| 2026-12-11T12:34:03.461Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 44/13190/1981084/127986 | 111.4s |
| 2026-12-11T12:34:48.739Z | dispatch | - | spec-cold-read | 1 | fail | claude-sonnet-5-5 | 12/5595/221611/56927 | 44.1s |
| 2026-12-11T12:36:18.568Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 22/12510/1034422/114792 | 81.1s |
| 2026-12-11T12:39:05.689Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 28/14028/1061125/106968 | 145.3s |
| 2026-12-11T12:40:49.491Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-11T12:43:28.683Z | dispatch | 1 | implement | 1 | blocked | claude-sonnet-5-5 | 24/4113/875007/86725 | 158.1s |
| 2026-12-11T12:44:04.984Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-5 | 16/3153/548163/69367 | 26.6s |
| 2026-12-11T12:47:04.860Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 34/15156/1377184/46645 | 145.2s |
| 2026-12-11T12:48:44.057Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-11T12:50:36.804Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 16/2461/603337/22880 | 112.0s |
| 2026-12-11T12:52:01.201Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-11T12:52:01.583Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-11T12:55:23.916Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 26/35310/1367109/117412 | 193.0s |
| 2026-12-11T12:55:50.713Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-11T13:00:10.028Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 36/28690/1931596/117544 | 258.5s |
| 2026-12-11T13:01:21.457Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-11T13:02:08.117Z | dispatch | 2 | risk-review | 1 | pass | claude-sonnet-5-5 | 6/5351/101525/99769 | 45.8s |
| 2026-12-11T13:02:08.376Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-11T13:07:45.006Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 34/40920/1754993/126052 | 333.0s |
| 2026-12-11T13:10:06.545Z | red | 3 | - | - | pass | - | - | - |
| 2026-12-11T13:13:13.995Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 28/10907/1386127/103314 | 186.6s |
| 2026-12-11T13:14:53.884Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-11T13:15:13.506Z | dispatch | 3 | risk-review | 1 | pass | claude-sonnet-5-5 | 6/1948/104981/82062 | 18.8s |
| 2026-12-11T13:15:13.705Z | commit | 3 | - | 1 | committed | - | - | - |
| 2026-12-11T13:16:17.876Z | dispatch | 4 | tests | 1 | done | claude-sonnet-5-5 | 24/7673/810914/70447 | 60.0s |
| 2026-12-11T13:16:54.277Z | red | 4 | - | - | pass | - | - | - |
| 2026-12-11T13:17:54.971Z | dispatch | 4 | implement | 1 | done | claude-sonnet-5-5 | 14/2128/461427/61193 | 59.7s |
| 2026-12-11T13:19:27.143Z | gate | 4 | - | - | pass | - | - | - |
| 2026-12-11T13:19:27.290Z | commit | 4 | - | 1 | committed | - | - | - |
| 2026-12-11T13:20:35.644Z | completion | 4 | - | - | e2e-pass | - | - | - |
| 2026-12-11T13:21:36.346Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 8/6912/277561/195094 | 59.8s |
| 2026-12-11T13:21:36.351Z | completion | 4 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 1 | committed |
| 3 | 1 | committed |
| 4 | 1 | committed |

Stops: spec-blocked

## Decisions and deviations

### Step 1

- Decision (implement a1): `checkTechCategory` now skips the icon error for an empty trimmed icon, and a non-empty icon is checked as before. `TECH_MESSAGES.iconRequired` stays exported but unused.
- Decision (implement a1): `publicTechStackFrom` keeps a tool with an empty icon and still skips one whose non-empty icon matches neither pattern.
- Decision (implement a1): `ASSISTANT_MESSAGES.cannot` now carries the text from Decision 16.
- Deviation (implement a1): The spec files (`e2e/assistant-manages-other-lists.spec.ts`, the three edited e2e specs) were already written and in the working tree, so I made no edits to them.
- Deviation (implement a1): I ran the Playwright and build commands with `NODE_OPTIONS` emptied in the shell, because the environment's `--use-openssl-ca` blocks `npm run build`.

### Step 2

- Decision (implement a1): The new modules keep their own copies of `normalise` and `hasForeignEmoji` instead of importing `assistantCert.ts`, as Decision 6 and 20 require.
- Decision (implement a1): The checks run in this order: shape, emoji guard, typed-in rules, entry match, then values. The one exception is the digits and `http(s)://` guard on prose in an edit. It runs after the match, because it compares against the old text of that field.
- Decision (implement a1): The Step leaves the size limits open, so I chose them: lists of at most 50 strings and `leftOut` of at most 5, with `target` and each `leftOut` entry 1 to 200 characters. In an add, `null` is accepted only for `end`, `github` and `demo` and is treated as absent. In an edit a `null` is `unclear`, and a missing `set` is treated as `{}`.
- Decision (implement a1): The add duplicate sentence follows Decision 12 literally, so an experience entry reads "A experience entry named ...".
- Decision (implement a1): On an edit, problems are kept only for rows whose value changed. For a tech stack category, tool errors count only for newly added tools, which sit after the kept ones.
- Decision (implement a1): `readListEntries` builds one `createListService` per table once at module level, using the same three definitions the routes use.
- Deviation (implement a1): `npm run build` and Playwright failed here with `ERR_WORKER_INVALID_EXEC_ARGV`, because the environment's `NODE_OPTIONS` contains `--use-openssl-ca`. I ran them with `NODE_OPTIONS` emptied. No code or config changed because of it.

### Step 3

- Decision (implement a1): I did not edit `panel.module.css`, because the existing `assistantCertCard`, `assistantCertField`, `assistantCertConfirm`, `assistantRows`, `assistantActions` and `assistantFieldLine` classes already cover the cards, with `min-width: 0` and `overflow-wrap: anywhere`.
- Decision (implement a1): I did not edit `e2e/assistant-manages-other-lists.spec.ts`, because the test author had already added the E2E-25 to E2E-45 rows.
- Decision (implement a1): `assistantListApprove.ts` builds the default store per section by calling `createHttpListStore` with the section's own `…FromData` function and a `…ToData` wrapper. The wrapper casts the content to that section's type.
- Decision (implement a1): Each card (`AddCard`, `EditCard`, `DeleteCard` in `AssistantListCards.tsx`) keeps its own state in `useState`. `AssistantChat.tsx` only gains the entry kind `list`, one render branch and the note line after an add or change card.
- Decision (implement a1): `assistantClient.ts` checks a list reply's content with `parseSectionContent`. The `list-add`, `list-edit` and `list-delete` replies are read before the older reply kinds.

### Step 4

- Decision (implement a1): In the `/api/admin/assistant/` route row I added 'or to add, change or delete one named experience entry, project or tech stack category' after the certification phrase. I also added 'and for an experience, project or tech stack instruction it reads that list (read only)' after the Certifications list clause.
- Decision (implement a1): The new sentence at the end of the 'The Overview assistant' paragraph contains 'Experience, Projects and Tech stack lists'. I changed no other sentence.
- Decision (implement a1): I added the four new names to the existing `AssistantChat` line in Reference.md and changed no other line.
- Deviation (implement a1): The Step lists `e2e/assistant-manages-other-lists.spec.ts` as a change file, but E2E-46 and E2E-47 were already in it, so I did not edit it.

## Totals

- Events: 35
- Wall time: 2h 37m 34s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 480 | 334498 | 24176463 | 2056269 |

## Completion

### Summary

Built assistant-manages-other-lists in four steps on `feat/overview-assistant`, on top of slices 1 to 3. The first spec write stopped `spec-blocked`: the story's tool-with-no-icon assumption conflicted with the tech stack save's "Icon is required" rule. The owner ruled that a tech stack tool may have no icon, everywhere: `checkTechCategory` accepts an empty icon (a non-empty icon is still checked as before), knowingly relaxing one existing save rule against intent §2.4 "rules apply unchanged". The spec records this as a [human] decision with that note.

1. An empty tech icon is valid everywhere, and the "cannot" text names the new lists (fdc8ddc). `publicTechStack.ts` also keeps a tool with an empty icon, so it appears after Publish; the older tech stack tests that pinned "Icon is required", and the slice 1 and slice 3 lines that pinned the `cannot` text, were updated.
2. The route turns a list instruction (Experience, Projects, Tech stack) into a checked, read-only proposal (835841c). The entry is found in code, not by the model; © ® ™ follow slice 3.
3. The add, change and deletion cards, and the saves behind their buttons, through each section's own store with a fresh read before each write; a deletion needs Approve and then a confirmation (979cd26).
4. Amend the standing documents and prove the isolation (3d1253c).

One automatic spec revision after a blocked task (bd8a2ef): E2E-22 now reads the `entries` of the tech stack list answer, and the route test's refused body "item icon key missing" was removed, since a missing icon reads as an empty icon, which the ruling accepts.

### Verification

- Build: build ok.
- The feature's own e2e spec (`e2e/assistant-manages-other-lists.spec.ts`): 47 passed, 0 failed, 0 flaky, 0 skipped (of 47).
- Feature review: PASS on attempt 1, with the brief and all seven diff parts read. Guard verdicts: E2E-01, E2E-05, E2E-18, E2E-21, E2E-37 and E2E-47 all judged absence checks. No completion fix was made.

### Manual checks pending

None.

### Follow-ups

- The older tech stack features' `spec.md` and `story.md` files still say "Icon is required"; only their tests were brought in line (Decision 4 treats those specs as history).
- Review note: in `buildEdit`, setting a current job to ended with no end month drops the "End month is required" mark, so the save fails at the route with a generic message (nothing is saved).
- Review note: `monthTyped` checks the year and month name separately, so a month the owner never typed in that pairing can reach a card (the card shows it; the owner can reject it).
- No e2e row presses Reject on a deletion card (spec Section 7 lists the gap).
