# Golden-Pothos Palette, Fonts And Page Frame

```gherkin
Feature: Golden-pothos palette, fonts and page frame
  As a visitor opening thegoldenpothos.xyz on a phone or a laptop
  I want calm green and gold colours, warm serif headings and a header and footer that fit my screen
  So that the site feels considered and every word of it is comfortable to read in light and dark mode

  Scenario: Visitor sees the golden-pothos palette in light mode
    Given the visitor's theme is light
    When the visitor opens the landing page
    Then the page background should be the warm paper colour "#f7f5ef"
    And the body text should be the deep ink colour "#1f2a22"
    And links and buttons should use the pothos green "#356b44" with the gold "#8a6d12" as the second accent

  Scenario: Visitor sees the golden-pothos palette in dark mode
    Given the visitor's theme is dark
    When the visitor opens the landing page
    Then the page background should be the dark paper colour "#121714"
    And the body text should be the light ink colour "#e7ece6"
    And links and buttons should use the pothos green "#8fc79c" with the gold "#e3c96b" as the second accent

  Scenario: Visitor sees headings in the serif and the rest in the sans and mono faces
    Given the visitor opens the landing page and then a blog post
    Then the section headings, the owner's name and the post title should be set in Fraunces
    And body text should be set in Geist
    And dates, tags and code should be set in Geist Mono

  Scenario: Text, links and buttons stay readable in both themes
    Given the visitor opens the landing page
    When the visitor looks at body text, links, button labels and header and footer text
    Then each should have a contrast of at least 4.5 to 1 against its background in light mode
    And each should have a contrast of at least 4.5 to 1 against its background in dark mode

  Scenario: Visitor uses the header and footer on a phone
    Given the visitor's phone is 360 pixels wide
    When the visitor opens the landing page, the blog list and a blog post
    Then the header should offer the site name, the theme switch and a menu button, each at least 44 pixels tall and wide
    And the page should not scroll sideways
    And the same should hold at 390 and at 430 pixels wide

  Scenario: Visitor opens the menu on a phone and follows a link
    Given the visitor's phone is 360 pixels wide
    When the visitor opens the menu and chooses "Blog"
    Then the visitor should land on the blog list
    And the menu should be closed

  Scenario: Visitor switches theme and the choice is kept
    Given the visitor has the dark theme saved from an earlier visit
    When the visitor opens the landing page
    Then the page should appear dark from the first paint with no light flash
    When the visitor chooses "Switch to light mode"
    Then the page should turn light
    And reloading the page should keep it light

  Scenario: The admin panel looks the same as before the redesign
    Given the owner is signed in
    When the owner opens the admin panel in light mode and in dark mode
    Then the panel's colours, headings and fonts should be the ones it showed before the redesign
    And none of the green and gold palette should appear in the panel
```

## Assumptions

1. The palette is the one in intent §8: paper, ink, pothos, leaf wash, gold, gold wash, blush wash and line, in a light and a dark value each; Scenario 1 and 2 assert the page, text and accent colours and the remaining washes follow the proposal. [human: intent §8]
2. The first accent is the pothos green and the second is the gold; where the proposal pairs a wash with an accent, the pair is used only if it also meets 4.5 to 1. [auto]
3. Where a proposal colour fails 4.5 to 1 for a text use, a darker or lighter shade of the same hue is used for that text, since the contrast rule outranks the exact hex. [human: intent §5]
4. The header and footer keep the links, labels and menu entries they show today; the redesign adds no text of its own. [human: intent §2.4]
5. The theme switch keeps its current behaviour: the saved choice wins, and with nothing saved or storage blocked the site follows the visitor's system setting for that visit only. [auto]
6. The admin panel keeps its look through its own colour values equal to today's; this story asserts only the outcome, not how it is achieved. [human: intent §8]
7. The 44 pixel minimum applies to every tappable control in the header and footer, and hover-only effects apply only on devices that can hover. [auto]
8. Public pages stay static kept copies and `npm run build` still passes; this is checked at the build gate, not by a scenario a visitor can see. [human: intent §5]
9. Fraunces is served from the site itself, like Geist, so there is no request to another site at view time. [human: intent §4]
10. Taxonomy sweep. Empty state: with no profile and no posts the header still shows the site name, the theme switch and the menu button, and the menu lists only the links to sections that exist today (scenarios 5 and 6). Boundaries: scenario 5 at 360, 390 and 430 pixels; a very long site name or menu entry wraps or truncates inside the header and never scrolls the page sideways. Invalid input: N/A, the visitor enters nothing. Duplicates: N/A, each header and footer link appears once. State and lifecycle: scenario 7 (saved theme) and scenario 6 (the menu closes after a link is chosen). Persistence failure: N/A, no data is written; blocked storage is covered by Assumption 5. Navigation and interruption: scenario 6; pressing back after choosing a menu link returns to the page with the menu closed. Offline and time: N/A, fonts are served from the site (Assumption 9) and nothing depends on the date. Presentation and scale: scenarios 3, 4 and 5; hover-only effects apply only where hover exists (Assumption 7). Multi-actor: N/A, the page is read-only and the same for every visitor. [auto]

## Out of Scope

- The hero, polaroid and About layout (`hero-polaroid-and-about`)
- Experience, Projects, Certifications, Tech Stack and blog layouts (their own slices)
- Any change to the admin panel's look, layout or behaviour
- New text, a role or location line, or new header or footer content
- Any change to what content exists, how it is stored, or how Publish works

## Deferred

- Looking at the result on a real phone — the owner does this on the SIT site (intent §7)
