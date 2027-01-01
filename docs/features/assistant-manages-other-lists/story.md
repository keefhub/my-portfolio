# Manage Experience, Projects And Tech Stack From The Chat

```gherkin
Feature: Add, change or delete experience, project and tech stack entries from the Overview chat
  As the site owner
  I want to type a plain instruction for an Experience entry, a project or a tech stack category and approve the change I am shown
  So that routine edits to these three lists take one sentence instead of a form

  Scenario: Owner adds an experience entry and approves it
    Given the owner is signed in and the Overview chat is open
    When the owner types "add a job: Cloud Engineer at Acme Pte Ltd, March 2024 to now, I run the CI pipeline and cut deploy time"
    Then the owner should see a proposed Experience entry with the title "Cloud Engineer", the company "Acme Pte Ltd", the start month March 2024 and the current job box ticked
    And the proposal should name each field it fills
    When the owner presses "Approve"
    Then the Experience list in the panel should hold the entry with exactly those values
    And the public site should not show the entry until the owner presses Publish

  Scenario: Owner adds a project and fields the instruction does not give stay empty
    Given the owner is signed in and the Overview chat is open
    When the owner types "add a project called Greenhouse Monitor, a Raspberry Pi that logs soil moisture, tech Python and SQLite"
    Then the owner should see a proposed project with the title "Greenhouse Monitor", a short description, and the tech names "Python" and "SQLite"
    And the GitHub link and the demo link should be shown as empty
    When the owner presses "Approve"
    Then the Projects list should hold the project with the GitHub link and the demo link empty

  Scenario: Owner adds a tool to an existing tech stack category and sees old and new
    Given the Tech stack has a category "Cloud" with the tools "AWS" and "Docker"
    When the owner types "add Terraform to my Cloud tools"
    Then the owner should see the category "Cloud" with its tools before as "AWS, Docker" and after as "AWS, Docker, Terraform"
    When the owner presses "Approve"
    Then the category "Cloud" should hold "AWS", "Docker" and "Terraform"
    And a saved version of the category as it was before should exist

  Scenario: Owner changes a project description and a saved version of the old text is kept
    Given the Projects list has a project "Greenhouse Monitor" with a description
    When the owner types "reword the Greenhouse Monitor description to say it also sends a text alert when soil is dry"
    Then the owner should see the old description and the new description side by side
    And the new description should add only the text alert and no other facts
    When the owner presses "Approve"
    Then the project should hold the new description
    And a saved version holding the old description should exist

  Scenario: Owner deletes a named experience entry only after confirming it
    Given the Experience list has an entry "Cloud Engineer" at "Acme Pte Ltd"
    When the owner types "delete my Acme job"
    Then the owner should see the entry "Cloud Engineer" at "Acme Pte Ltd" named as the one to be deleted
    And the entry should still be in the Experience list
    When the owner confirms the delete
    Then the entry should be gone from the Experience list

  Scenario: Owner rejects a proposal and cancels a delete and nothing changes
    Given the owner has been shown a proposed new experience entry
    When the owner presses "Reject"
    Then no Experience entry should be added
    Given the owner has been shown a proposal to delete the project "Greenhouse Monitor"
    When the owner cancels the delete
    Then the project "Greenhouse Monitor" should still be in the Projects list unchanged

  Scenario: Instruction matches more than one entry so the assistant asks which
    Given the Projects list has two projects whose titles contain "Monitor"
    When the owner types "delete the Monitor project"
    Then the chat should list both projects by title and ask which one is meant
    And no proposal should be shown
    And no project should be deleted
```

## Assumptions

1. The three sections reuse the chat, the proposal card, Approve, Reject and the delete confirmation, the failure messages and the owner-only route that `assistant-adds-task` carries; this story adds only the fields and rules of Experience, Projects and Tech stack. [auto]
2. A tech stack category is one entry holding its tools, so adding a tool is an edit of the category, shown as the tool list before and after. A new category is created the same way as a new entry. [auto]
3. A tool added to a category gets no icon, because the instruction gives none and the assistant never picks from the image library. [auto]
4. Experience months and the current-job box follow the panel's own rules (a start month, an end month or "current"); a start month later than the end month is refused by the existing save and the owner sees that message with nothing saved. [auto]
5. Fields the instruction does not imply are left empty, never invented; an experience entry's detail bullets are filled only from what the owner said. [auto]
6. A new entry is added last in its list, as the panel's own add does, and the assistant never reorders a list. [auto]
7. An approved save goes through the existing save of that section, so its rules, its saved versions and its Not live tracking apply unchanged; the public site changes only when the owner presses Publish. [human: intent §2.4, §5]
8. A name that matches no entry gets a plain message in the chat that no such entry exists, and no proposal. A name that matches several is never guessed. [auto]
9. If the entry changed in the panel between the proposal and Approve, the save for an edit is refused and the owner is told to ask again; nothing is overwritten silently. [auto]
10. Pressing Approve twice quickly saves one entry, not two, because the button is disabled once pressed. [auto]
11. The proposal shows long text wrapped and every screen works at 375 pixels wide with no sideways scrolling, as every panel screen does (OVERVIEW §2 item 9). [human: intent §2.3]
12. Proposed text contains no emoji and nothing beyond what the instruction gives. [human: intent §2.4]
13. Two tabs: the existing saves decide, as they do for the forms; the chat adds no new conflict rule. [auto]

14. Taxonomy sweep. Empty and zero: an empty list is handled by the add scenarios, and a name that matches nothing gets the plain "no such entry" message (assumption 8). Boundaries: field lengths and month rules are the sections' own, no new limit (assumption 4). Invalid input: a refused save shows the section's message with nothing saved (assumption 4). Duplicates: adding an entry or tool whose name is already in the list is allowed, as the sections allow it, and the card shows the existing entry so the owner sees it; no new rule. State conflicts: a changed entry is refused (assumption 9), an entry deleted in another tab before confirming gives the section's own "not found" answer and the card says the change could not be saved, and two tabs follow assumption 13. Persistence failure and an unavailable answer service: slice `assistant-adds-task` settles the plain message and "nothing saved"; the same holds here. Navigation: the chat lives in the open page, so a reload loses an unapproved proposal and saves nothing. Offline and time: N/A, no date or time is read or written except an experience entry's months, which follow the panel's rules. Presentation: assumption 11. Multi-actor: only the owner, checked before anything is read or sent, as slice `assistant-adds-task` builds. [auto]
15. Deleting is confirmed with the words "confirm the delete" and "cancel the delete", the same wording as the task and certification stories; the proposal buttons stay "Approve" and "Reject". [auto]

## Out of Scope

- Reordering entries or tools, and picking icons for tools
- Creating, changing or deleting several entries from one instruction
- Certifications, tasks, the profile, blog posts and study notes (their own slices)
- Publishing, and anything that changes the public site directly
- Storing the chat or the proposals

## Deferred

- Several entries from one instruction, deferred until the single-entry flow has been used
- Choosing a tool's icon from the image library, deferred because it needs the picker in the chat
