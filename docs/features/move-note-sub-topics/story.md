# Move Note Sub Topics

```gherkin
Feature: Move a sub topic and keep sub topics on their main topic's course
  As the site owner
  I want to move a sub topic to another main topic, make it a main topic, and change a main topic's course for all its sub topics
  So that my notes stay tidy as a large topic is reorganised, with never more than two levels

  Scenario: Owner moves a sub topic under another main topic
    Given the Knowledge base has a main topic "Networking" in the course "CS101" with a sub topic "TCP"
    And it has a main topic "Databases" in the course "DB201"
    When the owner opens "TCP", chooses "Databases" as its main topic and saves
    Then the notes list should show "TCP" under "Databases" and no longer under "Networking"
    And "TCP" should show the course "DB201"
    And the title, text and saved versions of "TCP" should be unchanged

  Scenario: Owner makes a sub topic a main topic of its own
    Given the Knowledge base has a main topic "Networking" with a sub topic "TCP"
    When the owner opens "TCP", chooses no main topic and saves
    Then the notes list should show "TCP" as a main topic with no sub topics
    And "Networking" should no longer list "TCP"
    And "TCP" should keep the course it had

  Scenario: Changing a main topic's course changes it on its sub topics
    Given the main topic "Networking" in the course "CS101" has the sub topics "TCP" and "DNS"
    When the owner changes the course of "Networking" to "CS202" and saves
    Then "Networking", "TCP" and "DNS" should all show the course "CS202"

  Scenario: A main topic that holds sub topics cannot be placed under another main topic
    Given the main topic "Networking" holds the sub topic "TCP"
    And another main topic "Databases" exists
    When the owner opens "Networking"
    Then the main topic choice should be disabled
    And the owner should see "This topic holds sub topics, so it cannot be a sub topic itself. Move or delete them first."

  Scenario: A main topic that already holds 50 sub topics refuses another
    Given the main topic "Networking" holds 50 sub topics
    When the owner moves a sub topic of "Databases" under "Networking" and saves
    Then the owner should see "A main topic can hold at most 50 sub topics."
    And the sub topic should stay under "Databases"

  Scenario: A move that fails to save keeps the sub topic where it was
    Given the owner has chosen "Databases" as the main topic of "TCP" in the form
    When saving fails because the server cannot be reached
    Then the owner should see an error saying the note could not be saved
    And the form should still show "Databases" as typed
    And the notes list should still show "TCP" under its old main topic

  Scenario: Owner moves a sub topic under a main topic that was deleted in the meantime
    Given the owner has chosen "Databases" as the main topic of "TCP" in the form
    And "Databases" has since been deleted in another tab
    When the owner saves
    Then the owner should see "That main topic no longer exists. Choose another."
    And "TCP" should stay under its old main topic
```

## Assumptions

1. Moving is done only in the note's form by choosing a main topic or none; there is no drag and drop. [auto]
2. The main topic choice lists only main topics, so a sub topic can never be chosen as a main topic, and the server also refuses it with the same message as an unknown main topic. [auto]
3. A note cannot be made its own sub topic; it is not in its own choice list. [auto]
4. A sub topic moved under a main topic takes that main topic's course; one made a main topic keeps the course it had. [auto]
5. A main topic's course change and the course change of its sub topics are saved together, so a failure leaves all of them as they were. [auto]
6. A move changes neither a note's title nor its text, so its searchability, saved versions and place among answers' sources are untouched, and nothing about the main topic link is sent to any outside service. [auto]
7. Restoring an older saved version never moves a note; the link is not part of a version. [auto]
8. Sub topics under a main topic are ordered by title ignoring capitals. [auto]
9. The 50 sub topic limit counts the target's current sub topics, and a save that leaves a sub topic under its present main topic is never refused by it. [auto]
10. The notes routes stay owner-only as before; a signed-out or other-account request to move a note is refused like any notes request (covered with the add slice). [human: intent §5]
11. The two-tabs case is handled only for a deleted target; if two tabs both edit one note, the later save wins as it does for notes today. [auto]
12. The screens work at 375 pixels wide in both themes, with the reason text wrapping inside its container. [human: intent §5]

## Out of Scope

- Sub topics of sub topics
- Moving by drag and drop or reordering sub topics by hand
- Deleting a main topic that holds sub topics, and its confirmation
- Asking the Overview assistant to move a note or name a main topic
- Moving several sub topics at once

## Deferred

- Reordering sub topics by hand — deferred, intent §3 rules it out for now
- Bulk move of sub topics — deferred until the owner has enough notes to need it
