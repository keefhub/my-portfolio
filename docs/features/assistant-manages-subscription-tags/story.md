# Assistant Manages Subscription Tags

```gherkin
Feature: Ask the assistant to manage subscription tags and a subscription's tag
  As the site owner
  I want the Overview assistant to propose adding, renaming and deleting tags and tagging a subscription
  So that I can keep my subscription tags in order from one chat line

  Scenario Outline: The assistant adds or renames a tag and saves it after Approve
    Given the owner is signed in and has a tag named "Entertainment"
    When the owner types "<instruction>" in the assistant
    Then the chat should show a proposed tag change "<proposal>"
    And nothing should be saved yet
    When the owner presses Approve
    Then the Subscriptions section should show the tag "Streaming" after a reload

    Examples:
      | instruction                                 | proposal                              |
      | add a tag Streaming                         | new tag "Streaming"                   |
      | rename the tag Entertainment to Streaming   | "Entertainment" renamed to "Streaming" |

  Scenario: The assistant names what goes with a tag before it is deleted
    Given the owner has a tag "Streaming" on the subscriptions "Netflix" and "Spotify"
    When the owner types "delete the tag Streaming" in the assistant
    Then the chat should show a proposed delete of "Streaming" saying its tag is removed from 2 subscriptions
    And the subscriptions "Netflix" and "Spotify" should be kept
    And nothing should be deleted yet
    When the owner presses Approve and then confirms the delete
    Then the tag "Streaming" should be gone after a reload
    And "Netflix" and "Spotify" should show no tag

  Scenario Outline: The assistant sets or clears the tag of a subscription
    Given the owner has a subscription "Netflix" at SGD 15.90 a month paid by "Visa", tagged "<old tag>"
    And the owner has a tag "Streaming"
    When the owner types "<instruction>" in the assistant
    Then the chat should show a proposed change of the tag of "Netflix" from "<old tag>" to "<new tag>"
    And after the owner presses Approve "Netflix" should show the tag "<new tag>" after a reload
    And "Netflix" should still show SGD 15.90 a month paid by "Visa"

    Examples:
      | old tag       | instruction                    | new tag   |
      | Not set       | tag Netflix as Streaming       | Streaming |
      | Entertainment | clear the tag of Netflix       | Not set   |

  Scenario: A change that does not mention the tag keeps the tag
    Given the owner has a subscription "Netflix" in SGD tagged "Streaming"
    When the owner types "change Netflix to SGD 17.90" in the assistant
    Then the chat should show a proposed change of the price only, with no change of tag
    And after the owner presses Approve "Netflix" should show the price 17.90 and the tag "Streaming" after a reload

  Scenario: A tag name that cannot be saved is shown marked and cannot be approved
    Given the owner has a tag "Streaming"
    When the owner types "add a tag streaming" in the assistant
    Then the chat should show the proposed tag marked as already in use
    And the proposal should have no working Approve
    And nothing should be saved

  Scenario: An instruction that fits more than one tag or subscription is asked about
    Given the owner has the tags "Streaming" and "Streaming Video"
    When the owner types "delete the tag Stream" in the assistant
    Then the chat should ask one short question naming the tags the owner can pick
    And the question should have no Approve and nothing should be saved
    When the owner answers with "Streaming Video"
    Then the chat should show a proposed delete of "Streaming Video"

  Scenario: Rejecting a tag proposal saves nothing
    Given the chat shows a proposed tag change
    When the owner presses Reject
    Then the Subscriptions section should show the same tags and the same tag on every subscription after a reload

  Scenario: Stored tag and subscription names stay on the site and only the owner can ask
    Given the owner has a tag "Streaming" and a subscription "Netflix Premium 4K"
    When the owner types "tag Netflix as Streaming" in the assistant
    Then no stored tag name, subscription name, price or id should be sent to the outside answer service, only what the owner typed
    And a request from a visitor who is signed out or not the owner should be refused before anything is read or sent
    And nothing should be published, and the tags should appear on no public page, feed or sitemap
```

## Assumptions

1. The assistant proposes to add, rename or delete a tag and to set, replace or clear a subscription's one tag; each is saved by the browser only after Approve, through the existing tags route, and a delete also needs a separate confirmation. [human: intent §2.4]
2. A subscription named in the instruction is found on the server by its name; a tag named in the instruction is found on the server by its name, ignoring capital letters. An exact full name picks one; no match, or more than one, becomes the one short question of `assistant-asks-when-unsure`, built on the server from what it read and never sent to the answer service. [auto]
3. A delete proposal for a tag says how many subscriptions lose the tag and names them; the subscriptions themselves are kept. [human: intent §5]
4. A tag name follows the tag's own rules (1 to 30 characters, unique ignoring capitals); a name that breaks them, or an unknown tag in a change, is shown marked and cannot be approved. The server still refuses it. [human: intent §2.4]
5. A tag proposal shows the old and new value; a value the owner typed is never marked "Suggested", and the assistant never picks a tag the owner did not name. [auto]
6. A change of a subscription's six values that does not mention the tag shows no tag change and keeps the stored tag and payment, and a tag change leaves the six values and the payment as they are. [human: intent §5]
7. When the tag was removed or renamed elsewhere before Approve, or the save fails, the chat says the change was not saved, keeps the owner's proposal on screen and stored data is as it was. [auto]
8. A proposal that has not been approved is lost on a reload and saves nothing; the chat is never stored. [human: intent §3]
9. No saved version is kept, nothing is published, and no outside service gets more than the owner's typed instruction and the earlier turns already allowed. [human: intent §5]
10. Taxonomy sweep. Empty and zero: no tags yet still allows "add a tag", and a rename or delete then becomes the question. Boundaries and precision: tag names follow the 30-character limit, covered by the marked-proposal scenario. Invalid input: an empty or over-long name is marked and not approvable, as in the duplicate scenario. Duplicates: covered by the duplicate-name scenario and the which-one question. State conflicts: see assumption 7. Persistence failure: a failed answer service gives the plain message of `assistant-adds-task` and saves nothing. Navigation: see assumption 8. Offline and time: N/A, no date is computed and the assistant needs the network. Presentation: the proposal's tag lines and the list of affected subscriptions read at 375 pixels wide in both themes, using the site's colour tokens, with the status never shown by colour alone. Multi-actor: only the owner reaches the assistant, checked first. [auto]

## Out of Scope

- Spending cards, the monthly income, spending amounts and friend repayments (later slices of the goal)
- Answering questions about stored tags or subscriptions (a later slice)
- Choosing a different currency default for a missing currency
- Giving a subscription more than one tag
- Any change to the tag filter, monthly totals, charts or spend pie by tag
- Publishing, saved versions or any public page, feed or sitemap

## Deferred

None.
