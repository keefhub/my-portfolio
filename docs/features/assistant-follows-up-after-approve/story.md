# Keep Talking About What Was Just Approved

```gherkin
Feature: Refer in the Overview chat to the change just approved
  As the site owner
  I want to say "it" about the change I have just approved
  So that I can adjust the same entry without naming it or starting again

  Scenario: Owner changes the task that was just approved
    Given the owner is signed in and has the Overview open
    And the owner approved a proposal in the chat that added the task "Finish the SIT checks"
    When the owner types "now make it high priority" and sends it
    Then the chat should show a new proposal to change the task "Finish the SIT checks", with the old and new priority
    And the approved proposal should not change
    And the Tasks board should show the old priority until the owner approves the new proposal
    When the owner chooses "Approve" on the new proposal
    Then the Tasks board should hold "Finish the SIT checks" once, with priority "High"

  Scenario Outline: A follow-up adjusts an open or just approved proposal in every section
    Given the chat shows <state> proposal for <entry>
    When the owner types "<follow-up>" and sends it
    Then the chat should show a new proposal for the same entry that <change>
    And nothing should be saved for the follow-up until the owner approves the new proposal
    And no public page should change

    Examples:
      | state            | entry                      | follow-up                | change                                |
      | an open          | a task                     | also tag it work         | adds the tag "work"                   |
      | a just approved  | a certification            | change its year to 2025  | sets the year 2025                    |
      | a just approved  | an experience entry        | make the title shorter   | changes only the title                |
      | an open          | a project                  | add TypeScript to it     | adds "TypeScript" to its tech         |
      | a just approved  | a tech stack category      | add Docker to it too     | adds the tool "Docker"                |
      | a just approved  | the profile                | make it more formal      | rewords the text just changed         |
      | an open          | a blog post draft          | drop the last point      | removes that point                    |
      | a just approved  | a study note               | move it to CS2040        | changes the course to "CS2040"        |
      | a just approved  | a subscription             | actually it's 18         | changes the price to 18               |
      | a just approved  | a subscription tag         | rename it to Streaming   | renames that tag                      |
      | an open          | a spending card            | call it DBS Altitude     | changes the card's name               |
      | a just approved  | the monthly income         | make it 5500             | sets the income to 5,500              |
      | a just approved  | a month's spending         | make that 1300           | sets that card's month to 1,300       |
      | a just approved  | a friend repayment         | make it 25               | changes the amount to 25              |

  Scenario: A message asks for two changes
    Given the chat is empty
    And the Tasks board holds the task "Old report"
    When the owner types "add a task buy milk and delete the old report task" and sends it
    Then the chat should show one proposal, to add the task "Buy milk"
    And the chat should say in one line that the deletion of the old report task was left out
    When the owner chooses "Approve"
    Then the Tasks board should hold both "Buy milk" and "Old report"

  Scenario: A message after Approve that names something else starts something new
    Given the owner approved a proposal that added the task "Finish the SIT checks"
    When the owner types "add a task call the bank, high priority" and sends it
    Then the chat should show a proposal to add the task "Call the bank" with priority "High"
    And "Finish the SIT checks" should be unchanged

  Scenario Outline: There is nothing left for "it" to mean
    Given the chat showed a proposal for the task "Finish the SIT checks"
    And <what happened>
    When the owner types "now make it high priority" and sends it
    Then the chat should <reply>
    And no proposal to change any task should be shown
    And the Tasks board should be unchanged

    Examples:
      | what happened                                       | reply                               |
      | the owner rejected it                               | ask which entry the owner means     |
      | the owner approved it and then reloaded the page    | ask which entry the owner means     |
      | the owner approved its deletion                     | say that the task is no longer there |
      | the owner approved it and then deleted the task     | say that the task is no longer there |

  Scenario: A follow-up after Approve sends no stored data to the answer service
    Given the board holds the task "Finish the SIT checks" with a description, notes and checklist items the owner never typed in the chat
    And the owner approved a change to that task in the chat
    When the owner types "now make it high priority" and sends it
    Then the request to the answer service should carry no description, note, checklist item, time entry or link of that task
    And it should carry nothing else that the assistant does not send today

  Scenario: Someone who is not the owner sends a follow-up
    Given a visitor is signed out, or signed in with a Google account that is not the owner's
    When the visitor sends "now make it high priority" to the assistant
    Then the request should be refused
    And nothing should be read, saved or sent to any outside service
```

## Assumptions

1. After Approve, the next messages may refer to the approved change and lead to a new proposal of their own. [human: intent §2.4]
2. "It" means the entry of the latest approved proposal. It stays so until the chat shows another proposal or the page is reloaded; a reply that only answers a question does not clear it. [auto]
3. After a later proposal is rejected, "it" does not fall back to an earlier approved entry: the assistant asks which entry is meant. [auto]
4. The site works out which entry "it" is from what was just approved, keeps that in the open page only, and adds no stored name or value to what Anthropic receives. [auto]
5. A follow-up after Approve carries the open chat's earlier turns, as a reply to an open proposal does today; this replaces the earlier rule that a message after Approve carries none. [auto]
6. The new proposal reads the entry fresh, so its old values include anything changed in the panel since the Approve, and it shows the entry's full stored name. [human: intent §5]
7. A proposal that was saved without all its parts counts as approved, and a save that failed leaves the proposal open as it does today. [auto]
8. A message that names another entry, or asks for a new one, is about that and not about the approved entry. [auto]
9. Several changes to one entry in one message ("make it high priority and tag it work") are one proposal, and nothing is reported as left out. [auto]
10. When a message asks for more than one change, the assistant proposes the first one it names and says in one line what it left out, in the same way in every section. [human: intent §2.4, §3]
11. The left-out change is not kept as a pending proposal; the owner asks for it again. [auto]
12. A follow-up that deletes the approved entry ("delete it") gives a delete proposal that still needs Approve and the separate confirmation. [human: intent §5]
13. Worked-out values and "Suggested" values on a follow-up proposal are marked as on any other proposal. [human: intent §5]
14. The follow-up examples depend on the slices that read everyday wording, find loosely named entries and draft from points; this slice adds no wording rule of its own. [auto]
15. Sweep of the ten edge-case categories: empty state (nothing approved yet, so "it" has no meaning and the assistant asks); boundaries (the 10 earlier turns limit stays as it is); invalid input (a follow-up that breaks a section rule shows that section's message and saves nothing, as today); duplicates (a follow-up changes the approved entry and adds no second one); lifecycle (rejected, deleted or gone, scenario 5); persistence failure (a failed save leaves the proposal open, 7; an unreachable service gives today's message and "it" keeps its meaning); navigation (reload empties the chat, 2); offline is the same as an unreachable service, and time is N/A because this slice reads no date of its own; presentation (the new card and the left-out line fit at 375 px in both themes); multi-actor (owner-only, and a change from another tab shows as the old value, 6). [auto]
16. Standing documents that say a message after Approve is a new instruction with no earlier turns are amended by this slice's build. [auto]

## Out of Scope

- Several proposed changes from one message, or approving changes in bulk
- Undoing an approved change from the chat
- Referring to an entry approved before a page reload, because past chats are not kept
- Moving a task to a column or marking it finished
- Publishing, images, Ask chats, usage counts, reminders and sign-in settings
- A change to Ask, Study or Summary

## Deferred

- Moving and finishing tasks, and questions about tasks, deferred to `assistant-moves-and-answers-tasks`
- Referring to an older approved entry than the latest one ("the one before"), deferred until the owner asks for it; naming the entry works today
