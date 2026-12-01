# Experience As A Timeline With A Left Rail

```gherkin
Feature: Experience as a timeline with a left rail
  As a visitor reading the landing page on a phone or a laptop
  I want each job in Experience to sit on a timeline rail and open its details in place
  So that I can read every published job in full without hovering, flipping cards or losing text

  Scenario: Visitor sees every published Experience entry on a rail down the left
    Given the owner has published 3 Experience entries
    When the visitor opens the landing page and scrolls to "Experience"
    Then the 3 entries should be listed one under another along a rail on the left
    And each entry should show its year, its duration, its title, its company and its description
    And the section heading "Experience" should be set in Fraunces

  Scenario: Visitor opens an entry's details in place
    Given the owner has published an Experience entry with 4 detail points
    When the visitor taps that entry's "Show details" control
    Then all 4 detail points should appear under the entry's description
    And the other entries should stay where they are on the rail, still showing their descriptions
    And the control should now read "Hide details"

  Scenario: Visitor closes an entry's details again
    Given the visitor has opened the details of an Experience entry
    When the visitor taps "Hide details"
    Then the detail points should disappear
    And the entry's year, duration, title, company and description should still be shown

  Scenario: Entry with no detail points offers nothing to open
    Given the owner has published an Experience entry with no detail points
    When the visitor views that entry
    Then its description should be shown in full
    And the entry should not offer a "Show details" control

  Scenario: Very long text is shown in full on a phone
    Given the owner has published an Experience entry with a 600-character description, a 60-character company name, a title that is a single unbroken 40-character word and 12 detail points
    And the visitor's phone is 360 pixels wide
    When the visitor opens the details of that entry
    Then the whole description, the whole title and company, and all 12 detail points should be readable
    And no text should be cut off by a box of fixed height
    And the page should not scroll sideways
    And the same should hold at 390 and at 430 pixels wide

  Scenario: Timeline stays readable and usable for keyboard and touch in both themes
    Given the visitor opens the landing page in light mode and then in dark mode
    When the visitor moves through the Experience entries using the keyboard only
    Then each "Show details" control should show a visible focus outline and open with Enter or Space
    And each control should be at least 44 pixels tall and wide
    And the rail, the year markers, the titles, the company names and the control labels should each have a contrast of at least 4.5 to 1 in both modes

  Scenario: Section stays hidden when nothing is published
    Given the owner has published no Experience entries
    When the visitor opens the landing page
    Then no "Experience" section, rail or empty heading should be shown
    And the "Experience" link should not appear in the menu
```

## Assumptions

1. Entries keep the order the owner set in the panel, newest or oldest first as published; the rail does not re-sort them. [auto]
2. The details control is a button that toggles in place, one entry at a time independently; opening one entry does not close another. [auto]
3. Details start closed on every load and a reload does not remember which entries were open. [auto]
4. An entry that has no detail points shows its description only and no control, because the description is already the full content. [auto]
5. On a laptop the rail also stays on the left and entries sit to its right; there is no alternating left and right layout. [human: intent §6]
6. The year sits on the rail as a marker, and the duration is shown as text in the entry. Nothing new is added to what an entry shows today. [human: intent §2.4]
7. The existing slide-in animation may remain but must collapse under reduced motion, and no content is hidden by it once the page has loaded. [auto]
8. Hover effects apply only on devices that hover; no information is reachable by hover alone. [human: intent §8]
9. The rail and markers use the golden-pothos tokens from the frame slice, with no raw colour values. [human: intent §5]
10. Opening details is client-side only; with the data unchanged, the page remains a static kept copy. [human: intent §5]
11. Taxonomy sweep. Empty state: closed by the last scenario. Boundaries: closed by scenario 5. Duplicates: two entries with the same title, company or year each get their own place on the rail and open independently; the rail never merges or drops them, and this follows from assumption 2. Invalid input: N/A, because visitors enter nothing here and the owner's entries are validated in the panel by earlier stories. State and lifecycle: an entry unpublished later simply no longer appears after the next Publish, and details start closed on every load (assumption 3); the single-entry and zero-entry cases are closed by the first and last scenarios. Persistence failure: N/A, because the section only reads what the kept page already holds, and a failed database read is the kept-copy behaviour of earlier stories. Navigation and interruption: the page is one scroll with the "Experience" anchor; leaving and coming back, or reloading, closes all details (assumption 3), and keyboard focus stays on the control that was activated. Offline and time: N/A, because opening details is client-side on content already loaded, and no date arithmetic happens (the year and duration are shown as published). Multi-actor: N/A, because visitors only read, there is no sign-in, and nothing is shared between visitors. Accessibility and devices: closed by scenario 6 and assumption 8. [auto]

## Out of Scope

- Changing what Experience entries contain, how the owner edits them or how Publish works
- A "now" entry, a role or location line, or any other new content
- Restyling the header, the hero or any other section
- Any change to the admin panel
- An "expand all" control

## Deferred

- Remembering opened entries across visits, deferred because nobody asked and it needs browser storage
- Linking to a single entry by address, deferred because entries have no addresses today
