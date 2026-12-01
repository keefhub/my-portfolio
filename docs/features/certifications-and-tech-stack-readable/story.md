# Certification Links And Tech Stack Readable On The Phone

```gherkin
Feature: Certification links and tech stack readable on the phone
  As a visitor opening thegoldenpothos.xyz on a phone
  I want to see every certification link and every tech stack item without hovering
  So that I can follow a credential and see the owner's tools as easily as on a laptop

  Scenario: Visitor sees every certification link without hovering
    Given the owner has published three certifications and two of them have a link
    When the visitor opens the landing page on a phone and scrolls to "Certifications"
    Then the visitor should see all three certification names
    And the two certifications with a link should each show "View Credential" without any hover
    And tapping one of them should open its credential in a new tab

  Scenario: A certification without a link shows no link text
    Given the owner has published a certification that has no link
    When the visitor opens the landing page and scrolls to "Certifications"
    Then the certification should show its name and badge
    And it should show no "View Credential" text
    And it should not be tappable as a link

  Scenario: Visitor sees every tech stack category and item on the phone
    Given the owner has published tech stack categories, each with several items
    When the visitor opens the landing page on a phone and scrolls to "Tech Stack"
    Then the visitor should see every category title and every item name
    And no item name should be cut off or hidden behind a tap or hover

  Scenario: Very long names stay inside the screen
    Given a certification and a tech stack item each have a name of 80 characters with no spaces
    And the visitor's phone is 360 pixels wide
    When the visitor scrolls through "Tech Stack" and "Certifications"
    Then each long name should wrap or break inside its card
    And the page should not scroll sideways
    And the same should hold at 390 and at 430 pixels wide

  Scenario: Certification links and tech items are easy to tap
    Given the visitor's phone is 360 pixels wide
    When the visitor looks at the certification links and the tech stack items
    Then each certification link should be at least 44 pixels tall and wide
    And no two tappable certification cards should overlap

  Scenario: Text in both sections stays readable in both themes
    Given the visitor opens the landing page and scrolls to "Tech Stack" and "Certifications"
    When the visitor looks at category titles, item names, certification names and "View Credential"
    Then each should have a contrast of at least 4.5 to 1 against its background in light mode
    And each should have a contrast of at least 4.5 to 1 against its background in dark mode

  Scenario: Sections with nothing published do not appear
    Given the owner has published no certifications and no tech stack
    When the visitor opens the landing page
    Then the page should show no "Certifications" section
    And the page should show no "Tech Stack" section
```

## Assumptions

1. "View Credential" is shown on every certification that has a link, at all times and on every screen size, with the arrow it has today. It is no longer revealed by hover. The words are the ones the site shows today. [human: intent §5]
2. A certification card is the link when it has one, and opens in a new tab as it does today. A certification without a link is a plain card. [auto]
3. Tech stack items show their name and icon at all times, as today. Their names are already visible; this story only keeps them readable, inside the screen and on the new colours. [auto]
4. Hover lift, glow and scale effects apply only on devices that can hover, and animation is switched off for visitors who ask for reduced motion. [human: intent §8]
5. Certification links and cards use at least 44 pixels of tap height and width. Tech stack items are not links, so the tap-size rule applies only to the certification links. [human: intent §8]
6. Both sections use the golden-pothos colours, the serif section headings and the mono small text from the site frame, in both themes, with no raw colours and no dark-mode variants. [human: intent §5]
7. Certifications and tech stack items keep the order the owner published, and two with the same name are both shown, as today. [auto]
8. A certification or tech item without an image shows its name alone with no empty gap. [auto]
9. The sections keep hiding themselves when nothing is published, as today; this story does not change the menu. [auto]
10. Empty states are closed by the last scenario and assumption 8. Boundaries (longest name) are closed by the fourth scenario. Invalid input is N/A, because visitors enter nothing here. Duplicates are covered by assumption 7. State and lifecycle (an entry later unpublished) are covered by the kept page showing only what is published. Persistence failure is N/A, because the sections only read what the kept page holds, and a failed read is the kept-copy behaviour of earlier stories. Navigation is N/A, because the sections are part of one scroll and the credential opens in a new tab. Offline and time are N/A, because no dates are shown. Presentation and scale are closed by the fourth, fifth and sixth scenarios. Multi-actor permissions are N/A, because visitors only read and never sign in. [auto]

## Out of Scope

- The page frame, palette and fonts, set by the site frame story
- Changing what a certification or tech stack category holds, how it is stored or how Publish works
- Adding categories, levels or proficiency labels to tech stack items
- Opening credentials inside the site instead of in a new tab
- Any change to the admin panel

## Deferred

- Grouping or filtering certifications by issuer, until the owner holds enough of them to need it
