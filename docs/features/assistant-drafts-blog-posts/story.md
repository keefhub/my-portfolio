# Assistant Drafts And Changes Blog Posts

```gherkin
Feature: Create, change or delete a blog post from the Overview chat
  As the site owner
  I want to tell the Overview assistant to draft, reword or remove a blog post
  So that routine post edits take one sentence and nothing goes public without my Publish

  Scenario: Owner asks for a new post and it is saved as a draft
    Given the owner is signed in and the Overview chat is open
    And no post has the address "sit-checks-notes"
    When the owner types "write a post titled SIT checks notes about what I verified before release, tag infra"
    Then the chat should show a proposed post with the title "SIT checks notes", the address "sit-checks-notes", the tag "infra" and the status "Draft"
    And the proposed fields the instruction does not imply, such as the cover image, should be shown empty
    When the owner presses "Approve"
    Then the post "SIT checks notes" should appear in the Posts section as a draft
    And "/blog/" should not list "SIT checks notes", before and after the owner presses Publish

  Scenario: Owner asks the assistant to publish a post
    Given the owner is signed in and a draft post "SIT checks notes" exists
    When the owner types "publish the SIT checks notes post"
    Then the chat should say that it cannot publish and that the owner publishes with the Publish button
    And no proposal should be shown
    And the post "SIT checks notes" should still be a draft

  Scenario: Owner changes a named post and sees the old and new text
    Given the owner is signed in and a published post "SIT checks notes" has the excerpt "What I checked before release"
    When the owner types "change the excerpt of SIT checks notes to a one-line summary of the three checks"
    Then the chat should show the old excerpt and the new excerpt side by side
    And the proposal should show the post's status as "Published" and leave it unchanged
    When the owner presses "Approve"
    Then the post should hold the new excerpt
    And a saved version holding the old excerpt should be listed in the post's history
    And "/blog/" should still show the old excerpt until the owner presses Publish

  Scenario: Proposed post address is already taken by another post
    Given the owner is signed in and a post with the address "sit-checks-notes" already exists
    When the owner types "write a post with the address sit-checks-notes about rollback steps"
    And the owner presses "Approve" on the proposed post
    Then the owner should see that the address is already taken
    And the existing post "SIT checks notes" should be unchanged
    And no second post should exist

  Scenario: Owner confirms the deletion of a named post
    Given the owner is signed in and a draft post "SIT checks notes" exists
    When the owner types "delete the SIT checks notes post"
    Then the chat should show the post "SIT checks notes" with its status "Draft" and ask the owner to confirm the deletion
    And the post should still exist
    When the owner presses "Delete"
    Then the post "SIT checks notes" should no longer appear in the Posts section

  Scenario Outline: Owner declines a proposed post change
    Given the owner is signed in and a post "SIT checks notes" exists
    And the owner has asked the assistant to <request>
    When the owner presses "<decline>"
    Then the post "SIT checks notes" should be exactly as it was
    And the chat should say that nothing was saved

    Examples:
      | request                                   | decline |
      | change its title to "SIT release checks"  | Reject  |
      | delete it                                 | Cancel  |

  Scenario: Named post matches no post or more than one post
    Given the owner is signed in and two posts have titles that contain "SIT"
    When the owner types "change the excerpt of the SIT post"
    Then the chat should list the matching posts and ask which one is meant
    And no proposal should be shown
    And no post should change
```

## Assumptions

1. A post made by the assistant is always saved with the status Draft, and no instruction can set it to Published; this is the intent's rule that posts are drafts and the assistant never publishes. [human: intent §2.4, §5]
2. A change to an existing post never alters its status; the proposal shows the status (Draft or Published) so the owner can see what the edit touches. [auto]
3. The proposed address is built from the title in lowercase words joined by hyphens, as the Posts section builds it; the owner can name a different address in the instruction. [auto]
4. The date of a new post is today's Singapore day unless the instruction gives one, and the body is written in Markdown only from what the instruction says; a field the instruction does not imply (excerpt, cover, alt text, featured) is left empty rather than invented. [auto]
5. Approve saves through the Posts section's normal save, so the taken-address refusal, the saved versions and the rule that a draft is never public apply unchanged; the assistant itself writes nothing. [human: intent §2.4, §5]
6. A deleted post is removed through the Posts section's normal delete, only after the owner presses "Delete" on the card that names it; the confirmation shows the title and status. [human: intent §2.4, §5]
7. A post is found by its title or address; no match or several matches ask which one is meant, and the assistant never picks one. [auto]
8. The chat, the proposal card, Approve, Reject, the unavailable-service message and the owner-only check are those of the first assistant slice and are not repeated here. [auto]
9. The title and text of the post being named or changed are sent to Anthropic with the instruction and to no other service; a draft or published post is treated the same. [human: intent §2.4]
10. A change to a published post reaches the public site only at Publish, like any saved edit. [human: intent §2.4]
11. Edge-case sweep, all ten categories closed. Empty and zero state: a post with no matching title is covered by the no-match scenario; an empty instruction is refused by the chat of the first assistant slice, N/A here. Boundaries: title, excerpt and body limits are those of the Posts section's normal save, which refuses an over-long value with its own message, N/A here. Invalid input: an address with spaces or capitals is turned into the hyphenated form of Assumption 3, N/A as a separate scenario. Duplicates: covered by the taken-address scenario. State and lifecycle: a post deleted or changed in the Posts section after a proposal was shown is refused on Approve with the normal save's message and nothing is overwritten, N/A as a separate scenario. Persistence failure: a failed save keeps the proposal on screen and says nothing was saved, as in the first assistant slice, N/A here. Navigation and interruption: leaving the chat discards an unapproved proposal and saves nothing, N/A here. Offline and time: a new post's date is today's Singapore day (Assumption 4), and the unavailable-service message is the first slice's, N/A here. Presentation at 375 px: the proposal card is the first slice's card and shows long titles and old/new text wrapped without sideways scrolling, N/A here. Multi-actor: only the signed-in owner can use the chat, enforced by the first slice, N/A here. [auto]

## Out of Scope

- Publishing a post, or changing a post's status from Draft to Published
- Unpublishing a published post
- Uploading or choosing images for a cover or inside the body
- Restoring an older saved version of a post from the chat
- Changing several posts with one instruction
- Reading or summarising a post for the owner without changing it

## Deferred

- Writing a long post body from a short brief with the owner's own facts — deferred until the owner finds short drafts useful, because it raises the risk of invented details
- Setting a post as featured from the chat — deferred, as it changes what the blog page leads with
