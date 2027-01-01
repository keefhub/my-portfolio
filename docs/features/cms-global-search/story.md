# Search Every Section From The Top Bar

```gherkin
Feature: Search every section from the top bar
  As the site owner
  I want to type part of an entry's title in the panel search and open the match
  So that I can reach any entry without browsing section by section

  Scenario: Owner finds an entry in another section and opens it
    Given the owner is signed in and viewing the Overview
    And the Posts section has a post titled "Keeping the last good copy"
    When the owner types "last good" in the top bar search
    Then the results should list "Keeping the last good copy" with the section name "Posts"
    When the owner chooses that result
    Then the editor for "Keeping the last good copy" should open

  Scenario: Results from several sections are labelled by section and status
    Given the Projects section has a project titled "Greenhouse"
    And the Posts section has a published post titled "Greenhouse notes"
    And the Posts section has a draft post titled "Greenhouse plan"
    When the owner types "greenhouse" in the top bar search
    Then the results should list all three entries
    And each result should show its section name
    And the draft post should show "Draft"

  Scenario: Search matches any part of a title, ignoring case
    Given the Experience section has an entry titled "Software Engineer, Halden Freight"
    When the owner types "HALDEN" in the top bar search
    Then the results should list "Software Engineer, Halden Freight"

  Scenario: Search finds no entry
    Given no entry has "zzz" in its title
    When the owner types "zzz" in the top bar search
    Then the owner should see "No entries match "zzz""
    And the owner should see no results

  Scenario: Owner searches and opens an entry on a phone
    Given the owner is signed in and the screen is 375 pixels wide
    When the owner chooses the search button in the top bar
    Then the search field should open
    When the owner types "last good" and chooses the result "Keeping the last good copy"
    Then the editor for "Keeping the last good copy" should open
    And the screen should not scroll sideways

  Scenario: Owner searches and opens an entry using only the keyboard
    Given the owner is viewing any panel screen and no field has focus
    When the owner presses "/"
    Then the cursor should be in the top bar search field
    When the owner types "last good", presses the down arrow and presses Enter
    Then the editor for "Keeping the last good copy" should open
    When the owner returns to a panel screen, presses "/", types "last good" and presses Escape
    Then the results should close
    And the search field should be empty

  Scenario: Search cannot be used without the owner's sign-in
    Given a visitor who is signed out, or signed in with another Google account, opens the panel's address
    Then the visitor should see no search field
    And no entry title from any section should appear on the screen
```

## Assumptions

1. Search covers the entries of Experience, Projects, Certifications, Tech stack and Posts, matched on the title each list shows (for Experience the role and company, for Tech stack the category name). The Profile is one record and Images have no titles, so neither is searched. [auto]
2. A match is any entry whose title contains the typed text, ignoring case and any spaces at either end of the text. Words are not matched separately and misspellings are not corrected. [auto]
3. Search runs in the browser over the lists the panel already loaded for the section counts; it adds no new request and no new storage. A save, add or delete in the panel is reflected in the next search without a reload. [auto]
4. An empty or spaces-only search shows no results and no message. [auto]
5. Results appear under the search field as the owner types, up to 8 at a time, ordered by section in the menu's order and then by the entry's order in its section. When more than 8 entries match, the panel shows "Keep typing to narrow the results". [auto]
6. A result shows the entry's title, its section name and, for a post, Draft or Published. Two entries with the same title are told apart by their section name. [auto]
7. Choosing a result opens that entry's editor directly, the same one opened from the section's list. Draft posts are searchable because only the owner sees the panel. [auto]
8. If a section's list could not be loaded, search shows "Some sections could not be searched: <section names>" above the results, and entries of that section are not listed. The panel does not show "No entries match" for a section it could not read. [auto]
9. The "/" shortcut works only when no field or editor has focus, so typing "/" in an entry never opens search. [auto]
10. Choosing a result while the current editor has unsaved changes follows the leave check that the editor's save state slice adds. Until that slice exists, no check applies. [auto]
11. The result list closes after a result is chosen, when Escape is pressed, or when the owner chooses outside it. The typed text is cleared on choosing a result and on Escape. [auto]
12. At 375 pixels the search field opens from a search button in the top bar and spans the bar's width, so Publish and the menu stay reachable once it closes. [auto]
13. The signed-out and other-account view is the panel's existing one; this feature adds nothing that appears before the owner check passes. [human: intent §5]
14. Search results, the typed text and the lists behind them are never stored in the browser between visits and never reach the public site. [auto]
15. Edge-case sweep. Empty and zero state: covered by the no-match scenario and assumption 4 (empty search); a section with no entries simply adds none. Boundaries: covered by assumption 5 (8 results and the narrowing message) and assumption 2 (spaces at either end trimmed). Invalid input: covered by assumption 2, since any typed text is matched as plain text, never as a pattern, and an empty search is covered by assumption 4. Duplicates: covered by assumption 6, same titles are told apart by section name. Lifecycle: covered by assumption 3, a save, add or delete is reflected in the next search; an entry deleted in another tab is an out-of-scope conflict (one owner). Persistence failure: covered by assumption 8 (a section that could not be loaded) and assumption 14 (nothing is stored). Navigation: covered by the keyboard scenario, assumptions 10 and 11 (leave check, closing on Escape or an outside click). Offline and time: N/A, search computes no date and runs over lists already loaded; a lost connection behaves as an unreachable section under assumption 8. Presentation: covered by the phone scenario and assumption 12, and a result's status is text ("Draft"), not colour alone. Multi-actor: covered by the signed-out scenario and assumption 13; N/A beyond that, one owner. [auto]

## Out of Scope

- Searching the body of a post, an entry's description or any field other than its title
- Searching the Profile fields, image names or the Overview's not-live list
- Fuzzy matching, word-by-word matching and ranking by relevance
- Remembering recent searches or showing suggestions before typing
- A search results page with its own address, so back and forward do not restore a search
- Replacing or editing an entry from the search results
- Searching the public site

## Deferred

- Searching post bodies and other fields: deferred until the owner has so many entries that titles are not enough
- A server-side search endpoint: deferred because titles are small enough to match in the browser for one owner
