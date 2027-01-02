# Values In Everyday Wording Are Understood And Marked

```gherkin
Feature: Values in everyday wording are understood and marked
  As the owner
  I want to type facts to the Overview assistant my own way
  So that I get a correct proposal without retyping them in the panel's exact words

  Scenario Outline: A figure, date, month or currency said in everyday words is worked out and marked
    Given the owner is signed in to the admin panel and today in Singapore is 15 January 2027
    And a spending card "DBS Altitude", a task "Book dentist appointment" and an experience entry at "Acme Pte Ltd" exist
    When the owner tells the assistant "<message>"
    Then the proposal should show <value>
    And the value should be marked as worked out from "<words>"
    And nothing should be saved until the owner approves

    Examples:
      | message                                                                      | value                                    | words      |
      | I just signed up for netflix, fifteen a month, comes out on the 3rd          | a Netflix subscription with the price 15 | fifteen    |
      | add netflix, 15 ringgit a month, renews on the 3rd                           | the currency MYR                         | ringgit    |
      | I spent 1.2k on DBS last month                                               | an amount of 1,200 on "DBS Altitude"     | 1.2k       |
      | I spent 1.2k on DBS last month                                               | the month December 2026                  | last month |
      | I now earn 5k a month                                                        | a monthly income of 5,000                | 5k         |
      | jo paid me back twenty on dbs                                                | a repayment of 20                        | twenty     |
      | add a card called maybank in ringgit                                         | a card in MYR                            | ringgit    |
      | move the due date of Book dentist appointment to tomorrow                    | the due date 16 January 2027             | tomorrow   |
      | change the start month of the Acme Pte Ltd job to last March                 | the start month March 2026               | last March |

  Scenario Outline: A short form or an obvious typo is written out in full and marked
    Given the owner is signed in to the admin panel
    And a tech stack category "Frontend", a project "Garden tracker" and a subscription tag "Streaming" exist
    When the owner tells the assistant "<message>"
    Then the proposal should show <value>
    And the value should be marked as worked out from "<words>"

    Examples:
      | message                                                              | value                                                                          | words         |
      | add js to frontend                                                   | the tool "JavaScript" in the category "Frontend"                               | js            |
      | passed my aws saa                                                    | a certification "AWS Certified Solutions Architect - Associate"                | aws saa       |
      | change my about text to say I have five years of experience          | about text that says "5 years of experience"                                   | five years    |
      | rename the Garden tracker project to Gradening planner               | the title "Gardening planner"                                                  | Gradening     |
      | add a study note called Binary serch trees for the course Algorithms | the title "Binary search trees"                                                | serch         |
      | add a blog post titled My frist home server                          | a draft titled "My first home server"                                          | frist         |
      | rename the Streaming tag to Entertanment                             | the tag name "Entertainment"                                                   | Entertanment  |

  Scenario: A message that already uses exact values carries no worked-out mark
    Given the owner is signed in to the admin panel
    When the owner tells the assistant "add Netflix, SGD 15 a month, renews on the 3rd"
    Then the proposal should show the same values as it does today, with none marked as worked out
    And no subscription should be saved until the owner approves
    And no public page should change
    And the answer service should receive no stored subscription, card or amount

  Scenario Outline: A question about a month said in everyday words is answered
    Given the owner is signed in to the admin panel and today in Singapore is 15 January 2027
    And spending is recorded for the card "DBS Altitude" in December 2026 and a monthly income is set
    When the owner asks the assistant "<question>"
    Then the answer should give <answer>
    And no proposal should appear and nothing should change

    Examples:
      | question                          | answer                                                   |
      | what did I spend on dbs last month | the amount recorded for "DBS Altitude" in December 2026 |
      | what's left over this month        | what is left over in January 2027                       |

  Scenario Outline: A needed fact the words do not give is asked for and never guessed
    Given the owner is signed in to the admin panel
    When the owner tells the assistant "<message>"
    Then the assistant should ask for <fact> in one short question
    And no proposal should appear, even if the answer service replied with a value for it
    And nothing should change

    Examples:
      | message                                          | fact              |
      | add netflix, monthly, renews on the 3rd          | the price         |
      | add netflix, a few bucks a month, on the 3rd     | the price         |
      | add netflix, fifteen a month                     | the renewal day   |
      | change my email to my work one                   | the email address |

  Scenario Outline: The reply names the part that could not be worked out
    Given the owner is signed in to the admin panel
    And a spending card "DBS Altitude" and a task "Book dentist appointment" exist
    When the owner tells the assistant "<message>"
    Then the reply should say that "<part>" was not understood and ask for <fact>
    And the reply should not be a general "try rewording it"
    And no proposal should appear and nothing should change

    Examples:
      | message                                                    | part             | fact         |
      | add netflix, 15 baht a month, renews on the 3rd            | baht             | the currency |
      | I spent 200 on DBS the other week                          | the other week   | the month    |
      | I now earn five or six thousand a month                    | five or six      | the amount   |
      | make Book dentist appointment due sometime soon            | sometime soon    | the due date |

  Scenario: Anyone but the owner is refused before anything is read or sent
    Given a person who is signed out or signed in with another Google account
    When they send the assistant "I spent 1.2k on DBS last month"
    Then the request should be refused
    And nothing should be read, sent to the answer service or saved
```

