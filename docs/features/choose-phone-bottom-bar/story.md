# Choose Phone Bottom Bar

```gherkin
Feature: Choose the sections on the phone's bottom bar
  As the site owner
  I want to pick one to four sections and their order for the phone's bottom bar
  So that the sections I use most are one tap away on every device

  Scenario: Owner who has never chosen sees today's bar
    Given the owner is signed in to the admin panel on a phone
    And the owner has never saved a bottom bar choice
    When the owner looks at the bottom bar
    Then it should show Overview, Profile, Posts, Images and then "Menu"

  Scenario: Owner chooses three sections and their order
    Given the owner is signed in to the admin panel on a phone
    And the owner has opened "Menu"
    When the owner chooses "Customize bottom bar"
    And the owner picks Tasks, Subscriptions and Overview in that order
    And the owner chooses "Save"
    Then the bottom bar should show Tasks, Subscriptions, Overview and then "Menu"
    And the owner should see that the bar was saved

  Scenario: The saved choice follows the owner to another browser
    Given the owner has saved a bottom bar of Tasks, Subscriptions and Overview
    When the owner reloads the panel on the phone
    Then the bottom bar should show Tasks, Subscriptions, Overview and then "Menu"
    When the owner signs in to the panel in another browser
    Then the bottom bar there should show Tasks, Subscriptions, Overview and then "Menu"

  Scenario: Owner cannot save a bar with no sections
    Given the owner has opened "Customize bottom bar"
    And the owner has removed every section from the choice
    When the owner tries to save
    Then the owner should see "Choose at least 1 section for the bar"
    And the bottom bar should stay as it was

  Scenario: Owner cannot pick a fifth section
    Given the owner has opened "Customize bottom bar"
    And the owner has picked 4 sections
    When the owner looks at the other sections
    Then none of them should be offered for picking
    And the owner should see "The bar holds at most 4 sections"

  Scenario: Menu stays last and cannot be removed
    Given the owner has opened "Customize bottom bar"
    When the owner looks at what can be picked and removed
    Then "Menu" should not be one of the choices
    And after saving 1 section the bottom bar should show that section and then "Menu"

  Scenario: A section left off the bar is still reachable
    Given the owner has saved a bottom bar of Tasks only
    When the owner taps "Menu"
    Then the sheet should list every section, including Profile, Posts and Images
    And choosing "Posts" should open the Posts section

  Scenario: Only the signed-in owner can read or change the bar choice
    Given a request that carries no owner sign-in, or the sign-in of another Google account
    When it asks to read or to save a bottom bar choice
    Then it should be refused and no choice should be read or changed
    And the public home page and blog should show no bottom bar choice and no change
```

## Assumptions

1. The picker is a "Customize bottom bar" entry in the Menu sheet; the desktop side menu has no picker and does not change. [auto]
2. The picker lists every section of the panel. The owner adds a section to the choice, removes it, and moves it up or down; the order of the choice is the order on the bar. [auto]
3. A section already in the choice is not offered again, so a section cannot sit on the bar twice. [auto]
4. "Menu" is never stored or offered: the bar always shows it last. [human: intent §2.4]
5. The bar is 1 to 4 sections plus "Menu", and the choice is saved for the owner, the same on every device. [human: intent §2.4]
6. A save replaces the whole previous choice and the last save wins; there is one owner. [auto]
7. The new bar shows at once after a save, with no reload. [auto]
8. A saved section that the panel no longer has is dropped when the bar is shown; if none are left, today's bar shows. [auto]
9. The bar choice is kept in the panel only: it is not published, not tracked by Publish, not in global search and has no saved versions. [human: intent §5]
10. The owner is the one verified Google account the panel already allows, and the check runs before anything is read or stored. [human: intent §5]
11. At 375 pixels wide, four sections and "Menu" fit on the bar and the picker fits, with no sideways scroll, in the light and the dark theme. [auto]
12. The picker's controls have text names for a screen reader, and moving a section is possible with buttons, not only by dragging. [auto]
13. Empty state: with no saved choice the picker opens showing today's four sections as the choice. [auto]
14. Failure paths (a choice that cannot be read, a save that fails) belong to the next slice; here a successful read and save are assumed. [auto]
15. Invalid input: N/A — the picker offers only the panel's own sections, so the owner cannot type or pick an unknown section. A save that names a section the panel does not have, or names one twice, or more than 4, or none, is refused with the same "Choose at least 1 section for the bar" or "The bar holds at most 4 sections" wording where it applies, and the bar stays as it was. [auto]
16. State and lifecycle: N/A — there is one owner and the last save wins (Assumption 6). A section removed from the panel while the picker is open is handled as in Assumption 8 the next time the bar is shown; a second open tab keeps its old bar until it is reloaded. [auto]
17. Navigation and interruption: closing the picker, or leaving "Menu" without choosing "Save", discards the unsaved picks and the bar stays as it was; nothing is saved by picking alone. [auto]
18. Offline and time: N/A — the choice has no date or time; a save made without a connection is a failed save, which belongs to the next slice (Assumption 14). [auto]
19. No new dependency, setting or outside service is added for the bar choice; this is enforced by the repository's policy checks and is not something the owner can see in the app. [human: intent §5]

## Out of Scope

- What shows when the saved choice cannot be read, and what shows when a save fails (next slice, `bottom-bar-falls-back-safely`)
- The owner reordering, renaming or hiding sections or groups in the side menu or the Menu sheet (intent §3)
- More than four sections, or none, on the bar (intent §3)
- Customizing themes, icons or labels (intent §3)
- Any change to the public site, Publish, global search or the sections themselves

## Deferred

- Dragging a section to reorder it in the picker, deferred until the buttons prove too slow on a phone
