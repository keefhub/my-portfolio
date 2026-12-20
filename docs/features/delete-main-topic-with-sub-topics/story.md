# Delete A Main Topic With Its Sub Topics

```gherkin
Feature: Delete a main topic together with its sub topics
  As the site owner
  I want deleting a main topic that holds sub topics to ask me first and say how many sub topics go with it
  So that I never lose sub topic notes I did not mean to delete

  Scenario: Owner confirms deleting a main topic that holds sub topics
    Given the owner is signed in and the Knowledge base shows the main topic "Networking" with 3 sub topics
    When the owner chooses "Delete" on "Networking"
    Then the owner should see a question that says 3 sub topics will be deleted with "Networking"
    When the owner confirms
    Then "Networking" and its 3 sub topics should no longer appear in the notes list
    And they should still be gone after the owner reloads the page

  Scenario: Owner cancels deleting a main topic that holds sub topics
    Given the Knowledge base shows the main topic "Networking" with 3 sub topics
    When the owner chooses "Delete" on "Networking"
    And the owner chooses "Cancel"
    Then "Networking" should still appear in the notes list
    And its 3 sub topics should still appear under it with their text unchanged

  Scenario: Owner deletes a single sub topic and its main topic stays
    Given the Knowledge base shows the main topic "Networking" with the sub topics "TCP" and "DNS"
    When the owner deletes "TCP" and confirms
    Then "TCP" should no longer appear in the notes list
    And "Networking" and "DNS" should still appear

  Scenario: Owner deletes a main topic that holds no sub topics
    Given the Knowledge base shows the main topic "Databases" with no sub topics
    When the owner chooses "Delete" on "Databases"
    Then the owner should see the usual delete question with no mention of sub topics

  Scenario: Another sub topic was added after the delete question was shown
    Given the owner has opened the delete question for "Networking", which says 3 sub topics will be deleted
    And a fourth sub topic has since been added under "Networking" in another tab
    When the owner confirms
    Then the owner should see a message that "Networking" changed and nothing was deleted
    And "Networking" and all 4 of its sub topics should still appear after the list refreshes

  Scenario: Deleting fails because the notes could not be reached
    Given the owner has opened the delete question for "Networking", which has 3 sub topics
    And the notes cannot be reached
    When the owner confirms
    Then the owner should see a message that the delete did not happen
    And "Networking" and its 3 sub topics should still appear in the notes list

  Scenario: Someone who is not the owner tries to delete a main topic
    Given a visitor is signed out, or signed in as another account
    When they try to delete a note
    Then the request should be refused as the notes routes refuse today
    And no note should be deleted
```

## Assumptions

1. The delete question reuses the existing confirm-and-cancel pattern of the notes list, with the count added to its text; with no sub topics the text is the one used today. [auto]
2. The count is read when the question opens; if the sub topics changed before the owner confirms, nothing is deleted, the owner is told, and the list reloads. This keeps "never deleted except by a confirmed action" true when two tabs are open. [auto]
3. The main topic and all its sub topics are deleted together or not at all. [auto]
4. Each deleted note leaves the same traces as a deleted note does today: its saved versions and its searchable parts go with it, so Ask no longer lists it as a source. [auto]
5. Deleting a sub topic on its own is the unchanged single-note delete and never touches its main topic or siblings. [auto]
6. The wording of the count is plain, "1 sub topic" or "N sub topics", and the question works at 375 pixels wide in both themes. [auto]
7. A restore of an older version never brings back a deleted sub topic; deleted notes are not recoverable, as today. [auto]
8. The delete is allowed for a main topic with up to the 50 sub topics the add slice permits, so the count is never above 50. [auto]
9. Nothing about the delete is published, and nothing is sent to the search or answer service. [human: intent §5]

## Out of Scope

- Keeping the sub topics by promoting them to main topics when their main topic is deleted
- Undoing a delete, or a bin for deleted notes
- Deleting several main topics at once
- Moving a sub topic out before deleting (the move slice covers that)
- Any change to the assistant's delete of a note (the assistant slice covers naming main topics)

## Deferred

- Showing the titles of the sub topics in the delete question, deferred until the owner asks; the count is what the intent requires
