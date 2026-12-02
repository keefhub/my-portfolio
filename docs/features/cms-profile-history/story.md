# CMS Profile History

```gherkin
Feature: History and restore for the profile
  As the site owner
  I want to open the profile's last saves and restore one
  So that I can go back to an earlier version of my profile without retyping it

  Scenario: Owner opens the profile's history and sees its saved versions
    Given the owner is signed in and has saved the profile 3 times
    When the owner opens the Profile section and chooses "History"
    Then the owner should see 3 saved versions, newest first
    And each version should show the date and time it was saved in UTC

  Scenario: Owner restores an earlier profile version
    Given the owner has saved the profile with the headline "Frontend engineer" and later with the headline "Full-stack engineer"
    And the owner has the history of the profile open
    When the owner chooses "Restore" on the version with the headline "Frontend engineer" and confirms
    Then the Profile editor should show the headline "Frontend engineer"
    And the owner should see "Restored" and the editor should show that the profile is saved
    And the public landing page should still show the headline "Full-stack engineer" until the owner presses Publish
    And the profile should count as a saved change that is not yet live

  Scenario: Owner chooses to stay on the current profile when asked to confirm a restore
    Given the owner has the history of the profile open
    When the owner chooses "Restore" on an earlier version and then cancels the confirmation
    Then the Profile editor should keep showing the current profile
    And the history should list the same versions as before

  Scenario: Owner has unsaved edits in the Profile editor when opening a restore
    Given the owner has typed a new headline in the Profile editor that has not been saved
    And the owner has the history of the profile open
    When the owner chooses "Restore" on an earlier version
    Then the owner should be told that the unsaved edits will be replaced
    And choosing to stay should keep the typed headline and restore nothing

  Scenario: Profile keeps only its last 20 saved versions
    Given the owner has saved the profile 20 times and the oldest version has the headline "First draft"
    When the owner saves the profile once more
    Then the history should list 20 versions
    And no version with the headline "First draft" should be listed

  Scenario: Profile has no earlier saves yet
    Given the owner is signed in and has not saved the profile since this feature began recording versions
    When the owner opens the history of the profile
    Then the owner should see "No saved versions yet"
    And no "Restore" button should be shown

  Scenario: Restore fails and the current profile is kept
    Given the owner has the history of the profile open
    And the saved content cannot be updated right now
    When the owner chooses "Restore" on an earlier version and confirms
    Then the owner should see "The version could not be restored."
    And the Profile editor should keep showing the current profile
    And the history should list the same versions as before

  Scenario: Profile history is not shown to anyone but the owner
    Given a visitor is signed out, or signed in with another Google account
    When the visitor asks for the profile's history or tries to restore a version
    Then nothing from the profile's history should be shown
    And no version should be restored
```

## Assumptions

1. The history panel, its row layout, the "Restore" confirmation and the 20-version limit are the same as for entries and posts (`cms-entry-history`); this story adds the profile as another kind of item and does not redesign them. The version table and its owner-only rules come from that slice and the profile only starts writing to it. [auto]
2. A version is recorded on every successful save of the profile, manual or autosave, and a save whose content equals the latest version adds none. [human: intent §2.4] [auto]
3. Restoring a version rewrites the current profile with that version's content, records it as a new version, and counts as a saved change not yet live. [auto]
4. Restore asks for confirmation each time. If the Profile editor has unsaved edits, the confirmation also says they will be replaced, and cancelling keeps them. [auto]
5. Versions are listed newest first with their save time in UTC; the version holding the current profile is marked as the current one and has no "Restore" button. [auto]
6. The profile has no delete, so its history is never removed; only the 21st save drops the oldest version. [auto]
7. A restored profile can point at an image that was deleted from the library since. It restores as saved, and the profile photo shows whatever the editor already shows for a missing image. [auto]
8. History is read and restored only through admin entry points that check the owner first; nothing from the history is sent to a signed-out or other-account request. [human: intent §5]
9. Profiles saved before this feature have no earlier versions; history starts with the first save after merge. [auto]
10. The history panel meets the panel's 375 pixel and light and dark theme rules by being the shared panel from `cms-entry-history`; this story adds no screen of its own. [human: intent §5]
11. Two tabs or devices saving at once follow the panel's rule that the last save wins; there is no conflict screen. [human: intent §8]
12. Restoring changes only saved content. The public site changes only on Publish. [human: intent §5]
13. Edge-case sweep. Empty and zero state: covered by the "no earlier saves yet" scenario. Boundaries: covered by the 20-version scenario and assumption 2 (a save with unchanged content adds no version). Invalid input: N/A, history takes no typed input; a restore only offers versions the system recorded, and a request for an unknown version is refused without changing anything. Duplicates: covered by assumption 2 (autosave and Save with identical content add one version). Lifecycle: covered by assumption 6 (the profile cannot be deleted) and assumption 9 (profiles saved earlier start with no history). Persistence failure: covered by the restore-fails scenario; a history that cannot be loaded behaves as the shared panel does for entries and posts (assumption 1). Navigation and interruption: covered by the unsaved-edits scenario and the cancelled-confirmation scenario. Offline and time: N/A beyond UTC display (assumption 5); a lost connection behaves as an unreachable database. Presentation: covered by assumption 10. Multi-actor and permissions: covered by the owner-only scenario and assumptions 8 and 11. [auto]

## Out of Scope

- History and restore for experience entries, projects, certifications, tech stack categories and posts (`cms-entry-history`)
- Comparing two versions side by side or showing what changed
- Naming, pinning or deleting single versions
- Keeping more than 20 versions or keeping versions by age
- Restoring a version without confirmation
- Publishing a restored version from the history panel

## Deferred

- Restoring only some fields of a version, deferred until the owner asks for it
- History of images in the library, deferred because images are not edited in the panel
