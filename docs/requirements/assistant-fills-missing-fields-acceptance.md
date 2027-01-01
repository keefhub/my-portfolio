# The Overview assistant fills in what the owner left out: intent acceptance

- **Intent:** `docs/requirements/assistant-fills-missing-fields-intent.md`
- **Spec:** `e2e/assistant-fills-missing-fields-acceptance.spec.ts` (run with `npx playwright test e2e/assistant-fills-missing-fields-acceptance.spec.ts`; the answer service is the stand-in the slice specs use)

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | A one-line task instruction shows suggested, marked fields; Approve puts them on the board | E2E-ACC-01 | automated |
| §6.2 | "make it urgent and drop the checklist" updates the same proposal; nothing saved until Approve | E2E-ACC-02 | automated |
| §6.3 | Experience, project, tech stack, profile, blog draft, note and subscription adds are filled and marked; a certification add shows only typed values | E2E-ACC-03 | automated |
| §6.4 | A subscription without a price is asked about; the chat answer completes it; no price guessed | E2E-ACC-04 | automated |
| §6.5 | A certification without a link has no link, badge or date; Approve stays off | E2E-ACC-05 | automated |
| §6.6 | An instruction matching two entries asks which; the reply picks it; only that entry changes | E2E-ACC-06 | automated |
| §6.7 | Reject, reload and closing the page leave every entry unchanged | E2E-ACC-07 | automated |
| §6.8 | A suggested task tag is always an existing board tag | E2E-ACC-08 | automated |
| §6.9 | The request carries at most 30 task summaries and no description, notes, checklist, time or link | E2E-ACC-09 | automated |
| §6.10 | Signed-out or non-owner requests are refused and nothing is sent | E2E-ACC-10 | automated |
| §6.11 | With the answer service unavailable or answering badly, a plain message and no change | E2E-ACC-11 | automated |
| §5.1 | No create, change or delete before Approve on that exact proposal; delete needs its confirmation | E2E-ACC-12 | automated (negative) |
| §5.2 | Typed values are never marked; untyped values always are | E2E-ACC-13 | automated (negative) |
| §5.3 | Invented link, badge, price, currency, day, month, date, email or name is refused, left empty or asked about | E2E-ACC-14 | automated (negative) |
| §5.4 | A tag not on the board is never created or suggested | E2E-ACC-15 | automated (negative) |
| §5.5 | Only the task summary, board names, date and the owner's messages reach Anthropic; no stored entry of any section | E2E-ACC-16 | automated (negative) |
| §5.6 | The assistant route is refused for signed-out and non-owner callers before anything is read or sent | E2E-ACC-10 | automated (negative) |
| §5.7 | The assistant never publishes; a post it adds is a draft and stays off the public blog | E2E-ACC-17 | automated (negative) |
| §5.8 | The chat is never stored: not in the database, browser storage, cookies or any section | E2E-ACC-18 | automated (negative) |
| §5.8 | The chat is never written to server logs | — | manual: server logs are outside what a browser or API test can observe; check the Vercel logs after a conversation |
| §5.9 | Unavailable or badly answering service saves nothing and shows a plain message | E2E-ACC-11 | automated (negative) |
| §7.1 | Real suggestions are accurate and useful on the live panel | — | manual: the tests use a stand-in answer service, so quality cannot be observed |
| §7.2 | Watch the Anthropic bill after the change | — | manual: a cost outside the app |
| §7.3 | `ANTHROPIC_API_KEY` is already set, no new secret | — | manual: a human-only item about a secret the agent never sets |

## Test fixes
The first run had two failures, both in the tests: E2E-ACC-05 asserted the card never contains "http", which the problem text "starts with https://" contains; and E2E-ACC-12 deleted a task titled like the one it had just added, which the assistant correctly asked about. Both were corrected (assertion removed, the deleted task renamed); the product was right.

## Open findings
None.
