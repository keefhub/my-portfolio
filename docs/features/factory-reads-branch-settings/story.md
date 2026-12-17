# Settings File Drives Protected Branches And Pull Request Base

```gherkin
Feature: Protected branches and the pull request base come from the settings file
  As the owner of the repository
  I want the protected branches and the branch pull requests go to written in the settings file
  So that I can see them in one place and a new repository can state its own, without the live branches ever being weaker

  Scenario: Owner sees the protected branches and the pull request base in the settings file
    Given the settings file holds the protected branches "develop", "main" and "master" and the pull request base "develop"
    When a worker tries to commit directly on "develop"
    Then the commit should be refused with the message that "develop" is protected
    And a pull request aimed at "develop" should still be allowed

  Scenario: Owner adds a protected branch in the settings file
    Given the settings file also lists "release" as a protected branch
    When a worker tries to push directly to "release"
    Then the push should be refused with the message that "release" is protected
    And a push to a feature branch should still be allowed

  Scenario: A pull request to any branch other than the base is refused
    Given the settings file holds the pull request base "develop"
    When a worker tries to open a pull request aimed at "master"
    Then the pull request should be refused
    And the message should say that pull requests go to "develop"

  Scenario: The guard still protects the live branches when the settings file cannot be read
    Given the settings file is missing or is not readable
    When a worker tries to commit directly on "main"
    Then the commit should be refused with the message that "main" is protected
    And a pull request aimed at any branch other than "develop" should be refused

  Scenario: The conveyor stops when the settings file would leave a live branch unprotected
    Given the settings file lists the protected branches "develop" and "master" only
    When the owner starts a factory command
    Then the command should stop before doing any work
    And the message should name the settings file and the key "protectedBranches"
    And no gate, completion run or review should report success
```

## Assumptions

1. The keys are `protectedBranches` and `prBase`, and they sit in the root file the previous slice created, using its loader. [auto]
2. With this repository's values (`develop`, `main`, `master`; base `develop`) every conveyor command, gate result and guard decision is identical to before; the existing factory specs are the proof. [human: intent §5]
3. The conveyor treats a `protectedBranches` list that lacks `develop`, `main` or `master`, an empty list, a non-list, or a `prBase` that is not exactly `develop` as a wrong value and stops; a file may add branches but never remove these three. [human: intent §5]
4. The guard never trusts the file to be weaker than the fallback: it always protects `develop`, `main` and `master`, adds the file's other branches, and always requires the base `develop`; a file naming another base is ignored by the guard and refused by the conveyor. [human: intent §5]
5. When the file cannot be read the guard falls back to `develop main master` and base `develop` and does not stop the session; the conveyor, by contrast, stops. [human: intent §5]
6. The `PROTECTED_BRANCHES` environment variable keeps winning over the file, as it does today. [human: intent §8]
7. The guard reads the file with `jq`, else `node`; if neither is available it uses the fallback. [auto]
8. Empty state: no branch list in the file is the missing-key case of Assumption 3. Boundaries: one extra branch and many extra branches behave the same. Duplicates: a branch listed twice counts once. Lifecycle: the file is read on each command, so an edit applies from the next command. Persistence: the file is only read, never written, by the factory. Navigation, offline and time, presentation and multiple actors: N/A, a command-line tool with no screen, clock or second user. A worker cannot write the file; that refusal comes from the previous slice. [auto]
9. The three places that hold these names in the conveyor (`lib.ts`, `reviewInput.ts`, `stop.ts`) and the guard are all switched to the file in this slice. [auto]

## Out of Scope

- Documentation file names (the next slice).
- Build command, feature-test command, test folder and single-test pattern (the previous slice).
- Making the pull request base differ from `develop` in a way the guard allows on this repository.
- Splitting the task gate script, creating the shared factory repository or a sync command.

## Deferred

- Per-branch rules such as different protection for `main` and `develop`: deferred until a second repository needs them.
