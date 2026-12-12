# Assistant Adds A Task From A Chat Instruction

```gherkin
Feature: Add a task from a chat instruction in the Overview
  As the site owner
  I want to type one plain sentence in the Overview chat and approve the task it proposes
  So that a task with all its fields is on my board without filling in a form

  Scenario: Owner adds a task with every field from one instruction and approves it
    Given the owner is signed in and has the Overview open
    And the board has a tag "infra"
    When the owner types "add a task to finish the SIT checks due 2026-12-18, high priority, 3 points, tag infra" and sends it
    Then the chat should show a proposed task titled "Finish the SIT checks"
    And the proposal should show due date "18 Dec 2026", priority "High", points "3" and tag "infra"
    And the proposal should contain no emoji and no wording the instruction did not imply
    And the Tasks board should still not hold the task
    When the owner chooses "Approve"
    Then the chat should say the task was added
    And the Tasks board should show "Finish the SIT checks" in the first column with exactly those values

  Scenario: Owner names a weekday and the proposal shows the full date
    Given the owner is signed in and has the Overview open
    And today in Singapore is Friday 11 December 2026
    When the owner types "add a task to book the venue by Friday" and sends it
    Then the proposal should show due date "18 Dec 2026"
    And the proposal should show no priority, no points and no tags

  Scenario: Owner rejects a proposed task
    Given the chat shows a proposed task "Finish the SIT checks"
    When the owner chooses "Reject"
    Then the proposal should be marked as rejected
    And the Tasks board should not hold "Finish the SIT checks"
    And every other task should be unchanged

  Scenario: Owner asks for something the assistant does not do
    Given the owner is signed in and has the Overview open
    When the owner types "publish the site" and sends it
    Then the chat should say the assistant cannot do that
    And no proposal should be shown
    And nothing should be published

  Scenario: The answer service is unavailable
    Given the owner is signed in and has the Overview open
    And the answer service cannot be reached
    When the owner types "add a task to finish the SIT checks" and sends it
    Then the chat should say the assistant is not available right now and nothing was changed
    And the owner's instruction should still be in the chat
    And the Tasks board should be unchanged

  Scenario: The proposal breaks a task rule and is not shown
    Given the owner is signed in and has the Overview open
    When the owner types "add a task to finish the SIT checks, 5000 points" and sends it
    Then the chat should say that points must be a whole number from 0 to 999
    And no proposal should be shown
    And the Tasks board should be unchanged

  Scenario: Saving fails after the owner approves
    Given the chat shows a proposed task "Finish the SIT checks"
    And the task cannot be saved right now
    When the owner chooses "Approve"
    Then the chat should say the task was not saved
    And the proposal should stay on screen so the owner can try again
    And the Tasks board should not hold "Finish the SIT checks"

  Scenario: Owner adds a task with a description and checklist items
    Given the owner is signed in and has the Overview open
    When the owner types "add a task to move the blog, description: check feeds after the move, checklist: export posts, update links" and sends it
    Then the proposal should show the description "Check feeds after the move"
    And the proposal should show the checklist items "Export posts" and "Update links", both unticked
    When the owner chooses "Approve"
    Then the Tasks board should show the task with that description and those two unticked items

  Scenario Outline: Owner asks to change an area the assistant does not touch
    Given the owner is signed in and has the Overview open
    When the owner types "<instruction>" and sends it
    Then the chat should say the assistant cannot do that
    And no proposal should be shown
    And nothing should be changed

    Examples:
      | instruction                          |
      | replace the profile photo            |
      | delete my last Ask chat              |
      | reset the usage counts               |
      | turn off the task reminders          |
      | change the sign-in settings          |

  Scenario: No public page or reply carries the assistant or its key
    Given a visitor who is not signed in
    When the visitor loads the home page, the blog, a post, the feeds and the sitemap
    Then nothing of the assistant should be sent to the visitor
    And no part of the service key should appear in any of them
    Given the owner is signed in and has the Overview open
    When the owner sends any instruction
    Then no reply, page or message shown should contain the service key

  Scenario: Someone who is not the owner uses the assistant
    Given a visitor is signed out, or signed in with a Google account that is not the owner's
    When the visitor sends an instruction to the assistant
    Then the request should be refused
    And nothing should be read or sent to any outside service
```

## Assumptions

1. The chat lives in the open page and is lost on reload; nothing about it is stored. [auto]
2. The assistant is the Claude Sonnet 5.5 model of Anthropic's Claude API; only the instruction and the board's column and tag names are sent, and Anthropic is the only outside service. [human: intent §4]
3. Approving saves through the Tasks section's normal save, so its validation, saved versions and ordering apply unchanged; the assistant itself writes nothing. [human: intent §5]
4. A new task goes in the first column of the board, as a task added by hand does. [auto]
5. A field the instruction does not imply (due date, priority, points, tags, description, checklist) is left empty or at the form's default; nothing is invented. [human: intent §2.4]
6. A weekday or a relative day such as "Friday" is the next such day counted from today in Singapore, shown as a full date before Approve; "Friday" said on a Friday means the following Friday. [auto]
7. A tag the instruction names that the board lacks is shown in the proposal as a new tag and is created only on Approve. [auto]
8. The Send button is disabled while the instruction is empty or only spaces, so an empty instruction is never sent. [auto]
9. A proposal that fails the task rules (title 1 to 200 characters, points a whole number from 0 to 999, a real calendar date, a known priority) is replaced by a plain message naming the rule; the owner can reword and send again. [auto]
10. Approve and Reject buttons turn off after the first press, so a double tap saves one task and a second Approve on the same proposal is not possible. [auto]
11. Instructions are one proposal per message; an instruction asking for several tasks gets the first only and the message says so. [auto]
12. Another tab changing the board does not alter an open proposal; Approve adds the task to whatever the board holds then. [auto]
13. The assistant never calls Publish and no public page, feed or sitemap changes; no public page loads the assistant. [human: intent §5]
14. Editing or deleting a task, and every other section, belong to the later slices; here the assistant answers that it cannot do them yet. [auto]
15. Sweep of the ten edge-case categories: duplicates (a second task with the same title is allowed, as by hand; double Approve is blocked, 10); empty state (an empty board still has its first column, 4; an empty instruction cannot be sent, 8); presentation (the chat, proposal and buttons fit at 375 px with no sideways scroll, as the rest of the panel); time (relative days use Singapore days, 6; a slow reply shows a waiting line and nothing is saved until Approve); permissions, service failure, validation and concurrency are the scenarios and assumptions 9 and 12; offline gives the same message as an unreachable service; data volume N/A because one task is proposed at a time (11). [auto]
16. Description and checklist items the instruction implies are part of the proposal and saved on Approve. Sprint, links and repeats are not set from the chat in this slice; this narrows the intent's "every task field" and is left open for the owner's ruling, not decided here. [auto]
17. Standing documents (the model note and the rule that task text goes to Anthropic only for Ask) are amended by this slice's build, as the decomposition records. [auto]

## Out of Scope

- Editing or deleting an existing task from the chat
- Certifications, the other lists, the profile, blog posts and study notes
- Publishing, images, Ask chats, usage counts, reminders and sign-in settings
- Acting without Approve, on a schedule or on its own initiative
- Saving the chat, or a history of past instructions
- A chatbot for visitors
- Changing the model Ask uses

## Deferred

- Editing and deleting tasks from the chat, in `assistant-edits-and-deletes-tasks`
- Adding several tasks from one instruction, deferred until the single-task flow has been used
- Setting a sprint, links or repeats from the chat; an open narrowing of the intent's "every task field" for the owner to rule on
