# Settings File Drives The Documentation Files

```gherkin
Feature: The factory reads which files count as documentation from the settings file
  As the repository owner
  I want the documentation files listed in the settings file, and the factory's own documents to name all six settings
  So that a new repository can supply its own documentation files and I can see every repository fact in one place

  Scenario: Owner sees the documentation files in the settings file and the gate follows them
    Given the settings file lists "CLAUDE.md", "Reference.md" and ".claude/repo-profile.md" as documentation files
    When the owner changes the list to name "CLAUDE.md" and "docs/guide.md"
    And a task's changes touch "docs/guide.md" but are not in the task's own file list
    Then the gate should accept the change to "docs/guide.md" as documentation
    And the gate should refuse a change to "Reference.md" that is not in the task's own file list

  Scenario: This repository's current values leave the gate exactly as it is today
    Given the settings file holds this repository's current documentation files
    When a task changes "CLAUDE.md", "Reference.md" or ".claude/repo-profile.md" outside its own file list
    Then the gate should accept those changes as documentation
    And every other file outside the task's own file list should still be refused

  Scenario: Owner leaves a documentation file out of the list and a worker's change to it is refused
    Given the settings file does not list "Reference.md" as a documentation file
    When a task changes "Reference.md" and it is not in the task's own file list
    Then the gate should refuse the task and name "Reference.md" as outside the step
    And nothing should be committed

  Scenario: A wrong documentation files value stops the conveyor and names the key
    Given the settings file holds a documentation files value that is not a list of file names
    When the owner starts any conveyor command
    Then the conveyor should stop and name the settings file and the documentation files key
    And no gate, completion run or review should report success

  Scenario: A documentation files list with an empty or absolute entry is refused
    Given the settings file lists an empty name or a name that points outside the repository
    When the owner starts any conveyor command
    Then the conveyor should stop and name the settings file and the documentation files key
    And the gate should accept no change as documentation

  Scenario: The factory's documents name the settings file and its six facts
    Given the owner opens the conveyor document and the repository profile
    When the owner reads what they say about repository settings
    Then each should name the settings file
    And each should name the build command, the feature-test command, the test folder and file names, the single-test command, the protected branches with the pull request base, and the documentation files
```

## Assumptions

1. Only the list of documentation files moves into the settings file here; the build, test and branch facts were moved by the two earlier slices and are only described, not changed, by this one. [auto]
2. The key is `docFiles`, a list of repository-relative file names, matching `docs/factory/sharing.md` and decomposition decision 3. [auto]
3. A documentation file may be changed by any task without being in that task's own file list, as today; the list is a whole-file allowance, not a pattern. [auto]
4. A name that is empty, absolute or contains a parent-folder step counts as a wrong value, because it could widen what the gate lets through. [auto]
5. An empty list is a valid value (a repository with no documentation files), and then the gate allows none. [auto]
6. The settings file itself is never a documentation file: it stays blocked to workers whatever the list says, as the first slice set up. [auto]
7. Both the conveyor document and the repository profile describe the file in their own words; no wording is fixed beyond naming the file and the six facts. [auto]
8. The conveyor's refusal for a bad value is the same stop the first slice built for the other keys. [human: intent §5]
9. Every factory spec still checks what it checked before. Typecheck, the new-lint gate and the build must pass. [human: intent §6]

## Out of Scope

- Moving the build, test or branch facts (earlier slices).
- Splitting the task gate script into a core part and a repository part.
- Pattern or folder entries in the documentation list; names of single files only.
- Creating the shared factory repository, a sync command or any other repository's settings file.
- Moving, renaming or deleting any existing factory file, skill or agent.

## Deferred

- Pattern or folder entries in `docFiles`: deferred until a second repository needs more than named files.
- A check that a listed documentation file exists: deferred, because a file a new repository will add later should not stop the conveyor.

## Edge-case sweep

1. Empty and zero state: an empty list is valid and allows nothing (Assumption 5); a missing or non-list value is covered by the fourth scenario.
2. Boundaries and precision: N/A — the list has no size or number limits the gate depends on.
3. Invalid and malformed input: fourth and fifth scenarios (non-list, empty name, absolute or outside-repository name).
4. Duplicates and collisions: N/A — a name listed twice allows the same file twice, with no visible difference.
5. State and lifecycle conflicts: the third scenario (a file taken off the list is refused again); Assumption 6 covers the settings file itself.
6. Persistence failure: a missing or unreadable file stops the conveyor through the loader built in the first slice (fourth scenario); nothing is stored here.
7. Navigation and interruption: N/A — a command-line tool with no screens; each run reads the file again.
8. Offline and time: N/A — the file is local and no date is involved.
9. Presentation and scale: N/A — no screen; the documents are plain text read by the owner.
10. Multi-actor and permissions: the settings file stays the owner's alone (Assumption 6, `[human: intent §5]` through the first slice); a worker cannot widen its own allowance.
