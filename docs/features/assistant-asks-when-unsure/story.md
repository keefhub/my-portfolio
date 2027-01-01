# Assistant Asks One Short Question When Unsure

```gherkin
Feature: The Overview assistant asks one short question when the instruction is ambiguous
  As the site owner
  I want the assistant to ask me which entry or section I mean instead of guessing
  So that a change is never proposed for the wrong entry

  Scenario: Owner names an entry that matches two entries and is asked which one
    Given the Certifications list holds "AWS Cloud Practitioner" and "AWS Solutions Architect"
    When the owner types "change the AWS certification to expire in 2028" in the assistant chat
    Then the chat should show one short question asking which certification the owner means
    And the question should name "AWS Cloud Practitioner" and "AWS Solutions Architect"
    And the chat should show no proposal and no Approve button
    And the Certifications list should be unchanged

  Scenario: Owner's reply picks one of the two entries
    Given the assistant has asked whether the owner means "AWS Cloud Practitioner" or "AWS Solutions Architect"
    When the owner replies "the second one"
    Then the chat should show a proposal to change "AWS Solutions Architect"
    And the proposal should show the old and the new value of each changed field
    And the Certifications list should be unchanged until the owner presses Approve

  Scenario: Owner asks to delete an entry that matches two entries and is asked which one
    Given the Projects list holds "Portfolio site" and "Portfolio site redesign"
    When the owner types "delete the portfolio project" in the assistant chat
    Then the chat should show one short question asking which project the owner means
    And the chat should show no delete proposal
    And the Projects list should be unchanged

  Scenario: Owner's instruction fits more than one section and is asked which section
    Given the owner has a task board and a Subscriptions list
    When the owner types "add Netflix" in the assistant chat
    Then the chat should show one short question asking whether the owner means a task or a subscription
    And the chat should show no proposal
    And the task board and the Subscriptions list should be unchanged

  Scenario: The which-one question sends no entry title to the answer service
    Given the Certifications list holds "AWS Cloud Practitioner" and "AWS Solutions Architect"
    When the owner types "change the AWS certification to expire in 2028" in the assistant chat
    Then the chat should show one short question naming "AWS Cloud Practitioner" and "AWS Solutions Architect"
    And the request sent to the answer service should hold only the owner's messages and the earlier turns of the open chat
    And the request sent to the answer service should contain neither "AWS Cloud Practitioner" nor "AWS Solutions Architect"

  Scenario: Owner's reply to a question does not settle it and the assistant asks again
    Given the assistant has asked whether the owner means "AWS Cloud Practitioner" or "AWS Solutions Architect"
    When the owner replies "whichever"
    Then the chat should show one short question again, naming the same two certifications
    And the chat should show no proposal
    And the Certifications list should be unchanged

  Scenario: The answer service is unavailable while the assistant would ask a question
    Given the answer service cannot be reached
    When the owner types "change the AWS certification to expire in 2028" in the assistant chat
    Then the chat should show a plain message that the assistant is not available right now
    And the chat should show no question and no proposal
    And the Certifications list should be unchanged

  Scenario: Owner leaves the page while a question is waiting for a reply
    Given the assistant has asked whether the owner means "AWS Cloud Practitioner" or "AWS Solutions Architect"
    When the owner reloads the page
    Then the assistant chat should be empty
    And the Certifications list should be unchanged
```

## Assumptions

1. A question turn is a reply with no proposal. It has no Approve, no Reject and no delete confirmation, so nothing can be saved from it. [auto]
2. The assistant asks only for two reasons: the instruction fits more than one entry of the named section, or it fits more than one section. A missing fact that a save needs (a subscription's price, for instance) is the business of the section slices that follow this one, which reuse the same question turn. [auto]
3. An entry named exactly, ignoring capitals, is the one meant, and the assistant does not ask even when other titles contain the same words. Only a name that fits two or more entries and none of them exactly makes it ask. [auto]
4. The assistant asks one question at a time and keeps it short, naming each candidate by its own title or section name as the panel shows them. With more than five candidates it names the first five and asks the owner to be more specific. [auto]
5. The owner's reply is sent with the earlier turns of the open chat, as the follow-up slice does. The reply may be a title, a position ("the second one") or a distinguishing word, and the server resolves it against the candidates it read for the first question. [auto]
6. A reply that picks none of the candidates, or a reply that is unclear, gets the same question again, up to 3 times in a row. After the third the chat says it could not tell which one was meant and asks the owner to type the full title. No proposal is made on a guess. [auto]
7. A reply that names an entry that matches no candidate and no entry at all gets the existing plain "could not find" message of the section, not a new question. [auto]
8. A question is shown for add instructions too when the instruction fits two sections. An add instruction that names its section never asks about the entry. [auto]
9. The question is written by the answer service from the owner's messages. The titles of entries that the server reads to find the candidates stay on the server and are not sent to Anthropic; the question text shown to the owner is built on the server from those titles. Only the owner's messages and the earlier turns of the open chat are sent, as the intent allows. [human: intent §5]
10. The chat is kept only in the open page. A question and its reply are never stored or logged, and a reload or closing the page empties the chat. [human: intent §5]
11. The assistant route stays owner-only and refuses a signed-out or non-owner request before anything is read or sent, for a reply to a question as for any message. [human: intent §5]
12. A delete named ambiguously is asked about first; once the owner picks, the delete proposal still needs Approve and then its separate confirmation. [human: intent §5]
13. When the answer service is unavailable or answers badly, nothing is saved and the owner sees a plain message, even in the middle of a question. [human: intent §5]
14. Taxonomy sweep. Empty and zero state: no entry matches, which is the section's existing "could not find" message, not a question; N/A for a new question state. Boundaries: more than five candidates, covered by assumption 4. Invalid input: unclear replies, scenario 5 and assumption 6; an empty reply is refused by the chat as today. Duplicates: two entries with the same title are asked about by position or another field the panel shows; two identical questions in a row are not possible because the second is asked only after a reply. State and lifecycle: an entry removed between the question and the reply is read again on the reply, so a removed candidate is not proposed. Persistence failure: the unavailable scenario; nothing is stored by the question. Navigation: the reload scenario; double-pressing send while a reply is awaited is ignored as in the chat today. Offline and time: N/A, the question has no date. Presentation: the question is one chat line that wraps on a 375 px screen and is read out by the chat's existing live region. Multi-actor: N/A, one owner; a second tab has its own empty chat. [auto]

## Out of Scope

- Asking for a missing fact such as a price, link or date — each section's own suggestion slice decides what to ask for
- Suggesting values for fields the owner left out
- Choosing among candidates by buttons or a menu in the chat; the owner replies in words
- Asking several questions at once, or proposing several changes from one instruction
- Storing or listing past chats
- Publishing, images and anything outside the nine sections the assistant covers

## Deferred

- Asking which of two sprints, columns or tags the owner means — deferred until a section slice needs it
- Remembering the owner's earlier choices to skip a later question — deferred, it would need stored chat
