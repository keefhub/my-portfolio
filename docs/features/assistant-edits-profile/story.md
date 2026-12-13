# Change The Profile From The Overview Chat

```gherkin
Feature: Change the profile from the Overview chat
  As the site owner
  I want to type a plain instruction in the Overview chat that changes my profile
  So that rewording my headline or about text takes one sentence and one Approve instead of opening the form

  Scenario: Owner rewords the headline and sees the old and new text before anything is saved
    Given the owner is signed in and has a saved profile with the headline "Software Engineer"
    When the owner types "change my headline to Full-Stack Engineer" in the Overview chat
    Then the chat should show a proposed change to the profile
    And the card should show the headline as "Software Engineer" before and "Full-Stack Engineer" after
    And the card should list no other field as changed
    And the saved profile should still read "Software Engineer"

  Scenario: Approving the change saves it and keeps a saved version of the old profile
    Given the chat shows a proposed headline change to "Full-Stack Engineer"
    When the owner presses "Approve"
    Then the profile should hold the headline "Full-Stack Engineer"
    And the profile's history should list a saved version with the headline "Software Engineer"

  Scenario: An approved profile change stays off the public site until Publish
    Given the owner approved a proposed headline change to "Full-Stack Engineer"
    When a visitor opens the landing page
    Then the visitor should still see the headline "Software Engineer"
    And the panel's "Not live changes" list should include "Profile"

  Scenario: Owner rejects the proposed change
    Given the chat shows a proposed headline change to "Full-Stack Engineer"
    When the owner presses "Reject"
    Then the profile should still hold the headline "Software Engineer"
    And the profile's history should show no new saved version

  Scenario: Owner asks to change the profile photo, which the assistant does not set
    Given the owner is signed in and has a saved profile
    When the owner types "use the picture from my last upload as my profile photo" in the Overview chat
    Then the chat should say that it cannot change the profile photo
    And no proposed change should appear
    And the saved profile should be unchanged

  Scenario: Owner gives an email address that the profile refuses
    Given the owner is signed in and has a saved profile
    When the owner types "change my email to keith at example" in the Overview chat
    Then the chat should say that the email is not a valid address
    And no proposed change should appear
    And the saved profile should be unchanged

  Scenario: The profile is changed in the Profile section after the proposal was shown
    Given the chat shows a proposed headline change to "Full-Stack Engineer"
    And the owner has since saved the headline "Staff Engineer" in the Profile section
    When the owner presses "Approve"
    Then the owner should see that the profile changed since the proposal was made
    And the profile should still hold the headline "Staff Engineer"

```

## Assumptions

1. The profile fields the assistant can change are name, headline, about paragraphs, email, resume link and social links; the photo is left to the Profile section's image picker, because the assistant has no way to choose an uploaded image (intent §3 puts the image library out of scope). [auto]
2. An edit proposal shows only the fields that change, each as before and after, and every field the instruction does not mention keeps its saved value exactly. [auto]
3. A proposed value is checked against the Profile section's own rules before the card is shown; a value the rules refuse shows the plain refusal in chat and no card, so a card never offers an Approve that would fail. [auto]
4. The assistant never invents a value: a field the instruction does not imply is not touched, and a link or email the owner did not give is not proposed. [human: intent §2.4]
5. Approve saves through the Profile section's normal save, so its saved version is written as for a typed change; Reject and an abandoned card write nothing. [human: intent §5]
6. The assistant creates no profile and never deletes one; with no saved profile or a request to delete it, it says so in chat and points to the Profile section, with no card. When the answer service is unavailable the chat shows the plain message of the first assistant story and the profile is untouched. [auto]
7. If the stored profile differs from the one the proposal was built on when Approve is pressed, nothing is saved and the owner is told, so a proposal never overwrites a newer change; the owner can ask again. [auto]
8. The profile and its history are on no public page until the owner presses Publish; the assistant never presses it and the change appears in the "Not live changes" list like a typed one. [human: intent §5]
9. Two instructions in one message that both target the profile give one card with all the changed fields; an instruction that mixes the profile with another section gets one card per proposal, each approved separately. [auto]
10. Pressing Approve twice quickly saves once, as for every other card. [auto]
11. The instruction and the saved profile are sent to Anthropic's Claude API only, as for every assistant request. [human: intent §2.4]
12. Edge-case sweep, every category closed. Duplicates: N/A, there is one profile, and an instruction that repeats the saved value shows no changed field and no card. Empty state: covered by assumption 6 (no saved profile, no card). Invalid input: covered by the email scenario and assumption 3. Concurrency and stale data: covered by the changed-since scenario and assumptions 7 and 10. Permissions: N/A, the Overview chat is owner-only and a signed-out visitor cannot reach it. Partial failure and offline: a failed or unreachable save shows an error in chat, keeps the card so Approve can be pressed again, and leaves the profile unchanged. Presentation at 375 px: the card shows each changed field as before and after stacked, with no sideways scrolling. Time and dates: N/A, the profile holds no date. Limits: N/A, field lengths are the Profile section's own and are checked as in assumption 3. Visitor impact: covered by the scenario on the public site and assumption 8. [auto]

## Out of Scope

- Changing the profile photo or any image in the library
- Creating or deleting the profile
- Publishing, or anything that changes the public site directly
- Restoring an older saved version of the profile from the chat
- Proposals for sections other than the profile (covered by the other assistant stories)

## Deferred

- Choosing a profile photo from the image library by description. Deferred until the owner asks, because it needs the assistant to read the image library, which the intent excludes.
