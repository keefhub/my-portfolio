# Overview assistant: intent acceptance

- **Intent:** `docs/requirements/overview-assistant-intent.md`

Line ids number the intent's §6 definition-of-done checkboxes (§6.1 to §6.10) and §5 hard constraints (§5.1 to §5.9) in order. The answer service is the `stand-in:` Anthropic stand-in the slice specs use.

## Coverage
| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | Task instruction shows the proposed task; after Approve the Tasks board holds exactly those values | E2E-ACC-01 | automated |
| §6.2 | Certification add is in the panel's list after Approve and not on the public site until Publish | E2E-ACC-02 | automated |
| §6.3 | Description change (a project's short description) shows old and new on the card; the new text is stored and the old text is in the saved versions (read through the history route); a certification link change is an extra case | E2E-ACC-03, E2E-ACC-03b | automated |
| §6.4 | Reject leaves every entry unchanged (task, certification, post, note) | E2E-ACC-04 | automated |
| §6.5 | Task deletion names the task, deletes only after Confirm delete, untouched on Cancel | E2E-ACC-05 | automated |
| §6.6 | Assistant-made post is a draft and not on /blog/ | E2E-ACC-06 | automated |
| §6.7 | Assistant-made note appears in the Knowledge base under its course | E2E-ACC-07 | automated |
| §6.8 | Signed-out or non-owner request is refused and nothing reaches the answer service | E2E-ACC-08 | automated (negative) |
| §6.9 | Service unavailable: plain message, nothing changes | E2E-ACC-09 | automated (negative) |
| §6.10 | Scripted proposals hold no emoji and no fields beyond the instruction; an emoji the owner did not type is refused | E2E-ACC-10 | automated |
| §5.1 | Owner-only route and assistant, refused before anything is read or sent, every family | E2E-ACC-11 | automated (negative) |
| §5.2 | Sending an instruction writes nothing; only Approve on that card changes that entry | E2E-ACC-12 | automated (negative) |
| §5.3 | A delete needs the second confirmation of the named item (task, certification) | E2E-ACC-13 | automated (negative) |
| §5.4 | The assistant never calls Publish; public pages, feeds and sitemap unchanged until Publish | E2E-ACC-14 | automated (negative) |
| §5.5 | Saves use only the existing section routes; the route saves nothing itself; section rules still refuse bad values | E2E-ACC-15 | automated (negative) |
| §5.6 | Only Anthropic gets the instruction; the key is in no browser response, page, request or built file | E2E-ACC-16 | automated (negative) |
| §5.7 | Images, Ask chats, usage counts, reminders and settings cannot be changed from the chat | E2E-ACC-17 | automated (negative) |
| §5.8 | Unavailable service or unusable answer: nothing saved, plain message | E2E-ACC-18 | automated (negative) |
| §5.9 | No public page, feed, sitemap or public script carries the assistant | E2E-ACC-19 | automated (negative) |
| §7.1 | Judging on the live panel that real proposals read as plain and unslopped | — | manual: needs the real model and a human judgement of tone; the stand-in returns scripted text |
| §7.2 | Watching the Anthropic bill after the first weeks | — | manual: cost over weeks on the owner's account, no automated observation |
| §7.3 | `ANTHROPIC_API_KEY` already set by the owner in Vercel | — | manual: a secret the owner holds; tests use a stand-in value and must never read the real one |

## Test fixes
Review finding 3 (ACC-03 edited a certification link, not a description) fixed: ACC-03 now changes a project's description and reads the saved versions through `/api/admin/history/`; the certification case is kept as E2E-ACC-03b.

## Open findings
Two non-blocking notes from the acceptance review (`.run-logs/overview-assistant/acceptance-review.md`) remain open:
- E2E-ACC-10's "nothing beyond what was typed" check is weak. It asserts no emoji and no unasked fields for the scripted instructions, but does not show that made-up plain words in a field are refused (they are shown on the card for the owner to Reject).
- The first half of E2E-ACC-17 only shows that the stand-in's `cannot` reply is displayed; it does not prove the model would answer `cannot`.

Note for the reviewer: the product refuses an emoji the owner did not type (checked in E2E-ACC-10), but a stand-in reply that adds plain extra words to a field (for example a made-up description) is shown as a proposal; the card then shows that text for the owner to Reject, so §6.10 is asserted as "no emoji and no fields beyond those typed" for the scripted instructions.
