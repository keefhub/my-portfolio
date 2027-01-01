# CMS Panel Shell

```gherkin
Feature: Admin panel shell with a side menu, a phone bottom bar and an Overview
  As the owner
  I want the panel to show every section and its entry count and let me move between them at a desk or on a phone
  So that I can reach any part of my content quickly without a stack of identical buttons

  Scenario: Owner sees every section with its entry count at desk width
    Given the owner is signed in on a screen 1280 pixels wide
    And the site has 3 experience entries, 2 projects, 0 certifications, 4 tech stack categories and 5 posts
    When the owner opens the admin panel
    Then the owner should see the Overview open
    And a side menu should list "Overview", "Profile", "Experience", "Projects", "Certifications", "Tech stack", "Posts" and "Images" in that order
    And the menu should show the counts 3, 2, 0, 4 and 5 beside "Experience", "Projects", "Certifications", "Tech stack" and "Posts"

  Scenario: Owner chooses a section from the side menu
    Given the owner is signed in on a screen 1280 pixels wide and the Overview is open
    When the owner chooses "Experience" in the side menu
    Then the owner should see the Experience section
    And "Experience" should be marked as the current section in the menu
    And the other menu items should stay in place

  Scenario: Owner reaches every section on a phone
    Given the owner is signed in on a screen 375 pixels wide
    When the owner opens the admin panel
    Then a bottom bar should offer the main sections
    And the owner should be able to open a menu that lists all eight sections with their counts
    And choosing any section from the bar or the menu should open it
    And no panel screen should scroll sideways

  Scenario Outline: Someone who is not the owner sees no content
    Given a visitor is <state>
    When the visitor opens the admin panel address
    Then the visitor should see "<message>"
    And the visitor should see no section menu, no counts and no entries

    Examples:
      | state                                    | message                                              |
      | not signed in                            | Sign in with Google                                  |
      | signed in with an account that is not the owner's | This account is not allowed to use the admin panel. |

  Scenario: The counts cannot be loaded
    Given the owner is signed in
    And the site's content cannot be read from the database
    When the owner opens the admin panel
    Then the owner should see "The counts could not be loaded."
    And the menu should still list all eight sections
    And no count should be shown as 0

  Scenario: Every panel screen reads correctly in the light and the dark theme
    Given the owner is signed in on a screen 1280 pixels wide
    When the owner switches between the light theme and the dark theme
    Then the Overview, the side menu and every section should keep readable text and visible borders in both themes
    And the same should hold on a screen 375 pixels wide

  Scenario: The public site is unchanged and loads no panel code
    Given the owner has changed the panel's layout
    When a visitor opens the home page, the blog, "/rss.xml" and "/sitemap.xml"
    Then each should show the same content as before
    And none of them should load any panel or sign-in code
```

## Assumptions

1. After signing in, the owner lands on the Overview, and a reload returns to the Overview, not to the last section. [auto]
2. The Overview shows a greeting, and each section as a card with its name, its count where it has one, and a link to open it. The list of changes not yet live and the last publish time belong to `cms-publish-tracking`. [auto]
3. Only the five list sections (Experience, Projects, Certifications, Tech stack, Posts) show a count. Profile, Overview and Images show none. The Posts count includes drafts. [auto]
4. The menu entry is "Posts", as the intent names it, instead of today's "Blog posts". Tests that look for "Blog posts" are updated to find "Posts" and check the same behaviour. [human: intent §6, §4]
5. The counts come from the lists the panel already reads (Decision 6 of the decomposition) and are read when the panel opens and again when the owner returns to the Overview or changes section, so a count follows an add or a delete without a reload. [auto]
6. When the counts cannot be read, the sections stay reachable and the counts show as unavailable, never as 0, because 0 is a true answer for an empty section. [auto]
7. Publish stays reachable in the top bar at every width, and Sign out stays in the menu. Their behaviour is unchanged by this story. [auto]
8. At 375 pixels the bottom bar holds the Overview and the most used sections, and a "Menu" control opens the full list of all eight. Which sections sit on the bar is settled in the spec from the sketch. [auto]
9. A panel screen means every section the panel shows today, in its current form. This story lays out the shell around them and does not redesign their contents. [auto]
10. The panel uses only the colour tokens in `globals.css`, with a light and a dark value for any new one. [human: intent §5]
11. Tests of earlier admin features are updated to find controls in the new layout, and each checks the same behaviour as before. None is removed, skipped or weakened. [human: intent §4]
12. Edge-case sweep, all ten categories closed. (1) Empty and zero state: covered by the 0 certifications count in the first scenario. (2) Boundaries and precision: N/A — counts are whole numbers shown as they are, with no limit or rounding. (3) Invalid and malformed input: N/A — the shell takes no typed input. (4) Duplicates and collisions: N/A — a section appears once in the menu, and choosing the current section again only keeps it open. (5) State and lifecycle conflicts: N/A — counts are read again on return to the Overview or on a section change (Assumption 5), so a count never stays stale. (6) Persistence failure: covered by "The counts cannot be loaded". (7) Navigation and interruption: covered by "Owner chooses a section from the side menu" and Assumption 1 (a reload returns to the Overview). (8) Offline and time: N/A — the shell shows no dates or times, and a lost connection is the unreadable-counts case already covered. (9) Presentation and scale: covered by the 375 pixel, light and dark theme scenarios. (10) Multi-actor and permissions: covered by "Someone who is not the owner sees no content". [auto]

## Out of Scope

- The search box in the top bar (`cms-global-search`)
- Entry tables and cards, and the post status filter (`cms-entry-lists`)
- The count of changes not yet live, the overview list of them and the last publish time (`cms-publish-tracking`)
- The saved or unsaved indicator and the leave guard when switching section (`cms-editor-save-state`)
- Any change to what visitors see
- Other users, invited editors or permission levels

## Deferred

- Keeping the current section in the address so that a reload or a back press returns to it, deferred until the owner asks for it; the Overview is the one landing screen
- A count on the Images section, deferred to `cms-image-gallery`, which reworks that screen
