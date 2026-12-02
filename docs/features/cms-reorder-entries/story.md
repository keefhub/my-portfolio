# Reorder Entries In The Admin Panel

```gherkin
Feature: Reorder entries by dragging or with move controls
  As the site owner
  I want to put entries in order by dragging them, or with move controls on a keyboard or a phone
  So that the public site shows my work in the order I choose after I press Publish

  Scenario: Owner drags an entry to a new place in a list
    Given the owner is signed in and has opened the Projects list with entries "Alpha", "Beta" and "Gamma" in that order
    When the owner drags "Gamma" above "Alpha"
    Then the list should show "Gamma", "Alpha", "Beta" in that order
    And the owner should see "Order saved"
    And the list should still show that order after the owner reloads the panel

  Scenario: Owner moves an entry with the move controls
    Given the owner is signed in on a phone 375 pixels wide and has opened the Experience list with entries "First", "Second" and "Third" in that order
    When the owner chooses "Move up" on "Third" using a tap
    Then the list should show "First", "Third", "Second" in that order
    And the owner should see "Order saved"
    And the keyboard focus should stay on the moved entry's "Move up" control

  Scenario: Owner moves an entry with the keyboard alone
    Given the owner is signed in and has opened the Certifications list with entries "One", "Two" and "Three" in that order
    When the owner focuses "Move down" on "One" and presses Enter
    Then the list should show "Two", "One", "Three" in that order
    And the owner should see "Order saved"

  Scenario: The first entry cannot move up and the last cannot move down
    Given the owner is signed in and has opened the Tech stack list with entries "Frontend", "Backend" and "Tools"
    Then "Move up" on "Frontend" should be unavailable
    And "Move down" on "Tools" should be unavailable
    And the owner should be able to drag "Frontend" below "Tools"

  Scenario: Dropping an entry where it started saves nothing
    Given the owner is signed in and has opened the Projects list with entries "Alpha", "Beta" and "Gamma" in that order
    When the owner drags "Beta" and drops it back in its own place
    Then the list should show "Alpha", "Beta", "Gamma" in that order
    And the owner should not see "Order saved"

  Scenario: A reorder that cannot be saved puts the list back
    Given the owner is signed in and has opened the Projects list with entries "Alpha", "Beta" and "Gamma" in that order
    And the order cannot be saved because the database is unreachable
    When the owner drags "Gamma" above "Alpha"
    Then the owner should see "The entry could not be moved."
    And the list should show "Alpha", "Beta", "Gamma" in that order

  Scenario: A new order reaches the public site only after Publish
    Given the owner has moved "Gamma" above "Alpha" in the Projects list and saw "Order saved"
    And the owner has not pressed Publish
    Then a visitor to the landing page should still see the projects in the order "Alpha", "Beta", "Gamma"
    When the owner presses Publish
    Then a visitor to the landing page should see the projects in the order "Gamma", "Alpha", "Beta"
```

## Assumptions

1. Reordering applies to the four lists that already have an order: Experience, Projects, Certifications and Tech stack. [human: intent §6]
2. Posts are not reordered. The blog list is already ordered by post date on the public site, and the owner changes a post's place by changing its date. [auto]
3. The Profile and Images sections hold no ordered list and have no reorder control. [auto]
4. A drag or a move saves at once and writes only the entries whose place changed, as moves do today. No separate save step is needed. [auto]
5. A drag works with a mouse and with touch, and uses no new library. [human: intent §4]
6. The "Move up" and "Move down" controls stay in each list row on a desktop and in each card on a phone, so the keyboard and phone paths need no drag. [human: intent §6]
7. While one reorder is being saved, further moves wait until it finishes. The last finished move wins, as with other saves. [auto]
8. A reorder counts as a saved change that is not yet live, the same as an edit, until the owner presses Publish. [auto]
9. The drag handle and the move controls have visible focus, a text label for screen readers, and no meaning carried by colour alone. [auto]
10. Dragging does not make the page scroll sideways at 375 pixels wide. [human: intent §5]
11. Existing tests for Move up and Move down are updated to the new list layout and keep checking the same behaviour. [human: intent §4]
12. Opening the same list in two tabs and reordering in both is not handled specially. The last save wins. [human: intent §8]
13. Edge-case sweep. Empty and zero state: a list with no entries or one entry has nothing to move, so every move control is unavailable and no drag can start; the first and last entry rule is covered by its scenario. Boundaries: covered by the first and last entry scenario and the drop-in-place scenario. Invalid input: N/A, the owner picks a place by dragging or a control, and types nothing. Duplicates: N/A, entries are told apart by their place, and two entries with the same title move independently. Lifecycle: an entry deleted in another tab is an out-of-scope conflict (one owner), covered by assumption 12. Persistence failure: covered by the unreachable-database scenario. Navigation: moves save at once (assumption 4), so leaving the list loses nothing; a move in flight finishes under assumption 7. Offline and time: N/A, a reorder computes no date, and a lost connection behaves as an unreachable database. Presentation: covered by the 375 pixel scenario and assumptions 9 and 10. Multi-actor: N/A beyond assumption 12, one owner, and the move routes keep the owner-only check. [auto]

## Out of Scope

- Reordering posts, images or the profile
- Moving an entry to another section
- Selecting and moving several entries at once
- Sorting the list by a column, which would not change the saved order
- Any change to what visitors see for content whose order has not changed
- A history of past orders or an undo for a move

## Deferred

- Moving an entry to a typed position number, because up, down and drag cover the list sizes the owner has
- Edge scrolling while dragging in a very long list, because the lists hold a few dozen entries at most
