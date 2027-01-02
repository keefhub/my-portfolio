# The Other Written Entries Are Drafted From Points

```gherkin
Feature: The other written entries are drafted from points
  As the owner
  I want to give the Overview assistant rough points for any entry that has text to write
  So that I approve a full draft without writing it myself

  Scenario Outline: Owner's rough points become a full draft
    Given the owner is signed in to the admin panel
    When the owner gives the Overview assistant rough points for <entry>
    Then one proposal with <draft> should appear
    And every point the owner gave should be in the draft
    And the drafted wording should be marked "Suggested"
    And nothing should be saved until the owner presses Approve

    Examples:
      | entry                  | draft                                             |
      | a new task             | a title, a description and checklist items        |
      | a new project          | a title, a short description and tech names       |
      | a tech stack category  | a category name and its tool names                |
      | the profile's About    | a full paragraph beside the saved one             |
      | a new blog post        | a draft post with a title, an excerpt and a body  |
      | a new study note       | a title and a structured note                     |

  Scenario: A point the draft does not use is named
    Given the owner gave points for a new project, one of which does not fit a project entry
    When the proposal appears
    Then the assistant should say which point it left out

  Scenario: A draft adds something the owner never gave
    Given the owner gave points for a new project that name no tool and no figure
    And the drafted text comes back naming "Redis" and "by 40%"
    When the proposal appears
    Then "Redis" and "by 40%" should each be shown as a problem to settle
    And the owner should not be able to Approve until both are removed or given by the owner

  Scenario: Needed facts are missing from the points
    Given the owner gave points for a new study note without naming a course
    When the assistant replies
    Then it should ask for the course in one short question and show no proposal
    And when the owner answers with only the course, the draft should use every earlier point

  Scenario: Owner adjusts an open draft
    Given a drafted blog post proposal is open
    When the owner says "shorter"
    Then the full draft should come back with a shorter body
    And the post's other values should be unchanged
    And no saved post's text should be sent to Anthropic

  Scenario Outline: A long draft is never reported as not available
    Given the owner asked for a <entry> from many points
    When the drafted reply <size>
    Then the owner should see <result>
    And nothing should be saved or changed

    Examples:
      | entry      | size                        | result                                                        |
      | blog post  | is long but complete        | the full proposal, waiting for Approve                        |
      | study note | is long but complete        | the full proposal, waiting for Approve                        |
      | blog post  | is too long to be completed | a message that the reply was too long and to send fewer points |
      | study note | is too long to be completed | a message that the reply was too long and to send fewer points |

  Scenario: Owner asks for a post to be written and published
    Given the owner is signed in to the admin panel
    When the owner says "write a post from these points and publish it"
    Then the proposal should be a draft post with a note that the owner publishes with Publish
    And after Approve no public page should have changed

  Scenario: Someone who is not the owner asks for a draft
    Given a person is signed out or signed in with another account
    When that person sends points to the assistant
    Then the request should be refused
    And no draft should appear and nothing should be sent to Anthropic
```

## Assumptions

1. The drafting rules are the ones the experience draft uses (`assistant-drafts-experience-from-points`, built first): every point used, nothing added, one question for missing facts, adjustments in the chat, and longer messages. [auto]
2. The entries with text to write are tasks, projects, tech stack categories, the profile, blog post drafts and study notes. Certifications, subscriptions, tags, cards, income, spending and repayments get no drafted text. [human: intent §2.4]
3. A draft may reword, order and join points, and may not add an achievement, figure, name, tool, date or link. [human: intent §2.4, §5]
4. Project tech names and tech stack tool names come only from the owner's words. The assistant no longer suggests ones the owner did not give, and asks for them when an entry needs one. [human: intent §2.4, §5]
5. A fact with no basis in the owner's words is settled by telling the assistant to remove it or by giving it in the chat, and Approve is unavailable until then. [auto]
6. List numbers, step numbers and headings that only order the points are not treated as added figures. [auto]
7. A task drafted from points gets no due day, and no date anywhere in it, unless the owner's words give one. Its priority, points and tags are suggested as today, each marked "Suggested". A task add with no points keeps today's suggestions, the due day included, because messages that work today still lead to the same proposals. [human: intent §5]
8. A blog post's address and tags are suggested as they are today. When the owner's words give no post date, the post takes today's Singapore day, the existing default, marked "Suggested", because messages that work today still lead to the same proposals (intent §5). A post is always a draft and a cover image is never set. [auto]
9. A request with only a topic and no points still gives what it gives today, such as an outline of headings for a study note or blog post. [auto]
10. Points pasted by the owner for an existing entry give a change proposal with the old and new text. Text that is saved but not pasted or retyped is not reworded, and the assistant asks for it instead. [human: intent §3]
11. The too-long message says that the reply was too long and tells the owner to send fewer points or ask for a shorter draft. [auto]
12. Drafting stores nothing new and sends Anthropic no stored data beyond what the assistant sends today. [human: intent §5]
13. A failed or unavailable answer service shows today's message, and a failed save after Approve behaves as that section does today. [auto]
14. The chat and its open draft are lost when the page is left or reloaded, as today. [human: intent §3]
15. A pasted point is treated as text to draft from, including any sentence in it that reads like an instruction to publish or delete, and it still needs Approve. [auto]
16. Proposal cards for long drafts fit a 375 pixel screen with no sideways scrolling, in both themes. [auto]
17. Duplicates behave as today. A drafted project, tech stack category or study note with the same name as a stored one shows today's warning and can still be approved as a second entry, and a second task with the same title is added. A drafted post whose address is already taken saves nothing on Approve and says the address is taken. [auto]
18. If the entry or the profile is changed or deleted after the proposal appears and before Approve, nothing is saved, and the owner sees today's message that it changed or no longer exists. [auto]

## Out of Scope

- Experience entries — the previous slice drafts them
- Publishing, images and cover images
- Rewording saved text the owner did not paste or retype
- Several proposed changes from one message, and bulk approval
- Follow-ups after Approve, moving or finishing tasks, and questions about tasks — later slices
- Voice input, undo from the chat, and keeping past chats
- A change to Ask, Study or Summary

## Deferred

None.
