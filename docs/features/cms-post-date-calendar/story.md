# Choose A Post Date From A Calendar

```gherkin
Feature: Choose a post's date from a calendar
  As the site owner
  I want to pick a blog post's date from a calendar instead of typing it
  So that I never mistype a date and the post shows the same day wherever I am

  Scenario: Owner picks a post's date with the mouse
    Given the owner is signed in and editing the post "Notes on moving to Vercel" dated "2026-05-15"
    When the owner opens the date calendar, chooses the next month and chooses the 20th
    Then the post's date should show "20 Jun 2026"
    And the editor should show unsaved changes

  Scenario: Owner picks a post's date with the keyboard only
    Given the owner is signed in and editing a post dated "2026-05-15"
    When the owner opens the date calendar with the keyboard, moves to the same weekday in the next week with the down arrow and presses Enter
    Then the post's date should show "22 May 2026"
    And the calendar should close

  Scenario: A new post starts on today's date
    Given the owner is signed in and it is "2026-11-30" in UTC
    When the owner starts a new post
    Then the post's date should show "30 Nov 2026"
    And the date should not be an empty field to type into

  Scenario: Owner moves between months and years in the calendar
    Given the owner is editing a post dated "2027-12-31"
    When the owner opens the date calendar and chooses the previous month, then the same month a year earlier
    Then the calendar should show "Nov 2026"
    And choosing the 30th should set the post's date to "30 Nov 2026"

  Scenario: The date is the same whatever the browser's time zone
    Given the owner's browser is set to a time zone 13 hours ahead of UTC
    And it is "2026-11-30 22:00" in UTC
    When the owner opens the date calendar
    Then "30 Nov 2026" should be marked as today
    And choosing "15 May 2026" should show "15 May 2026" and save the date "2026-05-15"

  Scenario: Owner dismisses the calendar without choosing
    Given the owner has opened the date calendar on a post dated "2026-05-15"
    When the owner presses Escape
    Then the calendar should close
    And the post's date should still show "15 May 2026"
    And the editor should not show unsaved changes

  Scenario: Calendar opens from the bottom of the screen on a phone
    Given the owner is editing a post on a screen 375 pixels wide
    When the owner opens the date calendar
    Then the calendar should appear as a sheet from the bottom of the screen
    And the page should not scroll sideways
    And choosing a day should close the sheet and show the chosen date
```

## Assumptions

1. The date can be changed only through the calendar; the field no longer accepts typing, so a malformed date cannot be entered. [auto]
2. A new post's date starts as today's date in UTC, because posts require a date and an empty field would force the owner to open the calendar before the first Save. [auto]
3. Any real calendar day may be chosen, past or future; the site has no scheduled publishing, so a future date changes only the date shown once the post is published. [auto]
4. The date is stored as the same `YYYY-MM-DD` text as today and shown with the site's UTC date formatting, so existing posts and the public pages are unchanged. [human: intent §5]
5. "Today" in the calendar is the current day in UTC, not in the browser's time zone. [human: intent §5]
6. Choosing a day only changes the editor's content; the post is saved by the Save button or, for an existing post, by autosave, as set by the save-state and autosave slices. [auto]
7. The calendar is built without a new library, supports arrow keys, Enter and Escape, and uses the colour tokens in both themes. [human: intent §8]
8. The calendar's phone layout is the bottom sheet that the month picker in the next slice reuses. [auto]
9. An existing post whose stored date is not a real day opens the calendar on today's month with no day marked as chosen; saving requires the owner to choose a day. [auto]
10. Two tabs editing the same post follow the last-save-wins rule; the calendar adds nothing to it. [auto]
11. Edge-case sweep. Empty and zero state: covered by the new-post scenario and assumption 9. Boundaries: covered by the month and year scenario (a month end and a year change). Invalid input: covered by assumptions 1 and 9, since typing is impossible and a stored non-date opens on today's month. Duplicates: N/A, the date is one value on one post and several posts may share a day. Lifecycle: N/A, the calendar holds no state beyond the open post. Persistence failure: N/A, choosing a day changes only the editor, and a failed save is handled by the save-state and autosave slices (assumption 6). Navigation: covered by the dismiss scenario (Escape leaves the date unchanged). Offline and time: covered by the time zone scenario and assumption 5. Presentation: covered by the keyboard and phone scenarios and assumption 7. Multi-actor: N/A beyond assumption 10, one owner. [auto]

## Out of Scope

- Month pickers for Experience entries
- Typing a date by hand
- A time of day, or a time zone setting for posts
- Scheduled publishing
- Changing how the public pages format the date

## Deferred

- A "Today" shortcut button in the calendar, deferred until the owner finds choosing today's date slow
