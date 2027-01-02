# A Loosely Named Entry Is Found And Shown In Full

```gherkin
Feature: The assistant finds a loosely named entry and shows it in full
  As the site owner
  I want to name an entry the way I remember it, with typos, short forms or only part of its title
  So that the assistant acts on the right entry without my typing the stored title

  Scenario: A short form finds a task and nothing is deleted before it is confirmed
    Given the board holds the task "Book dentist appointment" and no other task about a dentist
    When the owner types "delete dentist appt"
    Then the chat shows a delete proposal for "Book dentist appointment"
    And the proposal marks that name as worked out from "dentist appt"
    And the task stays on the board until the owner presses Approve and then confirms the delete

  Scenario Outline: A loose name finds the entry in every section
    Given <entry> is the only stored <kind> that fits "<typed>"
    When the owner asks to change or delete it as "<typed>"
    Then the proposal shows the full stored name <entry>, marked as worked out from "<typed>"
    And nothing is saved until the owner presses Approve, and a delete also needs its separate confirmation

    Examples:
      | kind                | typed               | entry                                       |
      | spending card       | dbs altitute        | "DBS Altitude"                              |
      | certification       | aws saa             | "AWS Certified Solutions Architect Associate" |
      | experience entry    | acme enginer        | "Software Engineer" at "Acme Pte. Ltd."     |
      | project             | site portfolio      | "Portfolio site"                            |
      | tech stack category | front end           | "Frontend"                                  |
      | blog post           | greenhouse          | "Notes from my greenhouse"                  |
      | study note          | normalisaton        | "Database normalisation"                    |
      | subscription        | netflx              | "Netflix"                                   |
      | subscription tag    | entertainmnt        | "Entertainment"                             |
      | friend repayment    | jo diner            | "Dinner with Jo"                            |

  Scenario Outline: A loose name for an entry that a change points to is understood
    Given <entry> is stored
    When the owner types "<message>"
    Then the proposal shows <proposed>, using the full stored name of <entry>
    And each worked-out name is marked with the owner's words it came from

    Examples:
      | message                                | entry                   | proposed                                      |
      | add js to front end                    | the category "Frontend" | the tool "JavaScript" in "Frontend"           |
      | jo paid me back twenty on dbs altitute | the card "DBS Altitude" | a repayment on "DBS Altitude"                 |
      | tag netflix as entertainmnt            | the tag "Entertainment" | the tag "Entertainment" on the Netflix entry  |

  Scenario: A loose name that fits two entries is asked about
    Given the board holds "Book dentist appointment" and "Pay dentist bill"
    When the owner types "delete the dentist task"
    Then the chat asks which task is meant and lists both full titles, with no proposal
    And the question and every request to the assistant service hold no stored title the owner did not type, beyond what the assistant sends today
    When the owner replies "the apointment one"
    Then the chat shows a delete proposal for "Book dentist appointment"

  Scenario: A weak match is asked about even when it is the only one
    Given "Book dentist appointment" is the only task that shares a word with "dentist visit"
    When the owner types "delete dentist visit"
    Then the chat asks which task is meant and lists "Book dentist appointment", with no proposal and no Approve
    When the owner replies "yes"
    Then the chat shows a delete proposal for "Book dentist appointment"

  Scenario: A name that fits nothing is reported by name
    Given no certification shares a word, a short form or a near spelling with "forklift licence"
    When the owner types "delete my forklift licence certification"
    Then the chat says that no certification matching "forklift licence" was found and nothing was changed
    And no proposal is shown

  Scenario: An exact title goes straight to its entry
    Given the Projects list holds "Portfolio site" and "Portfolio site redesign"
    When the owner types "delete portfolio site"
    Then the chat shows a delete proposal for "Portfolio site" without asking which one
    And the name carries no worked-out mark

  Scenario: Someone who is not the owner is refused
    Given a request that is signed out or from another Google account
    When it asks the assistant to delete "dentist appt"
    Then it is refused, and no entry is read, named, sent or changed
```

## Assumptions

1. A name that equals a stored title, ignoring capitals, spacing and punctuation, means that entry, with no question and no mark. Messages that work today lead to the same proposals. [human: intent §5]
2. A loose match is strong when every naming word the owner typed fits the title. A word fits when it is the same word, a near spelling, a short form or the initials of consecutive title words. Word order, capitals, spacing and punctuation are ignored, and words such as "my", "the" or "card" are not naming words. [auto]
3. A near spelling is one wrong, missing, extra or swapped letter in a word of four or five letters, and up to two in a longer word. In a word of three letters or fewer, one such letter counts only as a weak match, so the chat asks which one is meant and never picks the entry itself. [auto]
4. A short form is the start of a word, or letters of the word in order beginning with its first letter ("appt", "js" for "JavaScript"). [auto]
5. A match is weak when only some of the typed naming words fit the title. A weak match always gets a question, and a strong match wins over weak ones. [auto]
6. Two or more strong matches fit equally well and are asked about, unless exactly one is an exact title. [human: intent §5]
7. A loosely found name is a worked-out value, so the proposal marks it with the owner's words, and it uses the same mark as every other worked-out value. [human: intent §5]
8. The site matches names itself, and no stored title, name or note goes to any outside service for matching. A name that shares no words, short form or near spelling with the stored title is not found. [human: intent §4]
9. The which-one question keeps today's wording and rules in every section: the owner picks by title, position or a distinguishing word, now also loosely typed, a long list names five and says how many more, and after three unsettled questions the assistant asks for the full title. [auto]
10. "Yes" picks the entry of a question that lists only one, and "no" gets the "No ... matching ... was found" reply. [auto]
11. An experience entry can be named by its title, its company or both. A friend repayment is named by its note, and entries that share a name are told apart by what the question already shows for them today. [auto]
12. The same matching applies when a subscriptions question names a card. [auto]
13. Empty state and boundaries: an empty list gets the not-found reply. A blank name, or one made only of non-naming words, finds nothing and never stands for "the only entry". [auto]
14. Invalid input: a change that the section refuses today is still refused on the found entry. [auto]
15. Duplicates: two entries with the same name are listed and picked by position, as today. [auto]
16. State and time: every message and every reply to a question reads the entries fresh, so a removed entry is never proposed. N/A for time, because matching uses no date. [auto]
17. Persistence failure: N/A for saving, because this slice stores nothing. A list that cannot be read gives today's failure reply and no proposal. [auto]
18. Navigation: a reload empties the chat and any open question, as today. [auto]
19. Presentation: the full stored name wraps on a 375 px screen, and the question and mark are read out by the chat as other replies are. [auto]
20. This slice depends on "Values in everyday wording are understood and marked" for the mark and the reply for an unclear part. [auto]

## Out of Scope

- Finding an entry by meaning when its name shares no words with what was typed
- Sending stored titles to Anthropic or any other outside service
- Several proposed changes, or a bulk delete, from one message
- Changes to the search boxes in the admin panel, to Ask, Study or Summary
- Moving or finishing a task, and questions about tasks (a later slice)
- Referring to a just approved entry as "it" (a later slice)

## Deferred

- Remembering which entry the owner picked for a name — deferred, because it would need stored history and asking again is safe
