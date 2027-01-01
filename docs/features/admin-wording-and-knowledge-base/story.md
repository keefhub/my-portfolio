# Same Words And A Calmer Knowledge Base In The Admin Panel

```gherkin
Feature: The same action has the same word everywhere, and the Knowledge base header reads well
  As the site owner using the admin panel
  I want each action to carry one word in every section, and the Knowledge base switch and usage counts to be easy to read
  So that I find and press the right control without re-reading it

  Scenario: Owner sees "Add" on every create button
    Given the owner has the admin panel open
    When the owner looks at the create buttons for a task tag, a subscription tag, a spending card and a task note
    Then the buttons read "Add tag", "Add tag", "Add card" and "Add note"
    And no create button reads "New tag", "New card" or "New note"

  Scenario: Owner sees "Delete" only where the thing is gone for good
    Given the owner has a task column and a checklist item
    And a task has a link to a study note
    When the owner looks at the buttons that act on them
    Then the column and the checklist item offer "Delete"
    And the link offers "Remove"
    And pressing "Delete" on the column still asks the owner to confirm before anything is lost

  Scenario: Owner sees what each form saves
    Given the owner has opened the form for a task, a note, an experience entry, a subscription, the profile, a sprint, a card and a tag in turn
    When the owner looks at the form's save button
    Then it reads "Save task", "Save note", "Save entry", "Save subscription", "Save profile", "Save sprint", "Save card" and "Save tag" respectively
    And no form's save button reads just "Save"

  Scenario: Owner sees empty states that end in a full stop
    Given the owner has no notes, no tags, no subscriptions, no saved versions and no time entries
    When the owner opens each of those places
    Then the owner sees "No notes yet.", "No tags yet.", "No subscriptions yet.", "No saved versions yet." and "No time entries yet."
    And the buttons, labels and headings beside them end with no full stop

  Scenario: Owner sees the chosen Knowledge base area clearly
    Given the owner has opened the Knowledge base section
    When the owner chooses "Ask"
    Then "Notes", "Ask" and "Study" show as one segmented control
    And "Ask" is the lifted, chosen segment with text that reaches 4.5 : 1 contrast in both themes
    And the control still fits a 375 px screen with no sideways scroll

  Scenario: Owner sees the usage counts as a quiet strip above the switch
    Given the owner has asked questions today and this month
    When the owner opens the Knowledge base section
    Then the usage counts show as a thin strip with a rule below it, above the segmented control
    And the counts are the same numbers as before

  Scenario: Owner reads the Assistant's description
    Given the owner has opened the Assistant on the Overview
    When the owner reads its one-line description
    Then it no longer says it only describes a task to add
    And it tells the owner it can add, change and delete across the panel
```

## Assumptions

1. The wording table of the proposal is the whole list of word changes: Delete for the task column and checklist item, Add for the tag, card and note buttons, "Save <thing>" on the listed forms, full stops on the listed empty states, and the sprint note and My tasks empty message. A label outside it keeps today's words. [auto]
2. "Remove" stays where the original survives (a link from a task, a paragraph from an unsaved form). [human: intent §2.4]
3. Where a form has no thing named in the table (a form for income, a spending amount or a repayment), its save button reads "Save <thing>" with the plain name of what it saves, such as "Save income". [auto]
4. The error wording "<The thing> could not be <done>. Try again." is not in the wording table the intent names, so only existing error texts that the table lists change; the rest stay. [auto: narrows intent §2.4]
5. The usage counts keep their text and numbers; only their place, quietness and rule change, and they stay at least 14 px. [auto]
6. The segmented control keeps the same three areas, the same order and the same keyboard and touch behaviour as today's area buttons. [auto]
7. The Assistant's description changes only in wording; what it can do is unchanged. [human: intent §3]
8. Existing specs that read an old word change to the new word and keep their assertions; none is deleted, skipped or loosened. [human: intent §4]
9. A failed usage read behaves as today; this slice changes no failure path, no storage and no route, and nothing reaches the public site. [human: intent §5]
10. Taxonomy sweep: empty state is covered by the empty-state scenario. Boundaries, invalid input, duplicates, offline and time, and two tabs or roles are N/A: only words and layout change, nothing is typed, stored or computed, and the panel stays owner-only. State and persistence failure are N/A for the same reason. Navigation: a change of words never touches an open window's discard prompt. Presentation is covered by the contrast and 375 px steps, and a status is still never shown by colour alone. [auto]

## Out of Scope

- Any new feature, setting or data
- Changes to what any button does, or to any route
- The type scale, button kinds, window, board and Subscriptions layout (earlier slices)
- New error wording beyond the table
- Any public page, feed or sitemap

## Deferred

- A full pass for the "Try again." error sentence across the panel: deferred, since it is outside the wording table the intent approves
