# Turn On Task Reminders In This Browser

```gherkin
Feature: Turn reminders on or off in this browser
  As the site owner
  I want to turn task reminders on or off for the browser I am using
  So that I choose which browsers the morning reminder may reach

  Scenario: Owner turns reminders on in this browser
    Given the owner is signed in and has the Tasks section open
    And reminders are off in this browser
    When the owner chooses "Turn on reminders" and allows notifications when the browser asks
    Then the owner should see "Reminders are on in this browser"
    And after reloading the page the owner should still see "Reminders are on in this browser"

  Scenario: Owner turns reminders off in this browser
    Given reminders are on in this browser
    When the owner chooses "Turn off reminders"
    Then the owner should see "Reminders are off in this browser"
    And after reloading the page the owner should still see "Reminders are off in this browser"

  Scenario: Browser blocks notifications
    Given the owner is signed in and has the Tasks section open
    And this browser blocks notifications for the site
    When the owner chooses "Turn on reminders"
    Then reminders should stay off in this browser
    And the owner should see "This browser is blocking notifications. Allow them in the browser's site settings, then try again."

  Scenario Outline: Reminders cannot be turned on here
    Given the owner is signed in and has the Tasks section open
    And <situation>
    Then the owner should see "<message>"
    And the owner should not be offered "Turn on reminders"

    Examples:
      | situation                                       | message                                          |
      | this browser cannot receive reminders           | Reminders are not supported in this browser.     |
      | reminders have not been set up for the site yet | Reminders are not set up for the site yet.       |

  Scenario: Turning reminders on fails to save
    Given the owner is signed in and has the Tasks section open
    And the site cannot save the owner's choice
    When the owner chooses "Turn on reminders" and allows notifications
    Then reminders should stay off in this browser
    And the owner should see "Reminders could not be turned on. Try again."

  Scenario: Owner turns reminders on twice in a row
    Given reminders are off in this browser
    When the owner chooses "Turn on reminders" twice in quick succession
    Then this browser should be listed once
    And turning reminders off once should leave reminders off in this browser

  Scenario: Visitors and other accounts cannot turn reminders on, and public pages carry nothing of it
    Given a visitor, or someone signed in with a Google account that is not the owner's
    When they ask the site to turn reminders on or off for their browser
    Then the site should refuse the request and change nothing
    And no public page should offer reminders or load anything for them
```

## Assumptions

1. The toggle sits at the top of the Tasks section, shows the current state in this browser at all times, and its two labels are "Turn on reminders" and "Turn off reminders". [auto]
2. The choice belongs to one browser: turning reminders on in one browser does not turn them on in another, and signing out does not turn them off. [auto]
3. The browser is asked for notification permission only after the owner chooses "Turn on reminders", never on page load. If it is refused, nothing is saved. [auto]
4. A browser that already blocked notifications cannot be asked again by the site; the message tells the owner to change the browser's site settings, and the toggle works once they do. [auto]
5. On an iPhone browser the toggle is replaced by the line "Reminders are not supported in this browser." This is a stated limit, not an error (intent §3). [human: intent §3]
6. When the site has no reminder key set, reminders are off for everyone and the Tasks section works as before, with the line "Reminders are not set up for the site yet." [human: intent §4]
7. The state shown after a reload is what the site holds for this browser, not a guess from the page; a browser the owner already turned on stays on until the owner turns it off. [auto]
8. Choosing "Turn on reminders" in a browser that is already on keeps one entry for it. Choosing "Turn off reminders" removes it, and a second off changes nothing. [auto]
9. Turning reminders on sends no notification and no test message; nothing is sent until the daily reminder slice. [auto]
10. A failed save never leaves the toggle showing "on" while nothing is stored, and the owner's other task work in the section is untouched. [human: intent §5]
11. Only the owner's own signed-in session may change this, and the site decides that on the server before reading the request. [human: intent §5]
12. The panel is the only page that sets anything up for reminders; no public page, layout or feed loads reminder code, and visitors see no change. [human: intent §5]
13. The stored entry for a browser holds only what the browser's push service needs to reach it. It is never shown on a page, never logged and never returned to the page after saving. [human: intent §5]
14. The toggle and its messages fit at 375 px wide with no sideways scrolling, read correctly in both themes, state their status in words rather than by colour alone, and can be used from the keyboard. [human: intent §5]

## Out of Scope

- Sending any reminder, choosing what it says, or checking what is due (the next slice)
- Reminders by email or text message, and any schedule other than the one daily reminder
- Push on an iPhone, and an "add to Home Screen" app for the panel
- A list of the owner's browsers, naming a browser, or turning one off from another
- A "send a test reminder" button
- Removing a browser the push service has reported gone (done when a reminder is sent)

## Deferred

- Sending the daily reminder, including the check that it goes only to browsers turned on here, and removing browsers that no longer exist, deferred to `send-the-daily-task-reminder`
- Showing a list of browsers with reminders on, deferred until the owner uses more than one and asks
