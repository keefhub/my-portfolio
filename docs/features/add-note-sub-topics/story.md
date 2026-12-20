# Add A Sub Topic Under A Main Topic

```gherkin
Feature: Add a sub topic under a main topic
  As the site owner writing study notes in the Knowledge base
  I want to add a note as a sub topic of an existing main topic
  So that a large topic is kept as one overview note with its detail split across sub topics

  Scenario: Owner adds a sub topic and the notes list shows it under its main topic
    Given the owner is signed in and has a note "Operating systems" for the course "CS2106"
    When the owner chooses "Add note"
    And the owner chooses the main topic "Operating systems"
    And the owner enters the title "Scheduling" and some text
    And the owner chooses "Save"
    Then the notes list should show "Scheduling" beneath "Operating systems"
    And "Operating systems" should still appear as a main topic

  Scenario: Owner opens a main topic and sees its sub topics, each with the main topic's course
    Given the main topic "Operating systems" for the course "CS2106" has the sub topics "Scheduling" and "Memory"
    When the owner opens "Operating systems"
    Then the owner should see "Memory" and "Scheduling" listed as its sub topics in that order
    And opening "Scheduling" should show its own title and text and the course "CS2106"

  Scenario: A sub topic takes its main topic's course
    Given the owner is adding a note under the main topic "Operating systems" for the course "CS2106"
    When the owner chooses that main topic
    Then the course should show "CS2106" and not be editable
    And the saved sub topic should appear in the notes list under the course "CS2106"

  Scenario: Notes saved before the change appear as main topics with no sub topics
    Given the owner had a note "Networks" with saved versions before sub topics existed
    When the owner opens the Knowledge base
    Then "Networks" should appear as a main topic with no sub topics
    And its title, course, text and saved versions should be unchanged

  Scenario: The main topic choice never offers a sub topic
    Given "Scheduling" is a sub topic of "Operating systems"
    When the owner opens the main topic choice on the add note form
    Then "Operating systems" should be offered
    And "Scheduling" should not be offered

  Scenario: A main topic that already holds 50 sub topics refuses another
    Given the main topic "Operating systems" holds 50 sub topics
    When the owner saves a new note under "Operating systems"
    Then the owner should see "A main topic can hold at most 50 sub topics"
    And the form should keep everything the owner typed
    And no note should be added

  Scenario: A failed save under a main topic keeps what the owner typed
    Given the owner has filled in a sub topic under "Operating systems"
    And the save fails
    When the owner chooses "Save"
    Then the owner should see a message that the note could not be saved
    And the title, text and chosen main topic should still be in the form

  Scenario: A question whose answer is in a sub topic is answered from it
    Given the sub topic "Scheduling" is searchable and holds the answer to a question
    When the owner asks that question in Ask
    Then the answer should be written from "Scheduling"
    And "Scheduling" should be listed as a source like any other note

  Scenario: Notes and sub topics stay private to the owner
    Given the sub topic "Scheduling" exists under "Operating systems"
    When a visitor who is signed out, or someone signed in as another account, tries to list, read or add notes
    Then they should be refused as before and see no note or sub topic
    And "Scheduling" should appear on no public page, feed or sitemap
    And "Scheduling" should not be part of Publish
```

## Assumptions

1. A sub topic is chosen by picking its main topic in the add and edit note form; there is no drag and drop. [auto]
2. A main topic holds at most 50 sub topics; the 51st is refused with "A main topic can hold at most 50 sub topics". [auto]
3. Sub topics are listed under their main topic ordered by title ignoring capitals; there is no manual order. [auto]
4. A sub topic's course is the main topic's course, shown read-only in the form and stored equal to it; the course filter and Ask read it as for any note. [auto]
5. The main topic choice lists only main topics of the notes saved, so a sub topic is never offered and a note is never nested more than one level; the server also refuses a parent that is itself a sub topic. [human: intent §5]
6. A main topic with no sub topics opens as a plain note and shows "No sub topics yet" in the sub topics area. [auto]
7. A sub topic is a note: it keeps its own saved versions, is set up for searching from its own title and text, and is sent nowhere the link to its main topic would be; nothing about the link goes to DeepInfra or Anthropic. [human: intent §5]
8. A restore of an older version never changes a note's main topic link. [auto]
9. Signed out or signed in as another account, the notes are refused as before; sub topics are on no public page, feed or sitemap and not in Publish. [human: intent §5]
10. The nested list and the main topic choice work at 375 pixels wide in both themes. [human: intent §5]
11. Two tabs saving under the same main topic are not coordinated; the last save wins, as for any note today. [auto]

## Out of Scope

- Moving a sub topic to another main topic or making it a main topic (slice move-note-sub-topics)
- Changing a main topic's course so that its sub topics follow (slice move-note-sub-topics)
- Refusing to place a main topic that holds sub topics under another (slice move-note-sub-topics)
- Deleting a main topic together with its sub topics (slice delete-main-topic-with-sub-topics)
- The Overview assistant naming a main topic (slice assistant-names-main-topic)
- Sub topics of sub topics, folders, or main topics without text
- Reordering sub topics by hand
- Any change to how notes are cut up for searching or how answers, quizzes, flashcards and summaries are written

## Deferred

- A collapsible list of sub topics in the notes list, deferred until the owner has enough sub topics to need it
- A bigger limit than 50 sub topics, deferred until a main topic nears it
