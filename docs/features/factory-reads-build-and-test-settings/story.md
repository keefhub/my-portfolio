# Factory Reads Build And Test Settings

```gherkin
Feature: The factory reads its build and test facts from one settings file
  As the repository owner
  I want the build command, the feature-test command, the test folder and file names and the single-test command to sit in one settings file at the repository's root
  So that the factory runs the way the file says, and another repository can supply its own facts without anyone editing the factory's code

  Scenario: The factory behaves as before when the file holds this repository's values
    Given the settings file holds this repository's build command, feature-test command, test folder, test file names and single-test command
    When a feature run reaches its completion step
    Then the factory should build the site and run only that feature's own tests, with the same commands as before the file existed
    And every gate result and stop should be the same as before

  Scenario: The owner changes the build command and the next completion run uses it
    Given the owner has set the build command in the settings file to a different command
    When a feature run reaches its completion step
    Then the factory should run the owner's build command
    And it should not run the previous build command

  Scenario: The owner changes the feature-test command and the test folder
    Given the owner has set the feature-test command to a different runner for the feature "my-feature"
    And the owner has set the test folder to a different folder
    When a feature run reaches its completion step and the test writers are given their folders
    Then the factory should run the owner's command with the name "my-feature" in place of the feature placeholder
    And the test writers should be allowed to write only in the owner's folder, using the owner's test file names

  Scenario: The spec checker recognises the owner's single-test command
    Given the owner has set the single-test command to a different command
    And a spec's test rows name that command
    When the spec is checked
    Then the checker should accept the rows that use the owner's command
    And it should no longer count the previous command as a single-test command

  Scenario Outline: A settings file that is missing or cannot be read stops the factory
    Given the settings file is <state>
    When any factory command that needs the settings starts
    Then the factory should stop before running any build, test, gate or review
    And the message should name the settings file and say it is <state>
    And no gate, completion run or review should report success

    Examples:
      | state                          |
      | missing                        |
      | not readable as settings       |

  Scenario Outline: A settings file with a wrong value stops the factory and names the key
    Given the settings file has <problem>
    When any factory command that needs the settings starts
    Then the factory should stop before running any build, test, gate or review
    And the message should name the settings file and the key "<key>"
    And the factory should not fall back to this repository's old value

    Examples:
      | problem                                           | key                       |
      | an empty build command                            | commands.build            |
      | a feature-test command with no place for the name | commands.featureTest      |
      | an empty single-test command                      | commands.singleTest       |
      | a test folder that is not a relative folder name  | testDir                   |
      | a test file name with no place for the feature    | testFileTemplate          |

  Scenario: A factory worker cannot change the settings file
    Given a factory worker is running a step of a feature
    When the worker tries to write the settings file
    Then the write should be refused
    And the settings file should be unchanged

  Scenario: The settings file and its reader hold no secret and add no dependency
    Given the change that introduces the settings file is finished
    When the owner looks at the settings file and the list of the site's dependencies
    Then the settings file should hold only names, commands and paths
    And no new dependency should have been added
    And a value that looks like a secret in the file should be rejected by the repository's existing secret check, not accepted
```

## Assumptions

1. The settings file is `factory.config.json` at the repository root, in JSON, because `node` and `jq` already read it and the intent leaves the format to the author. [auto]
2. The keys are `commands.build`, `commands.featureTest`, `commands.singleTest`, `testDir` and `testFileTemplate`, as named in `docs/factory/sharing.md`. [auto]
3. The feature-test command and the test file template each carry a placeholder for the feature name (`{slug}`); a value without it is wrong, because the run could not tell which feature's tests to run. [auto]
4. The single-test command is a pattern the spec checker matches against test rows. This slice changes only the line that recognises it; the rest of the task checker is untouched. [auto]
5. This slice's keys are validated as: non-empty text, and a relative folder name without `..` for the test folder. Validation of keys that later slices add (protected branches, pull-request base, documentation files) belongs to those slices. [auto]
6. A bad file stops the factory with a message naming the file and the first bad key, and nothing is guessed from the old values. [human: intent §5]
7. A worker's refusal reuses the existing refusal that already blocks workers from writing `.claude/settings*`, with the settings file added. Only the owner's own pull request changes the file. [auto]
8. The file holds names, commands and paths only. The loader does not scan values for secrets, because the intent forbids them and the existing secret scan in the repository already covers committed files. [auto]
9. The station tool lists that name the test command and folder are derived from the same keys, so a changed command or folder changes what a test writer may run and edit. [auto]
10. "Same as before" is shown by this repository's twelve factory specs passing with the file in place and the old values in it. [human: intent §6]
11. The protected branches, the pull-request base and the documentation files stay as they are in this slice. [auto]
12. "No dependency" is shown by the dependency lists being unchanged and by the existing repository policy check, a `compiler`-style check; "no secret" is the existing secret scan, which the loader does not repeat. [human: intent §5]
13. Edge-case sweep, all ten categories closed:
    1. Empty and zero state: an empty build or single-test command is a scenario (wrong value); a missing file is a scenario.
    2. Boundaries and precision: N/A — the only bounds are non-empty text and a relative folder name, both in the wrong-value scenario.
    3. Invalid and malformed input: the "not readable as settings" and wrong-value scenarios.
    4. Duplicates and collisions: N/A — each key appears once in a JSON object; the last of a repeated key wins in JSON and no setting is a list in this slice.
    5. State and lifecycle conflicts: the owner changing the file between runs takes effect on the next run (second scenario); a run already in progress is not changed mid-run, because the file is read when each command starts. [auto]
    6. Persistence failure: the missing and unreadable scenarios; the factory never falls back to old values.
    7. Navigation and interruption: N/A — the factory is a command line with no screens; an interrupted run is resumed from disk and re-reads the file.
    8. Offline and time: N/A — reading a local file needs no network and has no time rule.
    9. Presentation and scale: N/A — no screen; the stop message names the file and key in plain words.
    10. Multi-actor and permissions: the worker-write scenario; the owner's own pull request is the only way to change the file.

## Out of Scope

- Reading the protected branches and the pull-request base from the file, and the Bash guard's fallback (the next slice)
- Reading the documentation files from the file, and naming the file in the factory docs (the slice after)
- Splitting the task checker into core and repository-specific parts
- Supporting a test tool other than Playwright beyond naming its commands in the file
- Creating the shared factory repository, a sync command, or reading reviews across repositories
- Moving, renaming or deleting any existing factory file, skill or agent
- Any screen in the site or the admin panel

## Deferred

- Checking that the configured build or test command actually exists on the machine — deferred, the run itself fails loudly when it does not
- A command to print the settings the factory is using — deferred until a second repository needs it
