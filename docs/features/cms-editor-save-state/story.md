# Editor Save State And Leave Guard

```gherkin
Feature: See whether an entry is saved, and never lose edits by leaving
  As the site owner
  I want the editor to show whether my changes are saved and to ask before I leave with unsaved changes
  So that I never lose edits by navigating away, reloading or closing the tab

  Scenario: Owner sees the editor change from saved to unsaved as they type
    Given the owner is signed in on a phone 375 pixels wide and has opened the Experience entry "Acme" for editing
    Then the owner should see "Saved" in the editor
    When the owner changes the role to "Lead engineer"
    Then the owner should see "Unsaved changes" in the editor
    And no sideways scrolling should be needed to read it

  Scenario: Owner saves and the editor shows Saved again
    Given the owner has opened the Projects entry "Alpha" and changed its title to "Alpha 2"
    And the owner should see "Unsaved changes" in the editor
    When the owner chooses "Save"
    Then the owner should see "Saved" in the editor
    And the owner should see "Alpha 2" in the Projects list

  Scenario: Owner switches section with unsaved changes and chooses to stay
    Given the owner has opened the Projects entry "Alpha" and changed its title to "Alpha 2"
    When the owner chooses "Certifications" in the menu
    Then the owner should be asked whether to leave and lose the unsaved changes
    When the owner chooses to stay
    Then the owner should still be in the Projects entry "Alpha"
    And the title field should still show "Alpha 2"
    And the owner should see "Unsaved changes" in the editor

  Scenario: Owner switches section with unsaved changes and chooses to leave
    Given the owner has opened the Projects entry "Alpha" and changed its title to "Alpha 2"
    When the owner chooses "Certifications" in the menu
    And the owner chooses to leave
    Then the owner should see the Certifications section
    And the Projects list should still show "Alpha" with its saved title

  Scenario: Owner reloads the panel with unsaved changes
    Given the owner has opened the Posts entry "Hello world" and changed its title to "Hello again"
    When the owner reloads the page
    Then the browser should ask whether to leave the page
    When the owner chooses to stay
    Then the title field should still show "Hello again"

  Scenario: Owner leaves an editor that has nothing unsaved without being asked
    Given the owner has opened the Profile section and has not changed anything
    When the owner chooses "Projects" in the menu
    Then the owner should see the Projects section
    And the owner should not be asked whether to leave

  Scenario: A save that fails keeps the edits and the unsaved warning
    Given the owner has opened the Projects entry "Alpha" and changed its title to "Alpha 2"
    And the entry cannot be saved because the database is unreachable
    When the owner chooses "Save"
    Then the owner should see the message that the entry could not be saved
    And the owner should see "Unsaved changes" in the editor
    And the title field should still show "Alpha 2"
    When the owner chooses "Certifications" in the menu
    Then the owner should be asked whether to leave and lose the unsaved changes
```

## Assumptions

1. The indicator and the leave check apply to every editor that has a Save: the Profile, and an entry or post of Experience, Projects, Certifications, Tech stack and Posts. [human: intent §6]
2. "Unsaved changes" means the form's content differs from the last saved content. Changing a field and then changing it back shows "Saved" again, and then nothing is asked on leaving. [auto]
3. A brand-new entry or post that was never saved shows "Unsaved changes" as soon as the owner has typed anything, and leaving it asks first; an untouched blank new entry does not ask. [auto]
4. Leaving covers the menu, the bottom bar, the list's back control, the search results, any in-app link, reload and closing the tab. The last two use the browser's own prompt, whose wording the page cannot change. [auto]
5. When the owner chooses to leave, the unsaved edits are discarded and nothing is saved. Nothing is kept as a draft in the browser. [auto]
6. The indicator is text, not colour alone, and is announced to a screen reader when it changes. [auto]
7. Edge-case sweep. Empty and zero state: N/A, an editor always shows either an existing entry's saved content or a blank new form. Boundaries: N/A, the state is a yes or no. Invalid input: a refused Save keeps the edits and the indicator reads "Unsaved changes" (the server's message is shown as today). Duplicates: N/A, pressing Save twice runs one save, as today. Lifecycle: covered by the failed-save scenario. Persistence failure: covered by the last scenario; browser storage is not used. Navigation: covered by the section switch and reload scenarios. Offline and time: N/A, no date is computed. Presentation: covered at 375 pixels in the first scenario; both themes follow the shell's token rules. Multi-actor: N/A, one owner, and the last save wins. [auto]
8. The panel's earlier tests are updated only to find the new indicator and prompt; each keeps checking the same behaviour. [human: intent §4]

## Out of Scope

- Saving by itself after the owner stops typing (the next story, `cms-autosave`)
- The saved versions of an entry and restoring one
- How many saved changes are not yet live, and the Publish button
- Keeping unsaved edits across a reload or on another device
- Changing the wording of the browser's own reload and close prompt

## Deferred

- Warning about unsaved changes when two browser tabs edit the same entry, deferred because there is one owner and the last save wins
