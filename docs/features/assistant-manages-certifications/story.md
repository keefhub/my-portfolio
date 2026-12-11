# Assistant Manages Certifications

```gherkin
Feature: Add, change or delete a certification from the Overview chat
  As the site owner
  I want to type a plain instruction about a certification into the Overview chat
  So that I can add, reword or remove one after seeing the exact change, without opening the Certifications section

  Scenario: Owner adds a certification from one instruction
    Given the owner is signed in and the Certifications list does not hold "AWS Solutions Architect"
    When the owner types "Add my AWS Solutions Architect cert, link https://example.com/aws-sa, badge /certs/aws.png"
    Then the chat shows a proposed new certification with the name "AWS Solutions Architect", the link "https://example.com/aws-sa" and the badge "/certs/aws.png"
    And no certification has been added yet
    When the owner presses "Approve"
    Then "AWS Solutions Architect" appears in the Certifications list with exactly those values
    And the proposal card says it is saved

  Scenario: An added certification stays off the public site until Publish
    Given the owner has approved a new certification "AWS Solutions Architect" through the chat
    When a visitor opens the home page before the owner presses "Publish"
    Then the Certifications section does not show "AWS Solutions Architect"
    And the owner's Not live list shows the certification as not yet published

  Scenario: Owner changes a certification and sees the old and new values
    Given the Certifications list holds "AWS Cloud Practitioner" with the link "https://example.com/old"
    When the owner types "Change the link on my AWS Cloud Practitioner cert to https://example.com/new"
    Then the chat shows the link as "https://example.com/old" before and "https://example.com/new" after
    And the name and badge are shown as unchanged
    When the owner presses "Approve"
    Then the certification holds the link "https://example.com/new"
    And the certification's saved versions include one with the link "https://example.com/old"

  Scenario: Owner rejects a proposed certification change
    Given the chat shows a proposed new certification "AWS Solutions Architect"
    When the owner presses "Reject"
    Then the Certifications list is exactly as it was
    And the proposal card says it was rejected

  Scenario: Owner deletes a named certification after confirming
    Given the Certifications list holds "AWS Cloud Practitioner"
    When the owner types "Delete my AWS Cloud Practitioner cert"
    Then the chat shows a proposed deletion naming "AWS Cloud Practitioner" with its link and badge
    And the certification is still in the list
    When the owner presses "Approve" and then confirms the deletion of "AWS Cloud Practitioner"
    Then "AWS Cloud Practitioner" is no longer in the Certifications list
    And the public Certifications section is unchanged until the owner presses "Publish"

  Scenario: Owner cancels the confirmation of a deletion
    Given the chat shows a proposed deletion of "AWS Cloud Practitioner" and asks the owner to confirm
    When the owner cancels the confirmation
    Then "AWS Cloud Practitioner" is still in the Certifications list unchanged
    And no saved version or other entry has changed

  Scenario: The instruction names no certification or more than one
    Given the Certifications list holds "AWS Cloud Practitioner" and "AWS Solutions Architect"
    When the owner types "Delete my AWS cert"
    Then the chat asks which certification is meant and lists "AWS Cloud Practitioner" and "AWS Solutions Architect"
    And no proposal is shown and nothing is changed

  Scenario: Owner gives a detail a certification does not hold
    Given the owner is signed in
    When the owner types "Add my AWS Solutions Architect cert, issued March 2026"
    Then the chat shows a proposed certification with the name "AWS Solutions Architect" and the link and badge empty
    And the chat says in plain words that a certification holds no issue date, so "March 2026" is left out
    And "Approve" is not available until the link and badge have valid values
```

## Assumptions

1. A certification holds a name, a credential link and a badge image, and nothing else (the Certifications section's own fields). The intent's "description" and "issued March 2026" have no field here, so a description change is a change to the name, link or badge, and a date is named in the reply and left out, never put into another field. [auto]
2. The proposal is checked against the Certifications section's own rules before it is shown: the name is required, the link starts with `https://`, the badge is an image path starting with `/` or a web address. A proposal that fails them is shown with the field marked, "Approve" is unavailable, and the owner fixes it by typing a follow-up in the chat. Nothing is guessed to fill a gap. [auto]
3. The assistant never picks or uploads an image; it uses only a badge path the owner types, and the image library is untouched. [human: intent §3]
4. Approve saves through the Certifications section's existing save, so a new certification is added at the end of the list, an edit keeps the entry's place, and each save records a saved version of the old values as any edit does. [human: intent §2.4]
5. A delete needs "Approve" and then a second confirmation naming the certification; this matches the confirmation the Certifications section already asks before a removal. [human: intent §2.4]
6. A named certification is matched ignoring capitals and surrounding spaces; no match or several matches means the chat asks which one and proposes nothing. [auto]
7. The assistant never presses Publish and no public page changes from an approved add, edit or delete. [human: intent §5]
8. Taxonomy sweep. Empty and zero: an empty list is handled by the add scenario and the "no certification named" case. Boundaries: name and link lengths are the section's own rules, no new limit. Invalid input: scenario 8 and assumption 2. Duplicates: adding a name that is already in the list is allowed, as the section allows it, and the card shows the existing entry's name in the chat so the owner sees it; no new rule. State conflicts: a certification deleted in another tab before Approve gives the section's own "not found" answer and the card says the change could not be saved. Persistence failure and an unavailable answer service: slice `assistant-adds-task` settles the plain message and "nothing saved"; the same holds here. Navigation: the chat lives in the open page, so a reload loses an unapproved proposal and saves nothing. Offline and time: N/A, no date or time is read or written for a certification. Presentation: the card is readable at 375 pixels wide, like every panel screen. Multi-actor: only the owner, checked before anything is read or sent, as slice `assistant-adds-task` builds. [auto]

## Out of Scope

- Uploading or choosing images, and any change to the image library
- Reordering certifications
- Changing several certifications from one instruction
- Publishing, or any change to the public site
- Adding an issue date or description field to certifications

## Deferred

- Experience, projects and tech stack entries, which follow in `assistant-manages-other-lists`
