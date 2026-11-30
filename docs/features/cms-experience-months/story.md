# Choose Experience Dates As Months

```gherkin
Feature: Choose an experience entry's dates as months
  As the site owner
  I want to pick an experience entry's start and end as months instead of typing a year and a duration
  So that my work history is worded the same way every time and I never mistype a date

  Scenario: Owner picks a start and an end month and the public wording is generated
    Given the owner is signed in and it is "2026-11-30" in UTC
    And the owner is editing the entry "Software Engineer at Acme" with no months chosen
    When the owner chooses the start month "Jun 2022" and the end month "Feb 2024", chooses "Save" and then presses Publish
    Then the Experience timeline should show "Jun 2022 – Feb 2024" for "Software Engineer at Acme"
    And the owner should not have typed a year or a duration anywhere

  Scenario: Owner marks an entry as the job they still hold
    Given the owner is editing the entry "Software Engineer at Acme"
    When the owner chooses the start month "Mar 2024" and turns on "I still work here"
    Then the end month should not be offered
    And after the owner chooses "Save" and presses Publish the Experience timeline should show "Mar 2024 – present"

  Scenario: Owner picks months with the keyboard only
    Given the owner is editing the entry "Software Engineer at Acme"
    When the owner opens the start month picker with the keyboard, moves to the next month with the right arrow and presses Enter
    Then the start month should show the month after the one the picker opened on
    And the picker should close
    And the editor should show unsaved changes

  Scenario Outline: Owner cannot choose a month the entry may not have
    Given it is "2026-11-30 22:00" in UTC and the owner's browser is set to a time zone 13 hours ahead of UTC
    And the owner is editing an entry whose start month is "Jun 2022" and "I still work here" is off
    When the owner tries to choose the end month "<month>"
    Then the month "<month>" should not be selectable
    And the owner should see "<message>"
    And the end month should keep what it showed before

    Examples:
      | month    | message                                  |
      | May 2022 | The end month cannot be before the start |
      | Dec 2026 | Months in the future cannot be chosen    |

  Scenario: An existing entry with a recognisable year and duration opens with its months filled in
    Given the entry "Analyst at Beta" was saved before month pickers existed with Year "2021" and Duration "Jan 2021 - Mar 2023"
    When the owner opens that entry in the editor
    Then the start month should show "Jan 2021" and the end month should show "Mar 2023"
    And the editor should not show unsaved changes

  Scenario: An existing entry whose text is not recognisable keeps its text and empty pickers
    Given the entry "Intern at Gamma" was saved with Year "2019" and Duration "Summer, 3 months"
    When the owner opens that entry in the editor
    Then the owner should see the current text "Summer, 3 months"
    And the start month and end month pickers should be empty
    And choosing "Save" after changing only the title should keep "Summer, 3 months" as the entry's wording

  Scenario: An existing entry's public wording changes only after the owner saves it and presses Publish
    Given the entry "Analyst at Beta" is public with the wording "Jan 2021 - Mar 2023"
    And the owner has opened that entry and its months show "Jan 2021" and "Mar 2023"
    When the owner leaves the entry without saving, and later saves it and has not yet pressed Publish
    Then the Experience timeline should still show "Jan 2021 - Mar 2023"
    And after the owner presses Publish the Experience timeline should show "Jan 2021 – Mar 2023"

  Scenario: Month pickers open from the bottom of the screen on a phone
    Given the owner is editing an experience entry on a screen 375 pixels wide
    When the owner opens the start month picker
    Then the picker should appear as a sheet from the bottom of the screen
    And the page should not scroll sideways
    And choosing a month should close the sheet and show the chosen month
```

## Assumptions

1. A new entry needs a start month, and either an end month or "I still work here"; without them Save shows "Start month is required" or "End month is required" and keeps what the owner typed. [auto]
2. The public year text becomes the start year and the public duration text is generated as "Mon YYYY – Mon YYYY", or "Mon YYYY – present" when the owner still works there. Both are written when the entry is saved. [auto]
3. Months after the current month in UTC cannot be chosen, and neither can an end before the start. The same rules are applied when the entry is saved, so a request sent without the panel is also refused. [human: intent §6]
4. The owner can type no month; the pickers are the only way to set one, so a malformed month cannot be entered. [auto]
5. "Today" and the current month are taken in UTC, not in the browser's time zone, and months are shown as "Mon YYYY". [human: intent §5]
6. The start month, end month and "still there" setting are stored on the entry beside its existing year and duration text; no stored entry is converted in bulk. [human: intent §4]
7. Recognisable existing text is a four-digit year with a duration of the form "Mon YYYY" then a hyphen or dash then "Mon YYYY" or "Present"; anything else is not recognisable. Pre-filling reads the text and writes nothing. [auto]
8. An entry that is not recognisable may be saved with its months empty and its text is then kept. Once the owner chooses a start month, the generated text replaces it on that save. [auto]
9. Opening an entry, even one with pre-filled months, never marks it as changed; the entry's wording is regenerated only by the owner's Save, and the public site follows only after Publish. [human: intent §5]
10. The pickers are built without a new library, support arrow keys, Enter and Escape, use the colour tokens in both themes, and use the bottom sheet that the post date calendar introduced. [human: intent §8]
11. Closed with no scenario: Empty state — a new entry starts with empty pickers, covered by assumption 1. Duplicates — two entries may share the same months. Persistence failure and navigation away — a failed save, the unsaved indicator, autosave and the leave guard are handled by the earlier save-state and autosave slices and apply to the month fields unchanged. Multi-actor — one owner, last save wins; the owner-only check on the experience routes is unchanged and no route is added. [auto]
12. Reordering, titles and the other entry fields are unchanged by this slice. [auto]

## Out of Scope

- Converting every stored entry's text to months in one step
- Typing a month or a year by hand
- Days or times of day for an entry
- Month pickers for projects, certifications or posts
- Changing how the public Experience timeline looks

## Deferred

- Overlapping or gapped entry date warnings, deferred until the owner asks for them
- A "Current month" shortcut in the picker, deferred until choosing it proves slow
