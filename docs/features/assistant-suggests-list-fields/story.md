# Assistant Suggests List Fields

```gherkin
Feature: The assistant suggests the wording the owner left out for Experience, Projects and Tech stack entries
  As the site owner
  I want the Overview assistant to fill in the descriptive fields I did not type, show which ones it suggested, and never invent a fact
  So that one short sentence gives a complete entry I can approve without opening the section's form

  Scenario: Owner adds an experience entry and gets a suggested description and detail lines
    Given the owner is signed in and the Overview chat is open
    When the owner types "add a job: Cloud Engineer at Acme Pte Ltd, March 2024 to now" and presses "Send"
    Then the owner should see a proposed Experience entry with the title "Cloud Engineer", the company "Acme Pte Ltd", the start month March 2024 and the current job box ticked, without the mark "Suggested"
    And the proposal should show a description and detail lines, each marked "Suggested"
    And the Experience list should not hold the entry yet
    When the owner presses "Approve"
    Then the Experience list should hold the entry with those values
    And the public site should not show the entry until the owner presses Publish

  Scenario: Owner adds a project and gets a suggested description and tech names but no links
    Given the owner is signed in and the Overview chat is open
    When the owner types "add a project called Greenhouse Monitor, a Raspberry Pi that logs soil moisture" and presses "Send"
    Then the owner should see a proposed project with the title "Greenhouse Monitor" without the mark "Suggested"
    And the proposal should show a short description and tech names, each marked "Suggested"
    And the GitHub link and the demo link should be shown as empty and not marked
    When the owner presses "Approve"
    Then the Projects list should hold the project with the GitHub link and the demo link empty

  Scenario: Owner adds a tech stack category and gets suggested tool names without icons
    Given the owner is signed in and the Tech stack has no category "Cloud"
    When the owner types "add a tech stack category Cloud" and presses "Send"
    Then the owner should see a proposed category "Cloud" without the mark "Suggested"
    And the proposal should show tool names marked "Suggested"
    When the owner presses "Approve"
    Then the category "Cloud" should hold those tools, each with no icon

  Scenario: Owner adds a certification and nothing beyond the owner's words appears
    Given the owner is signed in and the Overview chat is open
    When the owner types "add a certification AWS Cloud Practitioner" and presses "Send"
    Then the owner should see a proposed certification named "AWS Cloud Practitioner"
    And the link and the badge should be shown as empty
    And the proposal should show no value marked "Suggested"
    When the owner presses "Approve"
    Then the Certifications list should hold the certification with the link and the badge empty

  Scenario: Owner leaves out a job start month and the assistant asks instead of guessing
    Given the owner is signed in and the Overview chat is open
    When the owner types "add a job: Cloud Engineer at Acme Pte Ltd" and presses "Send"
    Then the chat should ask one short question for the start month
    And no proposal should be shown and the Experience list should not change
    When the owner replies "March 2024"
    Then the owner should see a proposed entry with the start month March 2024 without the mark "Suggested"

  Scenario: Only the owner's messages and the board's tag names leave the site for these suggestions
    Given the Experience, Projects, Tech stack and Certifications lists each hold entries with descriptions, links and detail lines
    When the owner types "add a project called Greenhouse Monitor" and presses "Send"
    Then the request to the answer service should carry no title, description, link, detail line or tool of any existing entry
    And it should carry no company, badge or month of any existing entry

  Scenario: Answer service is unavailable
    Given the answer service is unavailable
    When the owner types "add a project called Greenhouse Monitor" and presses "Send"
    Then the owner should see a plain message that the assistant could not prepare a proposal
    And the Projects list should hold no new project
```

## Assumptions

1. Judgement fields are: for an Experience entry, the description and the detail lines; for a project, the short description and the tech names; for a tech stack category, the tool names. A certification has none, because its name, link and badge are all facts the owner supplies, so a certification add shows no suggestion and stays as it is today. This reads intent §2.4 literally (judgement fields only) and follows the owner's ruling that amended intent §6 line 3: a certification add shows only what the owner typed, and no certification field is filled or marked. [human: intent §6]
2. Facts are never suggested: titles, company names, start and end months, the current-job box, GitHub and demo links, certification names, links and badges. A fact the instruction does not give is left empty, and when the entry cannot be saved without it (an Experience start month, a name) the assistant asks one short question, using the question turn of `assistant-asks-when-unsure`, which this slice assumes exists since no spec for it is on disk yet. [human: intent §5]
3. The mark "Suggested" is the shared mark that `assistant-suggests-task-fields` builds. A value counts as typed when the instruction or a later reply states it; every other value carries the mark. A value the owner dictates in a reply stops being marked. [human: intent §5]
4. Suggestions apply to adding an entry only. A change instruction keeps every field it does not name at its current value, so nothing is left out to suggest; the existing rule that a rewrite adds no other facts still holds. This does not narrow intent §1, because a change never leaves a field empty. [auto]
5. Suggested tech and tool names are plain names with no icon, as a tool added from the chat has none today, and the assistant never picks from the image library. [auto]
6. A suggestion the section cannot hold is shown marked and cannot be approved, as a typed value is today. [auto]
7. The suggestions come from the instruction and the section's own fields only. Nothing from existing entries is sent for them, so a suggestion is general wording, not the owner's earlier style. Only the instruction text, the date and the tag names go out, plus the earlier chat turns the follow-up slice defines. [human: intent §5]
8. Empty and zero state: an empty list gets the same suggestions; nothing in the list is needed. [auto]
9. Boundaries: suggested text follows the section's existing length and count limits. [auto]
10. Invalid input: an empty instruction is refused as today, and a badly formed answer from the service gives the same plain message as an unavailable service. [auto]
11. Duplicates: a name that already exists is handled by the section's existing rules at Approve; pressing Approve twice saves one entry. [auto]
12. State and persistence: a failed save after Approve keeps the proposal on screen with the earlier message, and a list changed in another tab is read again on Approve, as before. [auto]
13. Navigation: closing or reloading the page loses the chat and the proposal and saves nothing. [human: intent §2.4]
14. Offline and time: the only date in this slice is a typed month, which the assistant never works out itself. [human: intent §8]
15. Presentation: the mark is text, not colour alone, long text wraps, and the card fits a 375 px phone. [auto]
16. Multi-actor: only the owner uses the route; a second tab has its own chat. [human: intent §5]

## Out of Scope

- Suggestions for tasks, the profile, blog posts, study notes and subscriptions (other slices)
- Editing a field directly on the proposal card
- Suggesting a link, badge, month, company, certification name or any other fact
- Choosing an icon from the image library
- Suggestions shaped by the content of existing entries
- Adding several entries from one instruction
- Publishing, or storing the chat

## Deferred

- Suggestions when changing an existing entry, such as adding detail lines to a job — deferred until the owner asks for it
- Matching the owner's earlier wording in other entries — deferred, since the intent sends no entry content for suggestions
