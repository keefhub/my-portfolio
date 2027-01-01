# The Overview assistant handles everything in Subscriptions: intent acceptance

- **Intent:** `docs/requirements/assistant-manages-all-subscriptions-intent.md`
- **Spec:** `e2e/assistant-manages-all-subscriptions-acceptance.spec.ts` (answer service is the built-in stand-in; the scripted model reply names the kind, the server does the rest)

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | Tag add, rename and delete each show a proposal; Approve saves; the section shows it after a reload | E2E-ACC-01 | automated |
| §6.2 | Tagging or clearing a subscription's tag shows old and new tag; price and payment unchanged | E2E-ACC-02 | automated |
| §6.3 | Card add (SGD), rename, delete; the delete names amounts, repayments and payment links; nothing deleted before confirmation | E2E-ACC-03 | automated |
| §6.4 | A card with no currency shows SGD marked "Suggested" | E2E-ACC-04 | automated |
| §6.5 | Income 5000 SGD shows old and new, saves after Approve | E2E-ACC-05 | automated |
| §6.6 | "Visa spent 420 in November" saves; with no month the current Singapore month is "Suggested" | E2E-ACC-06 | automated |
| §6.7 | Repayment add, change, delete (delete after confirmation) | E2E-ACC-07 | automated |
| §6.8 | Monthly total per currency matches the section's totals | E2E-ACC-08 | automated |
| §6.9 | "What renews this week" matches the section's "Coming up soon" | E2E-ACC-09 | automated |
| §6.10 | A card's month answers the stored amount or "No amount is recorded" | E2E-ACC-10 | automated |
| §6.11 | No stored value is in any request sent to Anthropic, across every proposal and answer kind | E2E-ACC-11 | automated |
| §6.12 | Rejecting each kind of proposal saves nothing | E2E-ACC-12 | automated |
| §6.13 | Signed-out and non-owner get nothing from the assistant route; public pages show nothing | E2E-ACC-13 | automated (negative) |
| §5.1 | Proposals save nothing by themselves; Approve alone deletes nothing, the confirmation is separate | E2E-ACC-14 | automated (negative) |
| §5.2 | Card and tag delete proposals name their dependents before Approve | E2E-ACC-15 | automated |
| §5.3 | Only typed words are sent; Approve contacts no outside host and sends nothing to Anthropic | E2E-ACC-11, E2E-ACC-16 | automated (negative) |
| §5.4 | A read answer changes with the stored data for the same model reply (fresh server read) | E2E-ACC-17 | automated |
| §5.5 | Assistant and section routes refuse signed-out and non-owner before reading the body; the assistant writes nothing | E2E-ACC-18 | automated (negative) |
| §5.6 | A card currency change is a marked problem, cannot be approved; rename keeps the currency | E2E-ACC-19 | automated (negative) |
| §5.7 | Nothing about subscriptions on public pages, feeds or sitemap, even after Publish | E2E-ACC-20, E2E-ACC-13 | automated (negative) |
| §5.8 | A change that names no tag or payment leaves both and sends no tag or payment request | E2E-ACC-21 | automated |
| §7 (merge) | Merging the pull request | — | manual: human-only |
| §7 (SIT) | Trying the assistant in SIT with the real Anthropic key | — | manual: needs the real external service and key; the test run only has the stand-in |
| §7 (phone, dark) | New proposal cards on a phone (375 px) and in dark mode | — | manual: visual judgement (the slice specs already assert no horizontal overflow at 375 px in both themes) |

## Test fixes

None.

## Open findings

None.
