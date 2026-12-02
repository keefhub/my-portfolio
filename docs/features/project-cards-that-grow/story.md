# Projects As Cards That Grow

```gherkin
Feature: Projects as cards that grow with their content
  As a visitor reading the landing page on a phone
  I want every project card to show its whole description and its links
  So that I can judge the work without tapping blindly or finding text cut off

  Scenario: Visitor reads a project in full without tapping or hovering
    Given the owner has published a project with a title, a short description, three description lines, two tech tags, a GitHub link and a live demo link
    When the visitor scrolls to Projects on a phone 360 pixels wide
    Then the card should show the title, the short description, all three description lines and both tech tags
    And the card should show "GitHub" and "Live Demo" as visible links
    And the visitor should not need to tap or hover to see any of it

  Scenario: A project with very long text is not cut off
    Given the owner has published a project whose title, description lines and tech tags include very long words and a long web address
    When the visitor views Projects at 360, 390 and 430 pixels wide
    Then the card should grow taller to hold all of the text
    And no text should be cut off by the card's edge
    And the page should not scroll sideways

  Scenario: A project without links or optional parts shows only what was published
    Given the owner has published a project with a title and one description line
    And the project has no short description, no tech tags, no GitHub link and no live demo link
    When the visitor views Projects
    Then the card should show the title and the description line
    And the card should show no empty tags, no empty links and no blank gap where they would be

  Scenario: A project with only one link shows only that link
    Given the owner has published a project with a live demo link and no GitHub link
    When the visitor views Projects
    Then the card should show "Live Demo" as a visible link
    And the card should not show "GitHub"

  Scenario: Project links can be used by touch, keyboard and in both themes
    Given the owner has published a project with a GitHub link
    When the visitor views Projects on a phone in light mode and then in dark mode
    Then the "GitHub" link should be at least 44 pixels tall
    And its text should have a contrast of at least 4.5 to 1 against the card in both themes
    And the visitor should be able to reach it with the keyboard and see which link has focus

  Scenario: Cards sit in a tidy grid and each grows by itself on a laptop
    Given the owner has published three projects of very different text lengths
    When the visitor views Projects on a laptop-width screen
    Then the cards should sit side by side in rows
    And each card should show all of its own text without being cut off
    And a short card should not hide or stretch the text of its taller neighbour

  Scenario: Projects stay hidden when none are published
    Given the owner has published no projects
    When the visitor opens the landing page
    Then the page should show no "Projects" section
    And the menu should have no "Projects" link
```

## Assumptions

1. The card shows everything at once: title, short description, every description line, tech tags and links. There is no flip and no "Click to see details" or "Click to go back" text, because the intent forbids anything hidden behind a tap that visitors may not know to make. [auto]
2. A card's height follows its content, with no fixed height and no inner scroll, so no text is cut off. [human: intent §5]
3. The link labels, the tag text and the project text are the ones the owner published or the site shows today ("GitHub", "Live Demo"); the redesign adds no new words. [human: intent §2.4]
4. Projects keep the order the owner published, and two projects with the same title are both shown, as today. [auto]
5. Cards use the golden-pothos colours, serif title and mono tags from the site frame, in both themes, with no raw colours. [human: intent §5]
6. Any lift or fade on a card applies only on devices that can hover, and animation is switched off for visitors who ask for reduced motion. [auto]
7. Links open in a new tab as they do today. [auto]
8. Empty and zero states, boundaries (the longest text), invalid input, lifecycle (a project later unpublished), navigation (the page is a single scroll with the "Projects" anchor), offline and time (no dates shown), and multi-actor permissions (visitors only, no sign-in) are closed by the scenarios above or are N/A. Invalid input is N/A, because visitors enter nothing here; duplicates are covered by assumption 4; persistence failure is N/A, because the section only reads what the kept page holds and a failed read is the kept-copy behaviour of earlier stories. [auto]
9. The "Projects" menu link already hides when no projects are published; this story keeps that behaviour and does not change the menu. [auto]

## Out of Scope

- The Projects heading style and the page frame, set by the site frame story
- Changing what a project holds, how it is stored or how Publish works
- Images or screenshots on project cards
- Filtering, searching or sorting projects
- Any change to the admin panel

## Deferred

- Collapsing a very long description behind a "Show more" control, until a project's text proves too long to scan
