# Study notes with main topics and sub topics: intent acceptance

- **Intent:** `docs/requirements/study-note-subtopics-intent.md`

Intent lines are numbered in order: §6.1–§6.10 are the definition-of-done checkboxes, §5.1–§5.7 the hard constraints.
Tests are in `e2e/study-note-subtopics-acceptance.spec.ts`.

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | Owner adds a note under a main topic in the panel; the list shows it beneath | E2E-ACC-01 | automated |
| §6.2 | Opening a main topic lists its sub topics, each opening its own note | E2E-ACC-02 | automated |
| §6.3 | A sub topic shows its main topic's course; changing the main's course changes the sub topics' | E2E-ACC-03 | automated |
| §6.4 | Move a sub topic to another main topic, or make it a main topic; the list shows it there | E2E-ACC-04 | automated |
| §6.5 | A main topic with sub topics cannot be placed under another; the form says why; a direct request is refused | E2E-ACC-05 | automated (negative) |
| §6.6 | Deleting a main topic names the sub topic count; Cancel keeps all, confirming removes all | E2E-ACC-06 | automated |
| §6.7 | Notes saved before the change read as main topics with no sub topics, with versions | E2E-ACC-07 | automated |
| §6.8 | A question answered from a sub topic lists it as a source | E2E-ACC-08 | automated |
| §6.9 | Assistant proposes a note under a named main topic; an unmatched name is asked about | E2E-ACC-09 | automated |
| §6.10 | Signed out or another account is refused on the notes routes | E2E-ACC-10 | automated (negative) |
| §5.1 | Pre-existing notes keep title, course, text, versions and searchability as main topics | E2E-ACC-07 | automated |
| §5.2 | No move or delete of a sub topic without a confirmed owner action (wrong count, save without link, restore, assistant proposal alone) | E2E-ACC-11, E2E-ACC-12 | automated (negative) |
| §5.3 | The delete confirmation states the count; a stale count deletes nothing | E2E-ACC-06, E2E-ACC-12 | automated (negative) |
| §5.4 | A note is never nested more than one level (form and direct requests) | E2E-ACC-13, E2E-ACC-05 | automated (negative) |
| §5.5 | Ask reads and lists a sub topic as before; the main topic link and main topic are never sent to the search or answer stand-ins | E2E-ACC-08 | automated |
| §5.6 | Notes routes, including ask, searching, history and assistant, are owner-only; notes absent from public pages, feeds, sitemap and Publish status | E2E-ACC-10 | automated (negative) |
| §5.7 | The list, form and delete question fit 375 px in both themes | E2E-ACC-14 | automated |

## Test fixes
None.

## Open findings
None.
