# Hero With Tilted Polaroid And About

```gherkin
Feature: Hero with tilted polaroid and About
  As a visitor opening thegoldenpothos.xyz on a phone or a laptop
  I want to see the owner's name and photo as a tilted polaroid at the top, followed by the About text
  So that the first screen feels personal and everything the owner published about themselves is easy to read

  Scenario: Visitor sees the name on the left and the polaroid on the right on a laptop
    Given the owner has published the name "Keith Lim" and a profile photo
    And the visitor's screen is 1280 pixels wide
    When the visitor opens the landing page
    Then the hero should show the name "Keith Lim" in the serif heading face on the left
    And the hero should show the photo as a polaroid on the right
    And the polaroid caption should read "Keith Lim" and nothing else

  Scenario: Visitor sees a tilted square polaroid on a phone
    Given the owner has published the name "Keith Lim" and a profile photo
    And the visitor's phone is 360 pixels wide
    When the visitor opens the landing page
    Then the photo should appear as a polaroid tilted about 3 degrees to the left
    And the photo inside the polaroid should be square
    And the polaroid should sit below the name inside the visitor's screen width
    And the page should not scroll sideways
    And the same should hold at 390 and at 430 pixels wide

  Scenario: Visitor sees no polaroid when no photo is published
    Given the owner has published the name "Keith Lim" and no profile photo
    When the visitor opens the landing page
    Then the hero should show the name "Keith Lim" and the headline
    And no polaroid, empty frame or caption should appear
    And the visitor should see no error message

  Scenario: Visitor sees a tall photo cropped to a square without being stretched
    Given the owner has published a profile photo that is taller than it is wide
    When the visitor opens the landing page
    Then the polaroid should show the photo cropped to a square
    And the people and objects in the photo should keep their proportions

  Scenario: Visitor sees the polaroid and hero text clearly in dark mode
    Given the visitor's theme is dark
    And the owner has published the name "Keith Lim" and a profile photo
    When the visitor opens the landing page
    Then the polaroid paper should stay a warm off-white, slightly dimmed
    And the caption should have a contrast of at least 4.5 to 1 against the polaroid paper
    And the headline and the hero buttons should have a contrast of at least 4.5 to 1 against their backgrounds

  Scenario: Visitor still reaches every hero button and link on a phone
    Given the owner has published a headline, a resume link and three social links
    And the visitor's phone is 360 pixels wide
    When the visitor opens the landing page
    Then the visitor should see the headline in full
    And the visitor should see "View My Work", "About Me", the resume link and all three social links
    And each button and link should be at least 44 pixels tall and wide
    When the visitor chooses "About Me"
    Then the page should move to the About section

  Scenario: Visitor reads a long About text and a long name on a phone
    Given the owner has published a name of 60 characters with no spaces and three About paragraphs of 200 words each
    And the visitor's phone is 360 pixels wide
    When the visitor opens the landing page and scrolls to "About Me"
    Then the visitor should see all three paragraphs in full
    And no text should be cut off by a box of fixed height
    And the page should not scroll sideways
```

## Assumptions

1. The polaroid is the only place the profile photo appears. The About section shows text only, and the photo and decorative frames it shows today are removed, so the photo is not shown twice. [auto]
2. The polaroid caption is the owner's name exactly as published, and nothing else: no role, location or date. [human: intent §3]
3. The polaroid is tilted at a fixed -3 degrees and is the only rotated object on the page. Its square photo is a 1:1 crop of the published photo, centred, never stretched. [human: intent §5, §8]
4. The polaroid paper is warm off-white in both themes, slightly dimmed in dark mode, with a soft green-tinted shadow, all taken from the golden-pothos colours. [human: intent §8]
5. On a phone the hero stacks with the name and its buttons first and the polaroid below. At 768 pixels and wider the name sits on the left and the polaroid on the right. [auto]
6. The hero keeps the greeting, headline, "View My Work", "About Me", social links, resume link and scroll cue it has today, with the same visibility rules (no "About Me" or scroll cue when there is no About text). The slice adds no new text. [human: intent §2.4]
7. When no profile has been saved, the hero and About section stay hidden as they are today; that rule is proved by an earlier feature and not re-asserted here. [auto]
8. Animations that move the page's content on load or scroll are switched off under the visitor's reduced-motion setting; the polaroid's tilt is a still position, not motion. [auto]
9. Hover effects apply only on devices that can hover, so a tap on a phone shows no stuck hover state. [auto]
10. Headings and the owner's name use the serif face and body text the sans face, from the earlier frame feature; this story applies them to its own elements. [human: intent §6]
11. Colours come from the frame feature's tokens only, so contrast in both themes follows its palette rules. [human: intent §5]
12. A photo address that fails to load shows the browser's usual broken-image behaviour inside the polaroid; the owner can fix it by publishing a working photo. [auto]
13. The photo's alternative text keeps saying "Portrait of" followed by the name. [auto]
14. Taxonomy sweep. Each category is closed by a scenario or marked not applicable. [auto]
    - Empty state: scenario 3 (no photo) and Assumption 7 (no profile).
    - Boundaries: scenarios 2, 4 and 7 (three phone widths, tall photo, 60-character name, long About text).
    - Invalid input: N/A — the visitor enters nothing on this page; the owner's text and photo address are validated by the admin panel, and a bad photo address is Assumption 12.
    - Duplicates: N/A — the page shows one profile, one photo and one polaroid; the photo is shown once (Assumption 1).
    - State and lifecycle: N/A — a photo the owner later unpublishes simply stops appearing after the next Publish, which is scenario 3; between publishes the page keeps the last published copy.
    - Persistence failure: N/A — the page reads a kept static copy and has no write; a failed read at renewal keeps the previous copy (proved by an earlier feature), and a broken photo address is Assumption 12.
    - Navigation and interruption: scenario 6 ("About Me" moves to the About section); the hero has no multi-step flow to interrupt.
    - Offline and time: N/A — the page is a kept static copy with no clock-dependent content, and a failed photo load is Assumption 12.
    - Multi-actor: N/A — only the owner publishes and visitors only read; a visitor sees either the old or the new kept copy, never a mix.
    - Accessibility and theme: scenarios 5 and 6, plus Assumptions 8, 9 and 13.

## Out of Scope

- A role line, location line or "now" section, and any other new content
- Changing the Experience, Projects, Certifications, Tech Stack or blog layouts (their own slices)
- Changing how the profile or photo is entered or published in the admin panel
- Cropping or choosing the square area in the panel; the owner publishes a square-friendly photo instead
- A second rotated or decorative object near the polaroid

## Deferred

- Letting the owner choose the crop position of the photo, deferred until a photo crops badly and the owner asks
