# A Whole Experience Entry Is Drafted From Rough Points

```gherkin
Feature: A whole experience entry is drafted from rough points
  As the owner of the site
  I want to give the assistant rough points about a job and get the full entry back
  So that I do not have to write it or fill in the form myself

  Scenario: The owner gets one full proposal from rough points
    Given the owner is signed in on the Overview
    When the owner sends "add my new job, swe at acme pte ltd since March 2025, built a dashboard, led three people, cut report time by half"
    Then the chat should show one proposed experience entry with the title "Software Engineer", the company "Acme Pte Ltd", the start month "Mar 2025" and "Current job" set to "yes"
    And the title should be marked as worked out from "swe"
    And the description and the detail lines should be marked "Suggested" and should between them cover the dashboard, the three people and the report time cut by half
    And a number or short form that was written differently from the owner's words should be marked with those words

  Scenario Outline: The owner says when the job started in everyday words
    Given today in Singapore is 10 June 2025
    When the owner sends the job points with the start given as "<words>"
    Then the proposal should show the start month "Mar 2025" and "Current job" set to "yes"
    And the start month should be marked with the owner's words it came from

    Examples:
      | words                                          |
      | since March 2025                               |
      | started last March, still there                |
      | since Mar 25                                   |
      | I joined in March 2025 and I'm still there     |

  Scenario: The owner leaves out the start month and answers only that
    When the owner sends "add my new job, swe at acme pte ltd, built a dashboard, led three people, cut report time by half"
    Then the chat should ask one question for the start month and show no proposal
    When the owner replies "March 2025"
    Then the chat should show the full proposal with the start month "Mar 2025", still covering all three points
    And the owner should not have had to type any point again

  Scenario: The owner asks for a shorter description
    Given an experience proposal from the job points is open
    When the owner sends "make the description shorter"
    Then the chat should show the full entry again with a shorter description
    And the title, company, start month, current job and detail lines should be unchanged

  Scenario: The owner pastes about a page of points from a CV
    Given the owner has a page of points about one job that includes one line about a hobby
    When the owner pastes all of it into the chat and sends it
    Then the chat should show one proposed experience entry that covers the points about the job
    And the chat should name the hobby line as left out

  Scenario: A draft holds something the owner never said
    Given the assistant's draft states a figure, a tool or a link that the owner's words do not give
    When the proposal is shown
    Then that figure, tool or link should be shown as a problem that has to be settled, never as an ordinary value
    And the owner should not be able to Approve the proposal while the problem stands

  Scenario: Nothing is saved or published until the owner approves
    Given the Experience list holds an entry for another job
    When the owner sends the job points and then presses Reject on the proposal
    Then the Experience list and the public site should be unchanged
    And nothing from the stored entry should have been sent to the assistant service

  Scenario: Someone who is not the owner sends job points
    Given a visitor is not signed in as the owner
    When a request with the job points is sent to the assistant
    Then it should be refused
    And nothing should be read or sent to the assistant service
```

## Assumptions

1. The assistant drafts a description and detail lines that use every point, and it names any point it did not use. It may reword, order and join points, but adds no achievement, figure, name, tool, date or link the owner did not give. [human: intent §2.4]
2. A figure written from the owner's words ("3" from "three", "50%" from "by half") has a basis in those words, so it is a marked worked-out value and not a problem. [human: intent §2.4]
3. Which words count as copied or worked out, and how the mark looks, come from the shared rule of assistant-works-out-values-from-wording. This story assumes that feature is built first. [auto]
4. Title, company and start month are still needed facts. All missing ones are asked for in one short question, in the existing question's wording, and the points already given are kept in the open chat. [human: intent §2.4]
5. "my new job", "since" a month and "still there" mean a current job. An end month given by the owner means a finished job. When the words give neither, the same one question also asks for the end month or whether it is the current job. [auto]
6. "last March" means the latest March before the current Singapore month, so in March 2026 it means March 2025. "Mar 25" as a start means March 2025. The site works out the month, not the model. [auto]
7. A start or end month in the future is shown as a problem with the existing words "Months in the future cannot be chosen". [auto]
8. To settle an unbacked figure, tool or link, the owner replies in the chat (for example "drop that figure", or gives the real one) and gets the full draft back, or presses Reject. [auto]
9. An adjustment such as "shorter", "more formal" or "drop the last point" applies to the open proposal and returns the full entry. Only what was asked for changes. [human: intent §2.4]
10. A message may be up to 8,000 characters, which holds about two pages of points. A longer one is refused with a line saying it is too long, and the typed text stays in the box. [auto]
11. Points pasted to change an existing entry are drafted from the pasted words alone, and the card shows the old and new values. The stored text is not sent to the assistant service. [human: intent §3]
12. Points about two jobs in one message give one proposal, and the assistant says which job it left out. [human: intent §2.4]
13. A message that names a job but gives no points still gets a suggested description and detail lines marked "Suggested", as it does today. [auto]
14. An entry with the same title and company as a stored one is treated as it is today. A save that fails on Approve and an assistant service that cannot be reached also keep today's behaviour. [auto]
15. Reloading or leaving the page drops the chat, the kept points and the open proposal. [human: intent §3]
16. A long draft wraps in the proposal card with no sideways scrolling at 375 pixels wide, in both themes. [human: OVERVIEW §2 item 9]
17. Messages that give an experience proposal today still give the same proposal. [human: intent §5]
18. With an empty Experience list, points about a first job give the same full proposal as any other add. Points meant to change an entry that does not exist get today's "not found" reply. [auto]
19. If the entry that pasted points would change is edited or deleted before Approve, today's behaviour applies: Approve saves nothing and the chat says that the entry changed since the proposal was made, or that it no longer exists. [auto]

## Out of Scope

- Drafting tasks, projects, tech stack categories, the profile, blog posts and study notes from points (assistant-drafts-entries-from-points)
- Saying that a reply is too long and what to do about it (assistant-drafts-entries-from-points)
- Referring to an entry after it has been approved, such as "now add a line" (assistant-follows-up-after-approve)
- Finding an existing entry by a loose name (assistant-finds-loosely-named-entries)
- Several proposed changes from one message, or approving in bulk
- Rewording saved text that the owner has not pasted or retyped
- Publishing, uploading a CV file, voice input and saved chats

## Deferred

None.
