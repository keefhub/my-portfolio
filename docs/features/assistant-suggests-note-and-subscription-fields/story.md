# Assistant Suggests Note And Subscription Fields

```gherkin
Feature: The Overview assistant suggests the wording the owner left out for study notes and subscriptions
  As the site owner
  I want the assistant to fill in the wording of a note or subscription I only described in a few words, and to ask for the facts it must not guess
  So that I can approve a complete note or subscription without opening the Knowledge base or the Subscriptions section

  Scenario: Owner adds a note from a few points and sees the structure marked as suggested
    Given the owner is signed in and the Overview chat is open
    When the owner types "add a note under course Networking: a /24 has 256 addresses, 254 usable; a /30 has 4 addresses, 2 usable"
    Then the chat should show a proposed new note under the course "Networking" with a title and text marked "Suggested"
    And the course "Networking" should be shown without the mark "Suggested"
    And the proposed text should contain the two points the owner gave and no other figure or claim
    And no note should be saved yet
    When the owner presses Approve
    Then the Knowledge base should list the note under "Networking" with exactly the proposed title and text

  Scenario: Owner names only a topic and gets an outline with no facts in it
    Given the owner is signed in and the Overview chat is open
    When the owner types "add a note on subnetting under course Networking"
    Then the chat should show a proposed new note whose text is an outline of headings, marked "Suggested"
    And the outline should state no figure, definition or claim about subnetting
    And no note should be saved yet

  Scenario: Owner gives no course and is asked for it
    Given the Knowledge base holds notes under "Networking" and "Databases"
    When the owner types "add a note on subnetting"
    Then the chat should show one short question asking which course the note belongs to
    And no proposal should be shown
    When the owner types "Networking"
    Then the chat should show a proposed new note under the course "Networking" with a suggested title and outline marked "Suggested"
    And no note should be saved yet

  Scenario: Owner replies to adjust a proposed note before approving
    Given the chat shows a proposed new note "Subnetting basics" under "Networking" with its text marked "Suggested"
    When the owner types "shorter, and call it Subnetting"
    Then the chat should show the same proposal with the title "Subnetting" and a shorter text
    And no second proposal should be shown
    And no note should be saved yet

  Scenario: Owner adds a subscription without a price and is asked for it
    Given the owner is signed in and the Subscriptions section does not list "Netflix"
    When the owner types "add netflix, SGD, monthly, renews on the 14th"
    Then the chat should show one short question asking for the price of "Netflix"
    And no proposal should be shown
    When the owner types "15.90"
    Then the chat should show a proposed new subscription with the price 15.90 and the currency "SGD" without the mark "Suggested"
    And the name "Netflix" should be marked "Suggested"
    And no subscription should be saved yet
    When the owner presses Approve
    Then "Netflix" should appear in the Subscriptions section at SGD 15.90 monthly, renewing on the 14th

  Scenario: Owner gives only a name and the assistant suggests a monthly period but guesses no price, currency or renewal day
    Given the owner is signed in and the Subscriptions section does not list "Spotify"
    When the owner types "add spotify"
    Then the chat should show one short question asking for the price, the currency and the renewal day of "Spotify"
    And no proposal should be shown
    And the Subscriptions section should not list "Spotify"
    When the owner types "9.99 SGD, renews on the 5th"
    Then the chat should show a proposed new subscription with the billing period "monthly" marked "Suggested"
    And the name "Spotify" should be marked "Suggested"
    And the price 9.99, the currency "SGD" and the renewal day 5 should not be marked "Suggested"
    And no subscription should be saved yet

  Scenario: Owner states a yearly period and the suggested monthly period is replaced
    Given the owner is signed in and the Subscriptions section does not list "Dropbox"
    When the owner types "add dropbox, 120 SGD, renews on 3 March"
    Then the chat should show a proposed new subscription with the billing period "monthly" marked "Suggested"
    When the owner types "make it yearly"
    Then the chat should show the same proposal updated with the billing period "yearly" without the mark "Suggested"
    And no subscription should be saved yet

  Scenario: Stored notes and subscriptions are never sent to the answer service for a suggestion
    Given the Knowledge base holds a note titled "Routing notes" with text "OSPF uses cost"
    And the Subscriptions section lists "Netflix" at SGD 15.90 monthly
    When the owner types "add a note on subnetting under course Networking"
    And the owner types "add spotify, SGD 9.90, monthly, renews on the 3rd"
    Then each request sent to the answer service should hold only the fixed instruction text, today's date, the tag names and the owner's messages and earlier turns of the open chat
    And no request should contain "Routing notes", "OSPF uses cost", "Netflix", "15.90" or any stored note or subscription id

  Scenario: The answer service is unavailable while the assistant would suggest note or subscription fields
    Given the answer service is unavailable
    When the owner types "add a note on subnetting under course Networking"
    Then the chat should show a plain message that the assistant is not available right now
    And no proposal should be shown
    And the Knowledge base should be unchanged
```

