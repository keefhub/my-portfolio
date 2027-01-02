# Move Or Finish A Task And Ask About Tasks

```gherkin
Feature: Move or finish a task and ask about tasks from the chat
  As the site owner
  I want to tell the assistant I have started or finished a task, and ask it what is due
  So that I can keep the Tasks board current and check it without opening it

  Scenario: Owner finishes a task by saying they are done with it
    Given the board holds the task "Book dentist appointment" in "To do"
    And "Done" is the done column
    And today in Singapore is "2027-01-04"
    When the owner sends "I'm done with the dentist appointment"
    Then the chat should show a proposed move naming "Book dentist appointment" in full, from "To do" to "Done"
    And the task should stay in "To do" until the owner presses Approve
    When the owner presses Approve
    Then the Tasks board should show the task in "Done", finished on "2027-01-04"

  Scenario: Owner finishes a task that repeats
    Given the task "Water the plants" repeats weekly and is in "To do"
    And "Done" is the done column
    When the owner sends "mark water the plants finished"
    Then the proposed move should say that finishing it will create its next copy
    And no copy should exist before the owner presses Approve
    When the owner presses Approve
    Then the board should show one new copy of "Water the plants" with its next due date

  Scenario: Owner starts a task when one column holds work in progress
    Given the columns are "To do", "In progress" and "Done", with "Done" the done column
    And the board holds the task "Write the quarterly report" in "To do"
    When the owner sends "Start the report"
    Then the chat should show a proposed move of "Write the quarterly report" from "To do" to "In progress"
    And the board should not change before the owner presses Approve

  Scenario: Owner starts a task when the column is unclear
    Given the columns are "To do", "Drafting", "Review" and "Done", with "Done" the done column
    And the board holds the task "Write the quarterly report" in "To do"
    When the owner sends "Start the report"
    Then the assistant should ask which column is meant, listing "Drafting" and "Review"
    And no proposal should be shown
    When the owner replies "drafting"
    Then the chat should show a proposed move of "Write the quarterly report" from "To do" to "Drafting"

  Scenario: Owner asks what is due this week
    Given today in Singapore is "2027-01-04"
    And an unfinished task is due "2027-01-04", another "2027-01-10" and another "2027-01-11"
    And a finished task is due "2027-01-05"
    When the owner sends "What's due this week?"
    Then the assistant should list the tasks due "2027-01-04" and "2027-01-10" and no others
    And they should be the same tasks the Overview's My tasks card counts as "Due this week"
    And the answer should have no Approve and should change nothing
    And no stored task text or date should be sent to Anthropic beyond what the assistant sends today

  Scenario Outline: Owner asks about the board
    Given the board changed in another tab after the chat was opened
    When the owner sends "<question>"
    Then the assistant should answer with <answer> as the board stands now
    And the board should not change

    Examples:
      | question                     | answer                                          |
      | what's overdue?              | every unfinished task due before today          |
      | what's due today?            | every unfinished task due today                 |
      | what am I working on?        | every unfinished task after the first column    |
      | what's in Review?            | every task in the column "Review"               |
      | when is the dentist appt due | the full title "Book dentist appointment" and its due date |

  Scenario Outline: Owner gets a plain reply when there is nothing to propose or list
    Given <situation>
    When the owner sends "<message>"
    Then the assistant should say <reply>
    And no proposal should be shown and no task should change

    Examples:
      | situation                                      | message                   | reply                                                 |
      | "Book dentist appointment" is already in "Done" | I finished the dentist appt | that "Book dentist appointment" is already in "Done"  |
      | no column is marked as the done column         | mark the report finished  | that no done column is marked on the Tasks board      |
      | the board has no column called "Blocked"       | move the report to Blocked | that it found no column "Blocked", and ask which one  |
      | no unfinished task is overdue                  | what's overdue?           | that nothing is overdue                               |
      | the tasks cannot be read                       | what's overdue?           | "Your tasks could not be loaded."                     |

  Scenario: Someone who is not the owner asks about tasks
    Given a visitor who is signed out or signed in with another Google account
    When they send "what's overdue?" or "I'm done with the dentist appointment" to the assistant
    Then the request should be refused
    And no task should be read, sent to Anthropic or changed
```

## Assumptions

1. Finishing a task means moving it to the done column, and the board sets the finish date as it does for a move made by hand. [auto]
2. A moved task goes to the bottom of the new column. [auto]
3. "Start" means a column that is neither the first column nor the done column. With one such column the assistant proposes it. With several it asks which, and with none it asks which column and lists the board's columns. [auto]
4. A column the owner names in the message is used as named, with the same loose matching as task names. [auto]
5. The proposed move shows the task's full title and the old and new column. Moving a finished task out of the done column also says that its finish date will be removed. [auto]
6. The next-copy line appears only for a move into the done column of a task that has a Repeats period. A task that has already made its copy has none. [auto]
7. If the task was moved or deleted, or the column removed, before Approve, the card shows "Out of date" and moves nothing, as task changes do today. A failed save leaves the card pending and says so. [auto]
8. A message that gives a new date, such as "move Finish the SIT checks to 2026-12-18", stays a change of the due date, as it does today. [human: intent §5]
9. A message that asks for a move and another change gets one proposal and a line naming what was left out. [human: intent §2.4]
10. "Due this week", "overdue" and "in progress" follow the My tasks card's rules: Singapore days, today through the sixth day after it, finished tasks left out, and overdue tasks not repeated under "due this week". [auto]
11. An answer lists every matching task by full title with its due date when it has one. It is not cut to the five titles the card shows. [auto]
12. A named column's answer lists all its tasks, finished ones included when it is the done column. [auto]
13. A task with no due date is answered "no due date", and a finished task also gives the day it was finished. [auto]
14. Loose task names, the which-one question and follow-ups such as "now move it to Review" come from assistant-finds-loosely-named-entries and assistant-follows-up-after-approve. [auto]
15. Task answers and the move card fit a 375 px screen in both themes (OVERVIEW §2). [auto]
16. Reloading or leaving the page drops an open move card or column question along with the chat. The task stays where it was, and the owner sends the message again. [human: intent §3]
17. Pressing Approve twice makes one move and at most one next copy, because the buttons are disabled while the move is saving. [auto]
18. When two tasks share a title, a move or a due-date question about that title asks which one, showing each task's column and due date. An answer that lists tasks shows both. [auto]
19. Sending the same move twice can leave two cards. Once one is approved, approving the other shows "Out of date", moves nothing and creates no further copy. [auto]

## Out of Scope

- Moving or finishing several tasks from one message, or approving in bulk
- Undoing an approved move from the chat
- Adding, renaming or deleting columns, and marking the done column
- Reordering tasks within a column
- Questions about sections other than Tasks and Subscriptions
- Task questions by tag, priority, sprint, points or time spent
- Publishing, since tasks are on no public page

## Deferred

None.
