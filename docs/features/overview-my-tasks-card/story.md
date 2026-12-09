# My Tasks On The Overview

```gherkin
Feature: My tasks on the Overview
  As the site owner
  I want a "My tasks" card on the Overview showing what is overdue, due this week and in progress
  So that I start the day knowing what needs me and can open the board in one step

  Scenario: Owner sees overdue, due this week and in progress tasks and opens the board
    Given the owner is signed in to the admin panel
    And the board has 1 overdue task "Renew domain", 2 tasks due this week and 3 tasks in progress
    When the owner opens the Overview
    Then the "My tasks" card should show "Overdue 1", "Due this week 2" and "In progress 3"
    And under each count the card should list the titles of those tasks
    When the owner chooses "Open Tasks"
    Then the Tasks section should open on the board

  Scenario: A task due yesterday in Singapore is overdue and a task due today is not
    Given it is the 9th in Singapore, whatever the date is in UTC
    And the board has a task "Pay hosting" due on the 8th and a task "Call bank" due on the 9th
    When the owner opens the Overview
    Then "Pay hosting" should be listed under "Overdue"
    And "Call bank" should be listed under "Due this week" and not under "Overdue"

  Scenario: Due this week ends after the sixth day from today
    Given it is the 9th in Singapore
    And the board has a task "Book flight" due on the 15th and a task "Plan trip" due on the 16th
    When the owner opens the Overview
    Then "Book flight" should be listed under "Due this week"
    And "Plan trip" should not be listed under "Due this week"

  Scenario: Finished tasks never appear on the card
    Given the board has a task "Send invoice" in the done column that was due yesterday
    And the board has no other task
    When the owner opens the Overview
    Then the "My tasks" card should show "Overdue 0", "Due this week 0" and "In progress 0"
    And "Send invoice" should not be listed

  Scenario: Owner with no tasks sees an empty card that still opens the board
    Given the board has no tasks
    When the owner opens the Overview
    Then the "My tasks" card should show "Nothing needs you right now"
    And the owner should still be able to choose "Open Tasks"

  Scenario: Tasks that cannot be read are not shown as zero
    Given the owner has tasks on the board
    And the tasks cannot be read from the database
    When the owner opens the Overview
    Then the "My tasks" card should show "Your tasks could not be loaded."
    And the card should not show "Overdue 0"
    And the other Overview cards should still show their counts

  Scenario: A long list and long titles stay readable on a phone
    Given the owner's phone is 375 px wide
    And the board has 8 overdue tasks, one with a title of 200 characters
    When the owner opens the Overview
    Then the card should list 5 overdue titles and "and 3 more"
    And the long title should wrap inside the card with no sideways scrolling

  Scenario: Visitors never see the card or any task title
    Given the board has a task "Renew domain"
    When a visitor opens the home page, the blog, the feed and the sitemap
    Then none of them should show "My tasks" or "Renew domain"

  Scenario: Anyone but the owner never sees the card or its tasks, and the data is refused
    Given the board has a task "Renew domain"
    And a visitor who is not signed in, and a person signed in with a Google account other than the owner's
    When each of them opens the admin panel
    Then neither should see the "My tasks" card, "Open Tasks" or "Renew domain"
    When each of them asks for the tasks the card reads, with no sign-in or with the other Google account
    Then the request should be refused and no task title or count should be returned
    And nothing should be read from the database before the refusal
```

## Assumptions

1. "Overdue" is every unfinished task whose due day, in Singapore time, is before today in Singapore; a task due today is not overdue. [human: intent §2.4, §6]
2. "Due this week" is every unfinished task due from today through the sixth day after today in Singapore time; an overdue task is listed under "Overdue" only, never also under "Due this week". [auto]
3. "In progress" is every unfinished task in a column that is neither the first column nor the done column; a task can be both in progress and overdue, so it can appear in two lists. [auto]
4. A finished task, meaning one in the done column, is never counted or listed. [auto]
5. Each list shows at most 5 titles, then "and N more"; the count above it is always the full number. [auto]
6. A task with no due date is never overdue and never due this week, but can be in progress. [auto]
7. The card counts and lists are read when the Overview opens and again after a task changes in the panel, with no timer; a count that cannot be read shows an error line, never zero. [auto]
8. The card is part of the Overview only and the board is its single destination; titles in the lists open the board and not a single task. [auto]
9. The card reads tasks through an owner-only route, so a request without the owner's sign-in is refused like every other task route. [human: intent §5]
10. The card and its text reach no public page, feed or sitemap, and the public site loads none of its code. [human: intent §5]

## Out of Scope

- Opening one task's detail directly from a card title
- Changing, moving or finishing a task from the card
- A card on the public site or any count of tasks outside the panel
- Adding tasks to the panel's global search or to the "Not live" list
- Showing sprint, tag or priority on the card
- Setting how many days "this week" covers

## Deferred

- Opening a single task from a card title: deferred until the board can open a task by address
- A refresh of the card while the Overview stays open for hours: deferred, the owner reloads or reopens the Overview
