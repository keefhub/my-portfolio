# Assistant Suggests Task Fields

```gherkin
Feature: The assistant suggests the task fields the owner left out
  As the site owner
  I want the Overview assistant to fill in the task details I did not type, and show which ones it suggested
  So that one short sentence gives a complete task I can approve without opening the Tasks form

  Scenario: Owner adds a task with one short sentence and gets suggested details
    Given the owner is signed in and the board has tags "admin" and "infra"
    And the board has earlier tasks the assistant can learn the owner's habits from
    When the owner types "add a task to renew the domain" in the assistant chat and presses "Send"
    Then the owner should see a proposed task titled "Renew the domain"
    And the proposal should show a description, a priority, points and checklist items, each marked "Suggested"
    And the proposal should show the tag "admin" or "infra" only if it fits, marked "Suggested"
    And the Tasks board should not hold the task yet
    When the owner presses "Approve"
    Then the Tasks board should show "Renew the domain" with those description, priority, points, checklist items and tags

  Scenario: Values the owner typed are not marked as suggested
    Given the owner is signed in
    When the owner types "add a task to renew the domain, high priority, 3 points" and presses "Send"
    Then the proposal should show priority "High" and points "3" without the mark "Suggested"
    And the proposal should show the other details it filled in marked "Suggested"

  Scenario: Owner replies to change a suggested task before approving it
    Given the owner has a proposal for "Renew the domain" with a priority and a checklist marked "Suggested"
    When the owner replies "make it urgent and drop the checklist"
    Then the proposal should show priority "Urgent" and no checklist
    And the Tasks board should not hold the task yet

  Scenario: Suggested tags are only tags the board already has
    Given the board has tags "admin" and "infra" and no tag "domains"
    When the owner types "add a task to renew the domain" and the assistant would suggest a tag "domains"
    Then the proposal should not show the tag "domains"
    And approving the task should not create a tag "domains"

  Scenario: A board with no tags and no tasks still gets a suggested task
    Given the board has no tasks and no tags
    When the owner types "add a task to renew the domain" and presses "Send"
    Then the proposal should show suggested details marked "Suggested"
    And the proposal should show no tags

  Scenario: Suggested due date is a real date marked as suggested
    Given today is Friday 11 December 2026 in Singapore
    When the owner types "add a task to renew the domain" and the assistant suggests a due day
    Then the proposal should show the due date as a calendar date such as "18 Dec 2026" marked "Suggested"
    And a due date the owner typed, such as "by Friday", should be shown without the mark

  Scenario: Only a short summary of recent tasks leaves the site
    Given the board has 35 tasks, each with a description, notes, checklist items, time entries and links
    And the board has columns and sprints
    When the owner types "add a task to renew the domain" and presses "Send"
    Then the request to the answer service should carry at most 30 tasks, each as a title, priority, points and tags
    And it should carry the board's column names and sprint names
    And it should carry no task description, note, checklist item, time entry or link

  Scenario: Signed-out and non-owner requests are refused before anything is sent
    Given a visitor who is signed out, or signed in as someone who is not the owner
    When the visitor sends an instruction to the assistant
    Then the visitor should be refused
    And no task should be read and nothing should be sent to the answer service

  Scenario: Answer service is unavailable
    Given the answer service is unavailable
    When the owner types "add a task to renew the domain" and presses "Send"
    Then the owner should see a plain message that the assistant could not prepare a proposal
    And the Tasks board should hold no new task and no new tag
```

## Assumptions

1. Judgement fields of a task are the description, priority, points, tags, checklist items and due date. The title comes from the owner's words. [auto]
2. A value counts as typed when the owner's instruction or a later chat reply states it; every other value on the proposal carries the mark "Suggested". A value the owner changes by reply stops being marked. [human: intent §5]
3. The mark is one shared part of the proposal card, built here and reused by the later suggestion slices. [auto]
4. A suggestion the Tasks form cannot hold (points outside 0 to 999, a description over its limit, a checklist item over 200 characters) is shown marked and cannot be approved, as a typed value is today. [auto]
5. A suggested tag the board lacks is dropped from the proposal. The owner can still type a new tag name, which stays shown as new and is created only on Approve, as before. [human: intent §5]
6. A suggested due date is given by the model as a weekday or a relative day and turned into a calendar date on the server, never worked out by the model. [human: intent §8]
7. The task summary holds the 30 most recently changed tasks, each as title, priority, points and tag names, plus the column names and sprint names. With fewer than 30 tasks all are sent. [auto]
8. A change instruction for a task keeps every field it does not name at its current value, so there is nothing left out to suggest. Suggestions apply to adding a task. This does not narrow intent §1, because a change never leaves a field empty. [auto]
9. The summary does not need the follow-up chat; the earlier chat turns are sent as the follow-up slice already defines. This slice assumes that slice's open proposal and reply mechanism exists, since no spec for it is on disk yet. [auto]
10. Empty and zero states: a board with no tasks or no tags sends an empty summary and gets a proposal without tags (scenario 5). [auto]
11. Boundaries: the 30-task cap and the points and length limits are covered by scenarios 7 and the existing task rules in assumption 4. [auto]
12. Invalid input: an empty instruction is refused as it is today; a badly formed answer from the service gives a plain message and saves nothing, the same as an unavailable service (scenario 9). [auto]
13. Duplicates: two taps on Approve save one task, as in the earlier assistant slices. A suggested checklist item repeated twice is kept as the model wrote it. [auto]
14. State conflicts: tags or tasks that change in another tab while a proposal is open are read again on Approve, as before. [auto]
15. Persistence failure: a failed save after Approve keeps the proposal on screen with the earlier message, as before. [auto]
16. Navigation: closing or reloading the page loses the proposal and the chat and saves nothing. [human: intent §2.4]
17. Offline and time: the only date logic is the due date in assumption 6, in Singapore days. [auto]
18. Presentation: the "Suggested" mark is text, not colour alone, and the card fits a 375 px phone. [auto]
19. Multi-actor: only the owner uses the route; a second tab has its own chat. [human: intent §5]

## Out of Scope

- Suggestions for certifications, experience, projects, tech stack, profile, blog posts, study notes and subscriptions (later slices)
- Editing a field directly on the proposal card
- Setting a sprint, links or repeats from the chat
- Sending task descriptions, notes, checklists, time entries or links to the answer service
- Adding several tasks from one instruction
- Storing the chat or the proposal

## Deferred

- Suggestions for a task change, such as adding a checklist to an existing task — deferred until the owner asks for it
- Learning from the owner's tag habits beyond the 30 most recent tasks — deferred, since the summary cap is set by the intent
