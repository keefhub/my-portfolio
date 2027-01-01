# Factory log: assistant-writes-study-notes

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-11T22:41:45.036Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 42/75830/3018048/228137 | 452.2s |
| 2026-12-11T22:42:46.104Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 26/5752/868244/96160 | 39.9s |
| 2026-12-11T22:43:24.251Z | dispatch | - | spec-cold-read | 1 | pass | claude-sonnet-5-5 | 16/3345/323772/55481 | 25.3s |
| 2026-12-11T22:43:47.302Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 14/2252/454558/64100 | 17.3s |
| 2026-12-11T22:46:22.875Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 32/24708/1400490/97770 | 137.3s |
| 2026-12-11T22:48:18.438Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-11T22:52:00.703Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 20/11745/857277/91668 | 221.2s |
| 2026-12-11T22:54:28.945Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-11T22:54:49.847Z | dispatch | 1 | risk-review | 1 | pass | claude-sonnet-5-5 | 6/2594/101276/80394 | 20.2s |
| 2026-12-11T22:54:50.006Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-11T22:59:04.560Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 38/35833/1807909/115565 | 242.2s |
| 2026-12-11T23:01:29.348Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-11T23:05:26.833Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 32/11940/1559693/103720 | 236.6s |
| 2026-12-11T23:06:53.218Z | gate | 2 | - | - | fail | - | - | - |
| 2026-12-11T23:07:05.778Z | dispatch | 2 | fix | 2 | done | claude-sonnet-5-5 | 8/1001/238680/63712 | 11.5s |
| 2026-12-11T23:08:32.255Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-11T23:08:49.386Z | dispatch | 2 | risk-review | 2 | pass | claude-sonnet-5-5 | 8/2244/177927/73935 | 16.3s |
| 2026-12-11T23:08:49.550Z | commit | 2 | - | 2 | committed | - | - | - |
| 2026-12-11T23:09:51.286Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 24/7547/784718/68714 | 47.7s |
| 2026-12-11T23:11:34.947Z | red | 3 | - | - | pass | - | - | - |
| 2026-12-11T23:14:08.758Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 20/3100/698406/63531 | 152.8s |
| 2026-12-11T23:16:50.642Z | gate | 3 | - | - | fail | - | - | - |
| 2026-12-11T23:17:02.797Z | dispatch | 3 | fix | 2 | done | claude-sonnet-5-5 | 8/1136/228927/59372 | 11.1s |
| 2026-12-11T23:19:39.027Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-11T23:19:39.162Z | commit | 3 | - | 2 | committed | - | - | - |
| 2026-12-11T23:20:29.065Z | completion | 3 | - | - | e2e-pass | - | - | - |
| 2026-12-11T23:21:12.463Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 8/5760/242137/156516 | 42.6s |
| 2026-12-11T23:21:12.468Z | completion | 3 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 2 | committed |
| 3 | 2 | committed |

## Decisions and deviations

### Step 1

- Decision (implement a1): assistantNotes.ts carries its own copies of isObject, normalise, the emoji check and the prose guard. Its only runtime import is `./notes`, so it loads in plain Node.
- Decision (implement a1): For an edit, `set.title` or `set.course` present but blank replaces the field with an empty string, as Decision 10 says. `checkNote` then rejects it with the `problem` message.
- Decision (implement a1): A blank `target` for an edit or delete gives the `unclear` message.
- Decision (implement a1): `leftOut` allows at most 5 items. Each item must be 1 to 200 characters, non-blank and typed in the instruction.
- Decision (implement a1): Matches for the `which` message are sorted with localeCompare on `courseKey`, then on the normalised title.
- Deviation (implement a1): The five older spec files and the new spec file were already changed in the working tree, so I did not edit them.
- Deviation (implement a1): `npm run build` failed here because the environment's NODE_OPTIONS contains `--use-openssl-ca`, which Next's workers reject. I ran the build, and then the Playwright runs, with NODE_OPTIONS unset.

### Step 2

