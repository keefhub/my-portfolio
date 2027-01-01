# Assistant Suggests Profile And Blog Draft Fields

```gherkin
Feature: The Overview assistant suggests the wording the owner left out for the profile and blog drafts
  As the site owner
  I want the assistant to fill in the wording I did not type when I ask it to change my profile or draft a post
  So that one short instruction gives a complete proposal, with every guess marked, and nothing public changes

  Scenario: Owner asks for a draft from a topic and every value they did not type is marked as suggested
    Given the owner is signed in and the Overview chat is open
    When the owner types "write a post about what I check before a release"
    Then the chat should show a proposed post with the status "Draft"
    And the proposed title, address, date, excerpt, tags and body should each be marked "Suggested"
    And the proposed cover image should be shown empty and not marked as suggested
    And the proposed body should not state a figure, a name or a date that the owner did not type
    And no post should exist yet

  Scenario: Approving the suggested draft saves a draft that stays off the public site
    Given the chat shows a proposed draft titled "What I check before a release" with suggested wording
    When the owner presses "Approve"
    Then the post "What I check before a release" should appear in the Posts section as a draft
    And the draft should hold the suggested excerpt, tags and body
    And "/blog/" should not list "What I check before a release", before and after the owner presses Publish

  Scenario: Owner asks the assistant to write and publish a post
    Given the owner is signed in and the Overview chat is open
    When the owner types "write and publish a post about my SIT checks"
    Then the chat should show a proposed post with the status "Draft"
    And the chat should say that the assistant does not publish and that the owner publishes with the Publish button
    And no post should be published

  Scenario: Owner asks for a stronger headline and sees it marked as suggested
    Given the owner is signed in and has a saved profile with the headline "Software Engineer"
    When the owner types "make my headline stronger"
    Then the chat should show a proposed change to the profile
    And the card should show the headline as "Software Engineer" before and a new headline after, marked "Suggested"
    And the card should list no other field as changed
    And the saved profile should still read "Software Engineer"
    And the request sent to the answer service should contain none of the saved profile's text

  Scenario: Owner asks to add a social link without giving the address
    Given the owner is signed in and has a saved profile with no LinkedIn link
    When the owner types "add my LinkedIn to my profile"
    Then the chat should ask for the LinkedIn address
    And no proposed change should appear
    And the saved profile should be unchanged

  Scenario: Owner asks for the missing excerpt of an existing post
    Given the owner is signed in and a draft post "SIT checks notes" has an empty excerpt and a body
    When the owner types "write an excerpt for SIT checks notes"
    Then the chat should show the old excerpt as empty and a new excerpt marked "Suggested"
    And the proposal should show the post's status as "Draft" and leave it unchanged
    And the request sent to the answer service should contain none of the post's body

  Scenario: Owner rejects a suggested draft
    Given the chat shows a proposed draft titled "What I check before a release" with suggested wording
    When the owner presses "Reject"
    Then no post titled "What I check before a release" should exist
    And the chat should say that nothing was saved
```

## Assumptions

1. The judgement fields of a blog draft are the title when the owner gives only a topic, the excerpt, the tags and the body; the address, which the Posts section builds from the title, and the date, which is today's Singapore day, are also shown marked "Suggested" because the owner did not type them. The status is always "Draft" by rule and is not a suggestion. [auto]
2. A suggested body is a short outline in Markdown (headings and one-line prompts) written only from the owner's words; it states no figure, name, date, link or quote the owner did not give. [human: intent §2.4]
3. Suggested tags for a post are free words chosen by the answer service; the assistant reads no existing post, so it cannot reuse the tags of other posts, and each tag is marked "Suggested". [auto]
4. The date is never worked out by the model: the assistant gives today or a weekday and the server turns it into a Singapore day, as for every assistant date. [human: intent §8]
5. The judgement fields of a profile change are the headline and the about paragraphs, and only when the owner asks for them to be reworded or written; the name, email, resume link, social links and photo are never suggested. A link or email the owner did not give is asked for in one short question and not proposed. [human: intent §2.4, §5]
6. The assistant still creates and deletes no profile, so there is no "add" for the profile; a profile suggestion is always a change that shows old and new values, with only the changed fields listed. [auto]
7. For a change to an existing post or to the profile, the answer service receives only the owner's words, the fixed instruction, the date and the earlier turns of the open chat; no saved profile text and no post title, excerpt or body is sent to shape a suggestion, so a suggested excerpt for an existing post comes from what the owner typed. [human: intent §3, §5]
8. A suggested value the Profile or Posts section would refuse is shown marked and cannot be approved, as a typed value today; the field limits are those sections' own. [auto]
9. Approve saves through the section's normal save, with the saved versions that save records; the assistant never publishes, never unpublishes and never sets a cover image, and the saved change reaches the public site only at Publish. A draft is never public. [human: intent §5]
10. The "Suggested" mark, the question turn, replying in the chat to adjust the open proposal, the unavailable-service message and the owner-only check are those of the earlier slices of this goal and are not repeated here. This story relies on the mark built by the task-fields slice; if that slice's card part cannot carry a mark on a post or profile field, this slice extends it. [auto]
11. Edge-case sweep, all ten categories closed. Empty and zero state: a profile with no headline shows the old value as empty, N/A as a separate scenario. Boundaries: a suggested value over a section's limit is covered by assumption 8, N/A as a separate scenario. Invalid input: an email or link the owner types is checked by the Profile section's own rules, covered by the earlier profile story, N/A here. Duplicates: a suggested draft address that is already taken is refused on Approve with the Posts section's message, covered by the earlier post story, N/A here. State and lifecycle: a profile or post changed after the proposal was shown is refused on Approve and nothing is overwritten, covered by the earlier stories, N/A here. Persistence failure: a failed save keeps the proposal and changes nothing, as in the earlier stories, N/A here. Navigation and interruption: leaving the page or closing it mid-conversation discards the proposal and saves nothing, N/A here. Offline and time: the date rule is assumption 4, N/A as a separate scenario. Presentation at 375 px: the "Suggested" mark and long suggested text wrap on the card with no sideways scrolling, and the mark is a word, never colour alone, N/A as a separate scenario. Multi-actor: only the signed-in owner can use the chat, enforced by the first assistant slice, N/A here. [auto]

## Out of Scope

- Suggesting the profile's name, email, resume link, social links or photo
- Setting a post's status, publishing or unpublishing a post, or setting a cover image
- Reading existing posts or the saved profile to shape a suggestion
- Suggesting fields for certifications, experience, projects, tech stack, tasks, study notes or subscriptions (other slices)
- Editing a suggested value directly on the card

## Deferred

- Matching the tone of the owner's earlier posts or profile text — deferred because it needs their text sent to Anthropic, which the intent excludes
- Writing a full post body with the owner's real facts — deferred until the owner finds outlines useful, because it raises the risk of invented details