## Assumptions

1. A value may be worked out from the owner's words, and is then marked with those words. This replaces the rule that a value must appear in the message exactly as typed, and the standing documents that state the old rule are amended. [human: intent §4]
2. The mark reads `Worked out from "<the owner's words>"`, sits beside the value in every section, and is readable as text without relying on colour. [auto]
3. A value counts as copied, with no worked-out mark, when it differs from the typed words only in capitals, spacing, punctuation, thousands commas, a currency sign attached to a figure or an ordinal ending ("3rd" gives 3). Today's "Suggested" marks on tidied wording stay. [auto]
4. A value carries either the worked-out mark or "Suggested", never both. Defaults (SGD, the current Singapore month) and drafted wording stay "Suggested". [human: intent §2.4]
5. The site, not the answer service, turns relative words into calendar dates and months, in Singapore days. [human: intent §8]
6. "Today", "tomorrow", "yesterday" and a number of days count from today. A weekday alone or with "next" is the first such day after today, and "last" with a weekday is the most recent one before today. "Last" with a month is the most recent such month before the current one. [auto]
7. "$", "dollars" and "bucks" name no particular currency, so SGD is used and marked "Suggested". "S$", "ringgit" and other wording that names one currency gives that currency, marked as worked out. A currency the site does not hold (such as "baht") is asked about and never replaced by SGD. [auto]
8. An approximate figure ("about fifteen") gives that figure, marked with the whole phrase. A range, two different values for one fact or a vague amount ("a few") is asked about. [auto]
9. A worked-out value that breaks a section's limits, or a currency that differs from a card's, is treated as the same typed value is today. Nothing is converted. [auto]
10. Any reply in the chat that adjusts an open proposal keeps the marks on the values it does not change. [auto]
11. An answer to a question has no proposal card and no mark. It names the card and the month in full, so a wrong reading shows. [auto]
12. This slice marks values a proposal would save. Finding an existing entry from a loose name, including "front end" for "Frontend" and a misspelt card name, belongs to assistant-finds-loosely-named-entries. [auto]
13. The rules for worked-out values and for naming the unclear part are the same in every section the assistant covers, including sections added later. [human: intent §2.4, §8]
14. Messages that work today lead to the same proposals. Older tests that require a refusal for wording now accepted are changed, and their safety checks stay. [human: intent §5, §8]
15. Empty state: when a section has no entries, or a month has no recorded amount, the assistant behaves as it does today. An amount for a card that does not exist is not saved, and a question about an unrecorded month says none is recorded. [auto]
16. Duplicates: a worked-out name or value that matches an existing entry gets the same warning or refusal as the same value typed exactly. [auto]
17. State and lifecycle: a worked-out date or month is fixed when the proposal is made, so approving after midnight saves what the card shows. If the entry or card is changed or deleted before Approve, today's behaviour and messages apply. [auto]
18. Persistence failure: an unavailable answer service, a failed save, or stored data that cannot be read for a question gives the same message as today. Nothing is shown as saved or answered that was not, and an unread figure is never given as zero. [auto]
19. Navigation and interruption: leaving or reloading the page drops the chat and any unapproved proposal with its marks, and saves nothing. A second press on Approve while a save is running does nothing, as today. [auto]

## Out of Scope

- Finding a loosely named entry, and asking which one is meant
- Drafting entries from rough points, and longer messages and replies
- Follow-ups after Approve, and more than one proposed change from one message
- Moving or finishing a task, and questions about tasks
- Any change to Ask, Study or Summary
- Sending more stored data to the answer service
- Publishing

## Deferred

- Trying messages in the owner's own words against the real answer service in SIT — the automated tests use scripted replies, so the owner does this by hand