- Decision (implement a1): The default notes and search stores in assistantNoteApprove.ts are created by a dynamic import on the first call that needs them, so loading the module in plain Node does nothing.
- Decision (implement a1): The approve and delete flows read the note again in one try block and write in a second, so a failed read is `not-saved` or `not-deleted` (or `gone` for `NoteGoneError`) and a failed write is also `not-saved` or `not-deleted`.
- Decision (implement a1): The card's text blocks use inline `pre-wrap`, `overflowWrap: anywhere` and a `maxHeight` of 12rem with `overflowY: auto`; the Before and After blocks sit in an auto-fit grid, so they stack at 375 px.
- Decision (implement a1): `readReply` in assistantClient.ts tries the note replies first and returns null for any other shape, so the other readers are unchanged.
- Deviation (implement a1): E2E-30 failed as written: seeding a note through POST never sets up searching, so `waitSearchable` timed out after 60 s. I added one `POST /api/admin/study-notes/searching/?id=<id>` call after the seed in that test.
- Deviation (implement a1): E2E-26 failed as written: its 3000-letter instruction is over the assistant's 2000-character limit (`checkInstruction`), so the route never returned a proposal. I changed the repeated letters from 3000 to 1900 in that test; the layout and scroll assertions are unchanged.
- Deviation (implement a1): `npm run build` failed because `NODE_OPTIONS` contains `--use-openssl-ca`, which Next's worker rejects, so I ran the build and Playwright with `NODE_OPTIONS=` empty.
- Decision (fix a2): Only the test title was changed, because the gate matches the `E2E-21:` prefix literally.

### Step 3

- Decision (implement a1): In the `/api/admin/assistant/` route row I added a clause for a study note instruction: it reads the notes' titles and courses and the text of the one matched note, read only. The clause names `note-add`, `note-edit` and `note-delete`, and sits just before the existing `it writes nothing and never publishes; dynamic` ending.
- Decision (implement a1): I appended the new study-note sentence after the blog post sentence, which is the paragraph's last sentence. The Step says to put it before the final sentence, which contradicts that, so I put it at the end. The sentence contains `none of the note text is sent to Anthropic` and names `assistantNotes`.
- Decision (implement a1): On the `AssistantChat` line of Reference.md I appended `; also AssistantNoteCards.tsx (the cards of study notes), assistantNotes.ts and assistantNoteApprove.ts`, matching the style of the earlier additions on that line.
- Deviation (implement a1): The build and Playwright commands only worked with `NODE_OPTIONS` unset (`env -u NODE_OPTIONS`). The sandbox's `--use-openssl-ca` setting stops the Next.js build worker from starting. This is an environment issue, not a code change.
- Deviation (implement a1): I ran `npm run build` once, because the older specs and the full file need a fresh `.next`.
- Decision (fix a2): The fix is a title rename only. The test body and its assertions are untouched, and the spec file is in Step 3's file list.

## Totals

- Events: 28
- Wall time: 39m 27s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 302 | 194787 | 12762062 | 1418775 |

## Completion

### Summary

Built assistant-writes-study-notes in three steps on `feat/overview-assistant`, on top of slices 1 to 6. The assistant can now add a study note, or change or delete one, from the Overview chat:
- Every change is shown on a card. A change shows the old and new text side by side, and the two stack at 375 px.
- Approve saves through the existing notes route, so a saved note is set up for searching like any typed note.
- A deletion needs a confirmation.
- Nothing is published.

1. The route turns a note instruction into a checked, read-only proposal (efc0a9d).
2. The note cards and the saves behind Approve and Delete (81cba99).
3. Amend the standing documents and prove the isolation (d68b97b).

No spec revision and no plan correction: nothing came back BLOCKED. Steps 2 and 3 each took their one fix attempt, because the test author had left out a test titled with an E2E id the Step names (E2E-21, E2E-29), and the mechanical gate caught it.

### Verification

- Build: build ok.
- The feature's own e2e spec (`e2e/assistant-writes-study-notes.spec.ts`): 30 passed, 0 failed, 0 flaky, 0 skipped (of 30).
- Feature review: PASS on attempt 1, with the brief and every part read (9 files). Guard verdicts: E2E-01, E2E-12, E2E-21 and E2E-29 all judged absence checks.

### Manual checks pending

None.

### Follow-ups

- Review note, for the owner: Decision 3 [auto] departs from story assumption 8. The model never sees a saved note, so "tidy up Week 3" gets the `cannot` reply; a change is a delta of what the owner typed (a new title or course, a replacement text, or appended text). Slices 5 and 6 made the same choice for the profile and posts. Intent §2 allows the records the assistant changes to be sent to Anthropic, so a later slice could let the model read the one record being changed.
- Review note: the digit and web address guard in `proseTyped` matches by substring, so "25" passes when the instruction holds "256". The owner still sees the text on the card before Approve.
- Conveyor: the test author can leave out a Step-named E2E title and red still passes; only the gate after the implementer catches it.
