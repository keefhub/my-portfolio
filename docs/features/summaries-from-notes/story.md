# Summarise A Course Or Topic

```gherkin
Feature: Summarise a course or topic from my notes
  As the site owner revising for a test
  I want a summary of one course or one topic written from my own notes
  So that I can re-read the main points in one place and open the notes behind them

  Scenario Outline: Owner gets a summary that names the notes it came from
    Given the owner is signed in and has these notes
      | Title                 | Course    |
      | Week 1 - Keys         | Databases |
      | Week 3 - Normal forms | Databases |
      | Week 1 - Packets      | Networks  |
    And every note is ready for searching
    When the owner asks for a summary of <request>
    Then a summary should appear within 3 seconds
    And the summary should list <cited> as its sources
    And the summary should not list <not cited>
    And opening each listed source should show that note
    And the outside services should have received only the topic, if one was asked for, and the text of the matching notes

    Examples:
      | request                  | cited                                         | not cited                          |
      | the course "Databases"   | "Week 1 - Keys" and "Week 3 - Normal forms"   | "Week 1 - Packets"                 |
      | the topic "normal forms" | "Week 3 - Normal forms"                       | "Week 1 - Keys", "Week 1 - Packets" |

  Scenario: Owner asks for a summary of a topic that only a blog post covers
    Given the owner has a published blog post about "caching"
    And none of the owner's notes mention "caching"
    When the owner asks for a summary of the topic "caching"
    Then the owner should see a message that the notes do not cover this
    And no summary should appear
    And no sources should be listed

  Scenario Outline: Owner changes or deletes a note and asks for a summary again
    Given the owner has a note "Week 3 - Normal forms" in the course "Databases"
    And the note says "Third normal form removes transitive dependencies"
    And the owner has <change>
    When the owner asks for a summary of the course "Databases"
    Then the summary should <result>
    And the sources should <source result>

    Examples:
      | change                                                              | result                                              | source result                       |
      | changed that sentence to "Boyce-Codd form tightens third normal form" | use the new sentence and never the old one          | list "Week 3 - Normal forms"        |
      | deleted the note "Week 3 - Normal forms"                            | not contain anything from the deleted note          | not list "Week 3 - Normal forms"    |

  Scenario: Owner asks for a summary while an outside service is down or a key is missing
    Given the owner has the note "Week 3 - Normal forms" in the course "Databases"
    And an outside service the summary needs is not answering or has no key
    When the owner asks for a summary of the course "Databases"
    Then the owner should see a plain message that the summary could not be written
    And no part of a summary should appear
    And the note "Week 3 - Normal forms" should still be in the list of notes with its text unchanged

  Scenario: A signed-out visitor or another Google account asks for a summary
    Given the request comes from a visitor who is signed out or from a Google account that is not the owner's
    When it asks for a summary of the course "Databases"
    Then the request should be refused
    And no note text should appear in the reply

  Scenario: Owner reloads after a summary and nothing of it is kept
    Given the owner has asked for a summary of the course "Databases" and read it
    When the owner reloads the page
    Then the summary should be gone
    And the Study area should not show the course or topic that was asked about
    And the count of study requests for today and this month should be one higher than before
    And the count of questions asked should be unchanged

  Scenario Outline: Owner reads a summary on a phone in either theme
    Given the owner has a summary on screen with its list of sources
    And the screen is 375 pixels wide
    And the <theme> theme is on
    When the owner reads the summary and the list of sources
    Then every line should be readable against its background
    And the page should not scroll sideways

    Examples:
      | theme |
      | light |
      | dark  |
```

## Assumptions

1. The Study area, its entry for a course or topic and its way of choosing what to make come from `quiz-and-flashcards-from-notes`, which has no spec yet. This slice adds "summary" as one more thing the owner can ask for there and adds no new input field. The phrases in the scenarios describe the action, and the spec maps them onto the labels that slice built. [auto]
2. A blank request, a request that is too long and a double tap on the action are refused or handled by the Study area exactly as that slice settled them; a summary adds no input of its own. [auto]
3. A summary is drawn from notes only, never from blog posts, published or draft (decomposition Decision 14). A topic that only a post covers gets the "notes do not cover this" message. [auto]
4. A request for a course uses only that course's notes. A request for a topic searches all notes, whatever their course. [auto]
5. When no note covers the request, including when the owner has no notes yet, the owner sees one plain "not covered" message, no summary and no sources, and nothing is sent to Anthropic (decomposition Decision 11). [auto]
6. A summary lists only the notes whose text it used, not every note that was searched. Each source opens the original note in the Notes area. [auto]
7. A note shown as "not yet searchable" is not used in a summary, the same as in answers (OVERVIEW §2 item 11). An edited note is used with its new text only, and a deleted note is never used or listed. [human: intent §5]
8. A summary request counts once on the study line of the usage counts, not on the questions line, and only when it reached Anthropic. A request refused, a "not covered" result and a failure before reaching Anthropic are not counted (decomposition Decision 17). The two lines belong to `question-usage-counts`, which has no spec yet. [auto]
9. The summary text, the course or topic asked about and the sources are never stored. Only the count of use is kept. [human: intent §5]
10. Only the topic (when the owner asked for a topic) and the text of the matching notes are sent to the outside services. The course only chooses which notes are read and is not sent. Nothing from posts, the profile, images or any other section, and no email address, is sent. [human: intent §5]
11. The 3-second limit assumes the outside services answer at once, as the stand-ins do in the test run. With real services the target is about 10 seconds (intent §2.2). The server waits for the whole summary and shows it once, so a failure partway shows only the plain message (decomposition Decision 10). [auto]
12. An outage or a missing key never touches the notes: they stay saved and unchanged. The exact wording of the plain message is left to the spec. [human: intent §5]
13. A summary that is several lines long wraps inside its container, and a long note title in the sources list wraps instead of widening the page. [auto]
14. Category 1, empty state: covered by scenario 2 and assumption 5. Category 2, boundaries: a course with many notes sends only the most relevant pieces up to the limit the Study area already uses, and the sources list only the notes behind those pieces. [auto]
15. Category 4, duplicates: two notes with the same title in different courses are told apart by their course in the sources list, as in the Notes area. A repeated request writes a new summary and is counted again. [auto]
16. Category 5, state changes: covered by scenario 3 and assumption 7. Category 6, persistence: covered by scenario 4; nothing is written, so no stored data can be corrupt. [auto]
17. Category 7, navigation: leaving the Study area while a summary is being written discards it, and nothing is saved. Category 8, time: a summary is not time-dependent, and the day and month of the count follow the usage slice (UTC). [auto]
18. Category 9, presentation: covered by scenario 7. The summary shows with its sources beneath it. [auto]
19. Category 10, permissions: covered by scenario 5. A second tab asking at the same moment is two independent requests, each counted. [auto]
20. Rendering of the summary as plain text or Markdown is left to the spec, as long as it adds no raw HTML from a note. [auto]

## Out of Scope

- Saving, exporting, printing or sharing a summary
- Editing a summary, or turning it into a note
- Summaries drawn from blog posts or from general knowledge
- A choice of summary length, style or language
- A history of earlier summaries
- Importing files, slides or photos to summarise

## Deferred

- Summarising a single note from the Notes area, which would need its own entry point on the note screen
- Showing which sentence of the summary came from which source, until the owner asks for it
