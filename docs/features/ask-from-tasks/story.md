# Ask About My Tasks

```gherkin
Feature: Ask about my tasks
  As the owner of the admin panel
  I want Ask to answer from the text of my tasks and list the task it used
  So that I can ask what I was doing and why, and open that task from the answer

  Scenario Outline: Owner asks about something written in a task and the answer names that task
    Given the owner has a task titled "Renew domain" with no course involved
    And the task has <where> that says "<text>"
    And the Ask area has no course picked
    When the owner asks "<question>"
    Then the answer should be written from the text of that task
    And the sources of the answer should list "Renew domain" marked as a task
    And the sources should list no other task

    Examples:
      | where                         | text                                       | question                                  |
      | the title                     | Renew domain                               | Which domain do I have to renew?          |
      | the description               | The registrar sends the invoice in March   | When does the registrar send the invoice? |
      | the checklist item "Pay fee"  | Pay the fee with the green card            | Which card pays the renewal fee?          |
      | a note dated "2026-12-01"     | The registrar offered a three year plan    | What plan did the registrar offer?        |

  Scenario: Owner opens a task from the sources of an answer
    Given the owner has received an answer whose sources list the task "Renew domain"
    When the owner chooses "Renew domain" in the sources
    Then the Tasks section should open with the task "Renew domain" shown
    And the task should show all of its own fields as they were

  Scenario: Owner asks about one course only and no task is used
    Given the owner has a task whose description says "Review the registrar contract"
    And the owner has a note in the course "Law" that does not cover the question
    And the Ask area has the course "Law" picked
    When the owner asks "What do I need to review in the registrar contract?"
    Then the owner should see that the notes do not cover this
    And the sources should list no task
    And no text of any task should have been sent to a search or answer service

  Scenario: Owner asks about a tag, priority, due date or points that no task text mentions
    Given the owner has a task titled "Renew domain" tagged "admin" with the priority "Urgent", a due date of "2026-12-20" and 3 points
    And no title, description, checklist item or note of any task mentions "urgent" or "admin"
    And the Ask area has no course picked
    When the owner asks "Which urgent admin task is due on 20 December?"
    Then the owner should see that the notes and posts do not cover this
    And the sources should list no task

  Scenario: Owner edits a task and the next question uses the new text only
    Given the owner asked about "Renew domain" and the answer used its description "The registrar sends the invoice in March"
    And the owner changes the description to "The registrar sends the invoice in April"
    When the owner asks "When does the registrar send the invoice?"
    Then the answer should say April
    And the answer should not use the March text

  Scenario: Owner deletes a task and it never appears in answers again
    Given the owner saved an Ask chat whose answer listed the task "Renew domain" as a source
    And the owner has deleted the task "Renew domain"
    When the owner opens that saved chat
    Then the source "Renew domain" should show "No longer available" and offer no button
    And a new question that only that task covered should say that the notes and posts do not cover this

  Scenario: Search for tasks cannot be set up when the owner asks
    Given the owner has a task that was changed since it was last set up for searching
    And the search service is not available
    And the Ask area has no course picked
    When the owner asks a question
    Then the owner should see a plain message that the question could not be answered right now
    And every task should still be saved exactly as it was

  Scenario: Nobody but the owner can ask a question that reads tasks
    Given a visitor who is not signed in, and a user signed in with another Google account
    And the owner has a task whose description says "The registrar sends the invoice in March"
    When either of them sends a question to Ask, including one sent without the panel
    Then each request should be refused
    And no answer should be returned
    And no text of any task should have been sent to a search or answer service
    And the owner's tasks should be unchanged
```

## Assumptions

1. A task's text for Ask is its title, its description, its checklist items and its dated notes, and nothing else; tags, priority, due date, column, time, estimate, sprint and links are never sent, so a question about them alone is not covered. [human: intent §2.4]
2. Tasks are searched only when no course is picked, the same rule posts follow; a question with any course picked reads no task, and tasks never take part in Study quiz, flashcard or summary requests. [human: intent §2.4]
3. Finished tasks and unfinished tasks are both searched, because the owner may ask what was done and why. [auto]
4. A task is set up for searching at question time, the way a post is, when its text changed since it was last set up, and its pieces count only while they match the task's current text; so an edit never leaves an answer on the old text. [auto]
5. A task that cannot be set up makes the whole question unavailable with the same plain message Ask already shows, exactly as a post does, and the task itself is never changed or lost. [auto]
6. A source that is a task shows the title with "Task" beside it and opens the Tasks section with that task's detail; it shows no column, tag or other field. [auto]
7. A source whose task was deleted shows "No longer available" with no button, as a deleted note or post does in a reopened chat. [auto]
8. With no tasks at all, Ask behaves exactly as it did before this feature. [auto]
9. A question that task text does not cover says so and lists no task, the same "not covered" rule that applies to notes and posts. [human: intent §2.4]
10. Task text leaves the site only to the search service and the answer service and only for Ask; this feature is the first to send it, so the standing rule on what may leave the site is amended for task text only. [human: intent §2.4]
11. Saved Ask chats keep the task's title and a way to open it as a source, the same shape as for a post; nothing more of the task is stored in a chat. [auto]
12. Reading a task for Ask is done by the owner's own signed-in request only; no one else can ask a question, and no task appears on any public page, feed or sitemap. [human: intent §5]
13. A task whose text is very long is cut into pieces the way a note or post is, so the largest allowed task is still searchable. [auto]
14. Edge-case sweep closes the open categories. Boundaries: the question limits stay as Ask already sets them, and the longest task is cut into pieces by assumption 13; a task with an empty description, no checklist items and no notes is searched by its title alone. Duplicates: two tasks with the same title are two sources, each listed once and each opening its own task; a task whose text matches in several pieces is listed once. Navigation: choosing a task source opens the Tasks section with that task, and the browser's back action returns to Ask with the answer still shown; a refresh while an answer is being written loses that answer and stores nothing, as for notes. Offline and time: a question asked with no connection shows the same plain message Ask already shows and changes nothing; no clock is read for tasks, so time of day, due dates and the Singapore day never decide whether a task is searched. [auto]

## Out of Scope

- Putting tasks in the panel's global search
- Searching tasks from the Study area (quiz, flashcards, summaries)
- Sending a task's tags, priority, due date, column, time, estimate, sprint or links to any service
- Showing a task's linked notes or posts as sources of the task
- Showing a note's or post's tasks back on that note or post
- Asking a question that changes a task (the answer only reads)

## Deferred

- Showing a task's finished or open state beside its source — deferred until the owner asks to tell them apart in answers
- Limiting a question to open tasks only — deferred, no scope choice exists beside courses