## Assumptions

1. A study note's judgement fields are its title and the structure of its text (headings, bullets, order). The course, and every figure, definition or claim in the text, come from the owner's words and are never suggested. A topic with no points gets an outline of headings only. [auto]
2. A subscription has two suggestible values: the wording of its name (capital letters, spacing) and, when the owner gave no billing period, a monthly billing period. Both are marked "Suggested", and a billing period the owner states (monthly or yearly, in the instruction or a reply) replaces the suggestion and carries no mark. The price, currency, renewal day and, for a yearly plan, the renewal month are facts: they are taken from the owner's words or asked for, never guessed. This follows the owner's ruling that amended intent §6 line 3. [human: intent §6]
3. When one or more facts are missing, the assistant asks one short question that names every missing fact at once. The owner's next message answers it and the same proposal is built on the chat's earlier turns. The question turn is the one `assistant-asks-when-unsure` provides. [auto]
4. A note without a course is asked for the course, because the Knowledge base requires one and the assistant must not invent a course label. The question names the courses the notes already use. [auto]
5. Every value the owner did not type is marked "Suggested" on the proposal card, with the shared mark `assistant-suggests-task-fields` introduced. A value the owner typed, including one given in a reply, carries no mark. [human: intent §5]
6. A change to a note or subscription keeps the old and new value of each field. A value is marked "Suggested" only when the owner asked the assistant to word it ("tidy the note", "shorten it"). A field the instruction does not mention stays as stored and is not marked. [auto]
7. A reply that adjusts a note proposal updates the one open proposal. A note or subscription is saved only on Approve, through the section's own owner-only save with the section's own rules, as `assistant-writes-study-notes` and `assistant-manages-subscriptions` settle. A saved note is set up for searching as any note is. Reject and a page reload leave every entry unchanged. [human: intent §5]
8. Only the assistant's fixed instruction text, today's weekday and Singapore date, the tag names, the task summary this goal already approved and the open chat's earlier turns go to Anthropic. No stored note title or text and no stored subscription name or price is sent for a suggestion. [human: intent §5]
9. A suggested value the section cannot hold (for example a title over its length limit) is shown marked, and Approve is unavailable until it is valid. [auto]
10. Taxonomy sweep. Empty and zero: an empty Knowledge base or Subscriptions list changes nothing here, and a note topic with no points is the outline scenario. Boundaries and precision: the section's own limits apply unchanged and a price keeps at most two decimals. Invalid input: a price the owner gives that is negative or has too many decimals is shown marked and cannot be approved, as `assistant-manages-subscriptions` settles (assumption 9). Duplicates: a name or title already listed is allowed as the sections allow, and a name matching two entries is the which-one question of `assistant-asks-when-unsure`. State conflicts: an entry deleted in another tab before Approve gives the section's own "no longer exists" answer and saves nothing. Persistence failure and unavailable service: the last scenario and `assistant-adds-task` settle a plain message with nothing saved. Navigation: the chat lives in the open page, so a reload loses an unapproved proposal and saves nothing. Offline and time: no date is computed here; renewal days are the owner's. Presentation: the card and its "Suggested" marks read at 375 pixels wide in both themes, using only the site's colour tokens, and the mark is a word, never colour alone. Multi-actor: only the owner reaches the assistant, checked before anything is read or sent, as the earlier slices settle. [auto]
11. The slice adds no table, route, setting, dependency or outside service. Nothing it proposes appears on any public page, feed or sitemap, in Publish or in the Not live list. [human: intent §3, §4, §5]

## Out of Scope

- Suggesting a subscription's price, currency, renewal day or renewal month (only the name's wording and a monthly billing period are suggested)
- Suggesting a subscription tag or income
- Suggesting a note's course or any factual content of a note's text
- Writing a full study note on a topic from the assistant's own knowledge
- Editing a value directly on the proposal card
- Several notes or subscriptions from one instruction
- Sending the content of existing notes or subscriptions to Anthropic to shape suggestions

## Deferred

- Suggesting a course from the note's topic and the existing courses — deferred until the owner asks, because a wrong course puts a note out of sight
- Suggested subscription tags from the name — deferred, the tag link is saved through a separate route the assistant does not use
