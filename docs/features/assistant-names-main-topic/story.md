# Assistant Names A Main Topic For A Note

```gherkin
Feature: Overview assistant adds or moves a note under a named main topic
  As the site owner
  I want to tell the Overview assistant which main topic a note belongs under
  So that I can file sub topics by chatting, and be asked when it cannot tell which main topic I mean

  Scenario: Owner asks for a new note under a named main topic and approves it
    Given the owner has a main topic "Networking" in the course "CCNA" with no sub topics
    And the owner has opened the Overview assistant
    When the owner types "Add a note on subnet masks under the Networking main topic"
    Then the assistant should show a proposal card for a new note that names "Networking" as its main topic
    And the card should show the course "CCNA"
    And nothing should be saved yet
    When the owner presses "Approve"
    Then the Knowledge base should list "Subnet masks" as a sub topic under "Networking" in the course "CCNA"

  Scenario: Owner names a main topic that matches no note and is asked which one
    Given the owner has main topics "Networking" and "Databases"
    When the owner types "Add a note on routing under the Netwerking main topic"
    Then the assistant should ask which main topic the owner means
    And the question should name "Networking" and "Databases"
    And the question should have no "Approve" button
    And nothing should be saved

  Scenario: Owner names a main topic that fits two main topics and is asked which one
    Given the owner has main topics "Networking basics" in the course "CCNA" and "Networking basics" in the course "Security"
    When the owner types "Add a note on ports under Networking basics"
    Then the assistant should ask which of the two main topics the owner means
    And the question should tell them apart by course
    When the owner replies "the Security one"
    Then the assistant should show a proposal card for the note under "Networking basics" in the course "Security"

  Scenario: Owner asks to move an existing note under another main topic
    Given the owner has a main topic "Networking" and a main topic "Databases"
    And the note "Indexes" is a sub topic of "Databases"
    When the owner types "Move the Indexes note under Networking"
    Then the assistant should show a proposal card with the old main topic "Databases" and the new main topic "Networking"
    And nothing should be saved yet
    When the owner presses "Approve"
    Then the Knowledge base should list "Indexes" under "Networking"

  Scenario: Owner asks to put a main topic that already holds sub topics under another main topic
    Given the main topic "Networking" holds 3 sub topics
    And the owner has a main topic "Databases"
    When the owner types "Put the Networking note under Databases"
    Then the assistant should show the proposal card marked with the reason "A main topic that holds sub topics cannot be placed under another main topic"
    And the card should have no usable "Approve" button
    And "Networking" should still be a main topic with 3 sub topics

  Scenario: The main topic is deleted after the proposal and before Approve
    Given the assistant has proposed a new note under the main topic "Networking"
    And the owner has since deleted "Networking" in the Knowledge base
    When the owner presses "Approve"
    Then the owner should see that the main topic no longer exists
    And the note should not be saved
    And the proposal card should stay so the owner can start again

  Scenario: Stored titles are never sent when a main topic is named
    Given the owner has main topics "Networking" and "Databases"
    When the owner types "Add a note on routing under Networking"
    Then the only wording sent to the answer service about the main topic should be what the owner typed
    And no stored note title, course or main topic link should be sent
```

## Assumptions

1. Only a main topic can be named as the parent; a title that matches only a sub topic counts as no match and gets the which-one question, so the assistant never nests a note two levels deep. [auto]
2. A main topic is found on the server by the same title match the assistant already uses for a note, including its position and distinguishing-word replies; three unresolved questions in a row ask for the full title, as today. [auto]
3. The which-one question lists the main topics of the named course when the owner named a course, else all main topics, and at most the 10 most recently changed. [auto]
4. A new note under a main topic takes that main topic's course; a course the owner typed that disagrees is shown on the card as the main topic's course, not guessed. [auto]
5. When no main topic is named, the assistant behaves exactly as it does today and the note is a main topic. [auto]
6. The move proposal on an existing note shows the old and new main topic; naming no main topic never changes a note's link, and the assistant cannot make a sub topic a main topic (the owner does that in the note form). [auto]
7. A proposal under a main topic that already holds 50 sub topics is shown marked and cannot be approved, the same as the limit of the notes form. [auto]
8. A refusal for a signed-out or other account, a failed save and an unavailable answer service behave as for any note proposal; the earlier reply and the nesting rules are the server's, so a direct request that nests two levels is refused by the notes route too. [auto]
9. Zero main topics: naming one gets the which-one question saying there is no main topic yet; no wording, date, time or offline dimension is added, and two tabs follow the existing last-save rule. [auto]
10. Cards fit 375 pixels in both themes and name the main topic in text, never by colour alone. [auto]
11. Ask, quizzes, flashcards and summaries are unchanged; nothing new about notes goes to DeepInfra or Anthropic (intent §5). [human: intent §5]

## Out of Scope

- Making a sub topic a main topic through the assistant.
- Creating a main topic and its sub topics in one instruction.
- Deleting a main topic with its sub topics through the assistant.
- Changing a main topic's course through the assistant.
- Any change to searching, answers, quizzes, flashcards or summaries.

## Deferred

None.
