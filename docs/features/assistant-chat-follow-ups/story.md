# Assistant Chat Follow-Ups Adjust The Open Proposal

```gherkin
Feature: Reply in the Overview chat to adjust the open proposal
  As the site owner
  I want to reply in the chat to change the proposal the assistant just showed
  So that I can correct it in a few words before approving, without starting again or opening a form

  Scenario: Owner replies to a proposal and sees the same proposal updated
    Given the owner is signed in and has the Overview open
    And the chat shows a proposed task "Finish the SIT checks" with priority "Low"
    When the owner types "make it high priority" and sends it
    Then the chat should show the proposed task "Finish the SIT checks" with priority "High"
    And the earlier proposal should be marked as replaced and have no Approve or Reject button
    And the Tasks board should still not hold the task
    When the owner chooses "Approve" on the updated proposal
    Then the Tasks board should show "Finish the SIT checks" with priority "High"
    And the Tasks board should hold the task once

  Scenario: Owner replies after the proposal was approved or rejected
    Given the chat shows a proposed task "Finish the SIT checks" that the owner rejected
    When the owner types "make it high priority" and sends it
    Then the chat should treat the message as a new instruction
    And the rejected proposal should not change
    And the Tasks board should not hold "Finish the SIT checks"

  Scenario: Owner rejects or leaves in the middle of a conversation
    Given the chat shows a proposed task "Finish the SIT checks" that was updated by one reply
    When the owner chooses "Reject"
    Then the Tasks board should not hold "Finish the SIT checks"
    And every other task should be unchanged
    When the owner reloads the page
    Then the chat should be empty
    And the Tasks board should not hold "Finish the SIT checks"

  Scenario: The answer service is unavailable for a reply
    Given the chat shows a proposed task "Finish the SIT checks" with priority "Low"
    And the answer service cannot be reached
    When the owner types "make it high priority" and sends it
    Then the chat should say the assistant is not available right now and nothing was changed
    And the owner's reply should still be in the chat
    And the proposal should still show priority "Low" with its Approve and Reject buttons
    And the Tasks board should be unchanged

  Scenario: A reply makes the proposal break a rule
    Given the chat shows a proposed task "Finish the SIT checks" with points "3"
    When the owner types "make it 5000 points" and sends it
    Then the chat should say that points must be a whole number from 0 to 999
    And the proposal should still show points "3" with its Approve and Reject buttons
    And the Tasks board should be unchanged

  Scenario: The service receives only the chat's earlier turns for a reply
    Given the chat shows a proposed task "Finish the SIT checks" after one instruction
    And the board holds a task with a description, notes and checklist items
    When the owner types "make it high priority" and sends it
    Then the request to the answer service should carry the owner's two messages and the open proposal
    And the request should carry no task description, note, checklist item or time entry
    And nothing of the chat should be stored or logged

  Scenario: Someone who is not the owner sends a reply
    Given a visitor is signed out, or signed in with a Google account that is not the owner's
    When the visitor sends a reply with earlier turns to the assistant
    Then the request should be refused
    And nothing should be read or sent to any outside service
```

## Assumptions

1. Only the one open proposal can be adjusted: the latest proposal that has been neither approved, rejected nor replaced. A message sent when none is open is a new instruction, as today. [auto]
2. The browser sends the earlier turns of the open chat (the owner's messages, the assistant's replies and the open proposal) with each message; the server keeps nothing between messages, and the chat is lost on reload or when the page closes. [human: intent §2.4, §5]
3. An updated proposal replaces the open one on screen; the replaced card keeps its text, loses its buttons, and is marked as replaced, so only the latest proposal can be approved. Approve saves exactly the proposal on screen, once. [auto]
4. A follow-up changes the same entry and the same section as the open proposal; asking for another section or entry in a reply is a new instruction and starts a new proposal. [auto]
5. A reply that breaks a section rule, or that the answer service cannot turn into a proposal, leaves the open proposal as it was and shows a plain message; the owner can reword and send again. [auto]
6. Earlier turns sent are limited to the 10 most recent of the open chat, so a long conversation cannot grow the request without bound. [auto]
7. A delete proposal still needs its separate confirmation; a reply cannot approve, confirm or save anything, so no entry changes until the owner presses Approve on the proposal on screen. [human: intent §5]
8. Which fields the assistant fills in by itself, the question turn and the "Suggested" mark belong to later slices; here a reply changes only what the owner's words say. [auto]
9. Sweep of the ten edge-case categories: empty state (a reply with no open proposal is a new instruction, 2); boundaries (the 10-turn limit, 6); invalid input (a rule-breaking reply, scenario 5); duplicates (one Approve saves one entry, 1); lifecycle (a reply after approve or reject, 2); persistence failure (the service is down, 4; a failed save keeps the proposal on screen as for any proposal); navigation (reload empties the chat, 3); offline gives the same message as an unreachable service; presentation (the replaced card and the updated card fit at 375 px with no sideways scroll, as the rest of the panel); multi-actor (owner-only refusal, 7; a second tab changing the board does not alter the open proposal, as for any proposal). Time is N/A because a reply that names a day is resolved on the server as before. [auto]
10. Only Anthropic receives the earlier turns; they are not sent to the search service and not stored in any table or log. [human: intent §4, §5]
11. Standing documents that say each assistant message is handled alone, and what is sent to Anthropic, are amended by this slice's build. [human: intent §4]

## Out of Scope

- Filling in fields the owner left out, and marking them as suggested
- The assistant asking a question when the instruction is ambiguous
- Editing fields directly on the proposal card
- Storing, listing or resuming past assistant chats
- Adjusting more than one proposal at once, or an older proposal
- Sending Anthropic the content of any section or the task summary
- Publishing, images, Ask chats, usage counts, reminders and sign-in settings

## Deferred

- Suggested values and the "Suggested" mark, in `assistant-suggests-task-fields` and the slices after it
- The assistant's question turn, in `assistant-asks-when-unsure`
- Saving a chat across a reload, deferred because the owner ruled that the chat is never stored
