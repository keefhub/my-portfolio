# Bottom Bar Falls Back Safely

```gherkin
Feature: The phone's bottom bar falls back safely when its choice cannot be read or saved
  As the site owner using the admin panel on my phone
  I want the bottom bar to stay usable when my saved choice cannot be read or a save fails
  So that I never lose my way around the panel and always know whether my choice was saved

  Scenario: Owner opens the panel when the saved bar choice cannot be read
    Given the owner has saved a bottom bar of "Tasks" and "Subscriptions"
    And the saved bar choice cannot be read
    When the owner opens the admin panel on a phone
    Then the bottom bar should show "Overview", "Profile", "Posts", "Images" and then "Menu"
    And the panel should open without an error page

  Scenario: Every section stays reachable while the bar choice cannot be read
    Given the saved bar choice cannot be read
    When the owner opens "Menu" on a phone
    Then the Menu sheet should list "Overview", "Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts", "Images", "Knowledge base", "Tasks" and "Subscriptions"
    And "Menu" should still be the last button on the bottom bar

  Scenario: Owner saves a bar choice and the save fails
    Given the owner shows the bottom bar of "Overview", "Profile", "Posts", "Images" and "Menu"
    And the owner has picked "Tasks" and "Subscriptions" in "Customize bottom bar"
    When the owner chooses "Save" and the save fails
    Then the owner should see a message that the bottom bar was not saved
    And the bottom bar should still show "Overview", "Profile", "Posts", "Images" and then "Menu"

  Scenario: Owner keeps the picked sections after a failed save
    Given the owner has picked "Tasks" and "Subscriptions" in "Customize bottom bar"
    And the save has failed
    Then the picker should still show "Tasks" and "Subscriptions" in that order
    And the owner should be able to choose "Save" again without picking them again

  Scenario: Owner saves again after a failed save and it succeeds
    Given the owner has picked "Tasks" and "Subscriptions" in "Customize bottom bar"
    And the first save has failed
    When the owner chooses "Save" again and the save succeeds
    Then the bottom bar should show "Tasks", "Subscriptions" and then "Menu"
    And the message that the bottom bar was not saved should no longer show

  Scenario: Saved bar choice that holds no usable section shows the default
    Given the saved bar choice names no section the panel has
    When the owner opens the admin panel on a phone
    Then the bottom bar should show "Overview", "Profile", "Posts", "Images" and then "Menu"
```

## Assumptions

1. "Cannot be read" covers the database being unreachable, a failed or timed-out read and a stored value that is not a list of section names; in each case the owner sees the default bar and no error page. [auto]
2. A failed read shows the default bar silently; it adds no banner, because the intent asks only that the default shows. [auto]
3. A bar choice that cannot be read is not overwritten: the default is shown on screen only, and the stored choice is left as it was until the owner saves again. [auto]
4. The "not saved" message stays in the picker until the owner saves successfully or closes the picker, and it names no cause. [auto]
5. The picker keeps the owner's picks and their order after a failed save, so a retry needs no re-picking. [auto]
6. A save that is refused because the choice has zero or more than four sections is handled by `choose-phone-bottom-bar`; this story covers only a save that fails after the choice was valid. [auto]
7. The bar is read once when the panel opens; a later successful read in the same open page is not retried on a timer. Reloading the panel reads it again. [auto]
8. The owner is the only person who uses the picker, so two tabs saving at once are not handled; the last save wins (intent §8). [human: intent §8]
9. The Menu sheet and the desktop side menu do not depend on the bar choice, so they list every section whether or not the choice could be read. [human: intent §5]
10. This slice relies on the read and save of `choose-phone-bottom-bar`, which has no `spec.md` yet; the read and save are assumed to report a failure to the page rather than hide it. [auto]
11. Taxonomy 1 (empty and zero state): covered by the scenario for a saved choice that holds no usable section; an empty stored list shows the default bar. [auto]
12. Taxonomy 2 (boundaries): N/A — the count limit of one to four sections belongs to `choose-phone-bottom-bar`; this story shows the fixed five-button default or the saved bar and has no limit of its own. [auto]
13. Taxonomy 3 (invalid input): a stored value that is not a list, or that names a section the panel does not have, is treated as unreadable or unusable and shows the default (Assumption 1 and the last scenario); this slice takes no typed input. [auto]
14. Taxonomy 4 (duplicates): N/A — a stored choice that repeats a section is a case of `choose-phone-bottom-bar`, whose save refuses duplicates; this story only falls back when nothing usable can be read. [auto]
15. Taxonomy 5 (state and lifecycle): a section the panel no longer has is dropped from a stored choice, and the default shows when none is left (last scenario); the read-once rule is Assumption 7. [auto]
16. Taxonomy 6 (persistence failure) is the subject of this story: the read-failure and save-failure scenarios above. [auto]
17. Taxonomy 7 (navigation and interruption): closing the picker after a failed save discards the picks and the message, and the stored choice stays as it was (Assumptions 3 and 4); reopening the picker starts from the saved bar. [auto]
18. Taxonomy 8 (offline and time): N/A — a lost connection is a failed read or save and behaves as the scenarios above show; queueing a save for later is out of scope and nothing here depends on the time or date. [auto]
19. Taxonomy 9 (presentation and scale): N/A — the default bar has five fixed buttons, the same as the layout `choose-phone-bottom-bar` shows at its largest, and the "not saved" message is one short line; no list grows. [auto]
20. Taxonomy 10 (multi-actor and permissions): N/A — only the signed-in owner reaches the panel and the picker; two tabs are Assumption 8. [human: intent §8]

## Out of Scope

- Automatic retry of a failed read or save
- A "reset to default" button
- Telling the owner why a read or save failed
- Offline queueing of a save made without a connection
- Warning the owner that a second browser changed the choice
- Any change to the desktop side menu, the public site or Publish

## Deferred

- Showing a notice when the default bar is shown because the choice could not be read, deferred until the owner finds the silent fall-back confusing
