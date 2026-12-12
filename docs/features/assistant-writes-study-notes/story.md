# Assistant Writes Study Notes

```gherkin
Feature: Create, change or delete a study note from the Overview chat
  As the site owner
  I want to type a plain instruction in the Overview chat and approve the study note it prepares
  So that I can add, reword or remove a note without opening the Knowledge base and filling a form

  Scenario: Owner asks for a new note and approves it
    Given the owner is signed in and the Overview chat is open
    When the owner types "add a note called Subnetting basics under course Networking: a /24 has 256 addresses, 254 of them usable"
    Then the chat should show a proposed new note with the title "Subnetting basics", the course "Networking" and the text "A /24 has 256 addresses, 254 of them usable"
    And nothing should be saved yet
    When the owner presses Approve
    Then the Knowledge base should list "Subnetting basics" under the course "Networking"
    And the note should open with exactly the proposed text
    And the proposed text should contain no emoji and nothing the instruction did not give

  Scenario: Owner rejects a proposed note
    Given the chat shows a proposed new note "Subnetting basics" under "Networking"
    When the owner presses Reject
    Then the Knowledge base should not list "Subnetting basics"
    And every existing note should be unchanged

  Scenario: Owner asks to change the text of a named note and approves it
    Given the Knowledge base holds a note "Subnetting basics" under "Networking"
    When the owner types "in Subnetting basics, add that a /30 has 4 addresses, 2 of them usable"
    Then the chat should show the note's old text and its new text side by side, with the title and course unchanged
    And the note should still hold its old text
    When the owner presses Approve
    Then the note should hold the new text
    And the note's earlier saves should include the old text

  Scenario: Approved note shows as not yet searchable when searching cannot be set up
    Given the search service is unavailable
    And the chat shows a proposed new note "Subnetting basics" under "Networking"
    When the owner presses Approve
    Then the note should be saved under "Networking"
    And the note should show "Not yet searchable"

  Scenario: Owner asks to delete a named note and confirms
    Given the Knowledge base holds a note "Subnetting basics" under "Networking"
    When the owner types "delete my note Subnetting basics"
    Then the chat should show "Subnetting basics" under "Networking" as the note to delete
    And the note should still be in the Knowledge base
    When the owner confirms the delete
    Then the Knowledge base should no longer list "Subnetting basics"

  Scenario: Owner cancels a proposed delete
    Given the chat shows "Subnetting basics" under "Networking" as the note to delete
    When the owner cancels
    Then the note "Subnetting basics" should still be in the Knowledge base, unchanged

  Scenario: Owner names a note that matches no note or more than one
    Given the Knowledge base holds two notes called "Week 3" under "Networking" and "Databases"
    When the owner types "change the text of Week 3 to cover joins"
    Then the chat should ask which note is meant, naming both courses
    And no proposal should be shown
    And every note should be unchanged
```

## Assumptions

1. A note is saved through the same save a typed note uses, so its title, course and text rules (title up to 200 characters, course up to 100, text up to 100,000, none left empty) apply, saved versions are kept, and searching is set up after the save as for a typed note. [auto]
2. A proposal that breaks those rules is never shown for approval; the chat says in plain words what is wrong instead. [auto]
3. When the instruction gives no course for a new note, the assistant asks for one in the chat and proposes nothing; it never invents a course. [auto]
4. The proposed text uses only what the instruction gives, in plain wording; it adds no summary, headings or extra facts the owner did not state. [human: intent §2.4]
5. A note is matched by its title, with the course when the owner names one. A title that matches no note or several notes gets a question in chat, never a guess. [auto]
6. Changing a note's course or title is an edit like any other: the card lists each changed field with old and new values, and a field the instruction does not mention keeps its stored value. [auto]
7. A note changed or created here is not published, is not part of Publish, and is on no public page; the assistant never presses Publish. [human: intent §2.4]
8. The assistant's note text is sent to Anthropic, and when a note is saved the normal searching set-up sends its title, text and heading paths to the search service, exactly as for a typed note; nothing else is sent anywhere. [human: intent §2.4]
9. The owner-only check, the failure message when the answer service is unavailable, and the rule that nothing changes unless Approve is pressed are those of the first assistant slice and apply here unchanged. [auto]
10. The chat is not stored; leaving the page clears it. [human: intent §8]
11. Taxonomy sweep. Empty and zero: an empty Knowledge base is handled by the new-note scenario, and an instruction with no title or no text gets a question in chat (assumptions 2 and 3). Boundaries: the title, course and text limits are the note's own (assumption 1), no new limit. Invalid input: assumption 2. Duplicates: a new note with the title and course of an existing note is allowed, as a typed note allows it, and the card says a note with that title already exists in that course; a title shared by several notes is the last scenario. State conflicts: a note deleted or changed in another tab before Approve is not overwritten; the card says the change could not be saved and nothing is changed. Persistence failure and an unavailable answer service: the first assistant slice settles the plain message and "nothing saved" (assumption 9); the same holds here. Navigation: a reload or leaving the page loses an unapproved proposal and saves nothing (assumption 10). Offline and time: N/A, no date or time is read or written for a note. Presentation: the card, including the side-by-side old and new text, is readable at 375 pixels wide, and a long note text scrolls inside the card. Multi-actor: only the owner, checked before anything is read or sent (assumption 9). [auto]

## Out of Scope

- Ask chats, quiz or flashcard sets and summaries; the assistant only writes notes.
- Restoring an earlier saved version of a note through the chat.
- Creating notes from an uploaded file, an image or a web page; text comes from the instruction only.
- Renaming a course across all its notes in one instruction.
- Publishing, or any change to a public page, feed or sitemap.

## Deferred

- Changing several notes with one instruction — deferred, each proposal covers one note so the owner can check the exact change.
- Creating a note from material the assistant reads in other notes — deferred, it would send more of the owner's text to Anthropic than the instruction implies.
