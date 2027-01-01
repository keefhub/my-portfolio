# Offsets Lower The Card's Month In The Charts

```gherkin
Feature: Offsets lower the card's month in the charts
  As the owner
  I want a friend's repayment to lower its card's month in the Monthly budget pie and the Yearly spending bars
  So that the charts show what I really spent, not the full card bill

  Scenario: Owner sees a card's month drawn lower by its offset in the pie
    Given the owner has recorded SGD 300 for "Visa" in "June 2026"
    And the owner has an offset of SGD 80 "Ann, dinner" on "Visa" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should show "Visa" as SGD 220.00
    And the amount recorded for "Visa" in "June 2026" should still read SGD 300.00

  Scenario: Owner sees the same lowered month in the yearly bars
    Given the owner has recorded SGD 300 for "Visa" in "June 2026"
    And the owner has an offset of SGD 80 "Ann, dinner" on "Visa" in "June 2026"
    When the owner opens the Yearly spending bars for "2026"
    Then the "Visa" part of the "June" bar should be SGD 220.00

  Scenario: Several offsets on the same card and month are all taken off
    Given the owner has recorded SGD 300 for "Visa" in "June 2026"
    And the owner has offsets of SGD 80 and SGD 50 on "Visa" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should show "Visa" as SGD 170.00

  Scenario: Offsets larger than the bill draw the card's month as zero
    Given the owner has recorded SGD 100 for "Visa" in "June 2026"
    And the owner has an offset of SGD 150 on "Visa" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should show "Visa" as SGD 0.00
    And no slice should show a negative amount
    And the "Visa" part of the "June" bar in the Yearly spending bars should be SGD 0.00

  Scenario: An offset on one card and month leaves every other card and month unchanged
    Given the owner has recorded SGD 300 for "Visa" in "June 2026" and in "July 2026"
    And the owner has recorded SGD 200 for "Cash" in "June 2026"
    And the owner has an offset of SGD 80 on "Visa" in "June 2026"
    When the owner opens the Yearly spending bars for "2026"
    Then the "Visa" part of the "June" bar should be SGD 220.00
    And the "Visa" part of the "July" bar should be SGD 300.00
    And the "Cash" part of the "June" bar should be SGD 200.00

  Scenario: An offset and a subscription paid by the same card are both taken off
    Given a monthly SGD subscription "Netflix" of 20 is paid by the card "Visa"
    And the owner has recorded SGD 300 for "Visa" in "June 2026"
    And the owner has an offset of SGD 80 on "Visa" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should show "Subscriptions" as SGD 20.00
    And the pie should show "Visa" as SGD 200.00

  Scenario: An offset on a card of another currency is not drawn or converted
    Given the owner's income is in SGD
    And the owner has a USD card "Amex" with USD 300 recorded in "June 2026"
    And the owner has an offset of USD 80 on "Amex" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should not show "Amex"
    And the pie should still name "Amex" as not included

  Scenario: The monthly totals and the spend pie by tag do not change
    Given the owner has recorded SGD 300 for "Visa" in "June 2026"
    And the owner has an offset of SGD 80 on "Visa" in "June 2026"
    When the owner opens the Subscriptions section
    Then the monthly total for each currency should be what it was without the offset
    And the spend pie by tag should be what it was without the offset
```

## Assumptions

1. A card's or Cash's month is drawn as its recorded amount, minus the subscriptions it pays (as no-double-count-paid-subscriptions does), minus the sum of its offsets for that month, and never below zero. [human: intent §8]
2. An offset with no recorded amount for its card and month takes nothing off and adds no slice: a card with no amount recorded is still not shown. [auto]
3. The "Left over" slice, the over-income message and the yearly income line use the lowered card and Cash figures, because they sum what the charts draw. [auto]
4. An offset follows its card's currency; Cash offsets follow the chart's currency. An offset of a card outside the chart's currency is not drawn and not converted, and the existing "not included" note still names the card. [human: intent §2.4]
5. The charts work from the offsets already loaded by the spending area; when the offsets could not be read, the charts draw as before this feature with nothing taken off, and the area says the offsets could not be read. [auto]
6. Adding, changing or deleting an offset updates both charts in the open page without a reload; the recorded amount shown in the amounts form is never changed. [auto]
7. A card deleted along with its offsets leaves no trace in the charts; this slice reads the stored offsets and relies on record-friend-repayments for adding, listing, changing and deleting them. [auto]
8. Taxonomy sweep. Empty/zero: closed by Assumption 2 and the zero scenario. Boundaries: closed by the larger-than-bill scenario; amount limits belong to record-friend-repayments. Invalid input: N/A (this slice has no input; offsets are validated by their own slice). Duplicates: closed by the several-offsets scenario (equal offsets each count). State/lifecycle: closed by Assumption 7. Persistence failure: closed by Assumption 5. Navigation: N/A (the charts sit in the existing section and add no route or link). Offline/time: closed by the other-month scenario (an offset matches its own month only); no offline mode. Presentation: the charts keep their layout, tokens and legends and no element is added, so they stay readable at 375 px in both themes. Multi-actor: N/A (single owner, owner-only data). [auto]

## Out of Scope

- Adding, listing, changing or deleting offsets (record-friend-repayments)
- Tracking money a friend still owes, or any "mark as returned"
- Splitting a bill between friends, a friend list or contacts
- Changing the subscriptions' monthly totals or the spend pie by tag
- The Overview assistant reading or writing offsets
- Converting currencies or adding amounts of different currencies
- Publishing offsets or showing them on a public page, feed or sitemap

## Deferred

- A label on a slice showing how much the offsets took off, deferred until the owner asks for it
- Carrying an offset larger than the bill into another month, deferred because the owner ruled the month is simply drawn as 0
