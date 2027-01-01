# Practice Questions From My Notes

```gherkin
Feature: Generate quiz questions or flashcards from my notes
  As the site owner studying for my courses
  I want to generate quiz questions or flashcards from my own notes for a course or a topic
  So that I can practise from what I wrote and see which note each item came from

  Scenario Outline: Owner generates study material from one course's notes, each item naming its source
    Given the owner is signed in and the screen is <screen> in the <theme> theme
    And the course "Biology" has the notes "Osmosis" and "Cell membranes, transport proteins and the fluid mosaic model of the plasma membrane"
    And the course "Chemistry" has a note "Solutions" that also mentions osmosis
    When the owner opens "Study", chooses "<kind>", picks the course "Biology", types the topic "osmosis" and chooses "Generate"
    Then a set of at most 10 items appears within 3 seconds
    And each item shows a prompt with its answer hidden behind "Show answer"
    And each item names a note from "Biology" as its source
    And no item names "Solutions" as its source
    And the outside services received only the topic and text from the "Biology" notes
    And no part of the screen needs sideways scrolling
    And choosing a named source opens that note

    Examples:
      | kind           | screen             | theme |
      | Quiz questions | 1280 pixels wide   | light |
      | Flashcards     | 375 pixels wide    | dark  |

  Scenario Outline: Owner asks for study material the notes do not cover
    Given <situation>
    When the owner chooses "Flashcards", leaves the course on "All courses", types the topic "Kerberos" and chooses "Generate"
    Then the owner should see "Your notes do not cover this."
    And no items are shown
    And no sources are listed
    And the usage shown does not change

    Examples:
      | situation                                                 |
      | the owner has no notes at all                             |
      | none of the owner's notes mention "Kerberos"              |
      | only a published blog post mentions "Kerberos"            |
      | only a draft blog post mentions "Kerberos"                |

  Scenario Outline: Owner chooses Generate without a usable course or topic
    Given the owner is on "Study" with the course on "All courses"
    And the topic is <topic>
    When the owner chooses "Generate"
    Then the owner should see "<message>"
    And no items are shown
    And what the owner typed is still in place
    And the usage shown does not change

    Examples:
      | topic                | message                                     |
      | empty                | Choose a course or type a topic.            |
      | three spaces         | Choose a course or type a topic.            |
      | 201 characters long  | Keep the topic to 200 characters or fewer.  |

  Scenario: Study material follows the current text of the notes
    Given the course "Biology" has a note "Cell walls" that first said "plant cell walls are made of chitin"
    And the owner edited it to say "plant cell walls are made of cellulose"
    And the course "Biology" had a note "Yeast" that the owner has deleted
    When the owner chooses "Flashcards", picks the course "Biology", types the topic "cell walls" and chooses "Generate"
    Then the cards use "cellulose" from "Cell walls"
    And no card mentions "chitin"
    And "Yeast" is not listed as a source

  Scenario Outline: Study material cannot be generated because an outside service is not available
    Given <situation>
    And the owner has the note "Osmosis" in the course "Biology"
    When the owner chooses "Quiz questions", picks the course "Biology" and chooses "Generate"
    Then the owner should see "<message>"
    And no questions or partial text are shown
    And the note "Osmosis" is still in the list of notes with its text unchanged
    And the usage shown does not change
    And the topic and course the owner chose are still in place

    Examples:
      | situation                              | message                                           |
      | the study service is not set up        | Study material is not set up yet.                 |
      | the study service is not answering     | Study material could not be generated. Try again in a moment. |

  Scenario: Generating twice in a row counts once and nothing is kept
    Given the owner's usage showed 4 requests today and 9 this month
    And the owner chose "Generate" twice in quick succession for the course "Biology"
    And one set of items is shown
    And the usage now shows 5 requests today and 10 this month
    When the owner reloads the page and opens "Study" again
    Then no set is shown
    And the usage still shows 5 requests today and 10 this month

  Scenario Outline: A visitor or another account asks for study material
    Given a request comes from <requester>
    When it asks the panel to generate flashcards for the course "Biology"
    Then the request is refused
    And no note text, source or usage count is returned
    And nothing is sent to an outside service

    Examples:
      | requester                                              |
      | someone who is signed out                              |
      | someone signed in with a Google account that is not the owner's |
```

## Assumptions

1. Study is an area of the Knowledge base section, beside Notes and Ask, with a choice between "Quiz questions" and "Flashcards", a course picker (starting on "All courses"), a "Topic" field and a "Generate" button. [auto]
2. This slice relies on the notes and their course labels (`study-notes-by-course`), on searchable notes and the course scope (`notes-searchable-by-meaning`, `ask-within-one-course`), and on the usage lines of `question-usage-counts`. None has a spec yet, so the course list, the "Your notes do not cover this." wording and the usage lines are taken from those stories and must match them when specced. [auto]
3. A set needs a course, a topic, or both. "All courses" with an empty or blank topic is refused, so the owner never asks for a set drawn from the whole library at once. A topic is trimmed and holds at most 200 characters. [auto]
4. A set has at most 10 items and has fewer when the notes cover less. The owner does not choose the count. [auto]
5. Every item has a prompt and an answer. A quiz question's prompt is the question; a flashcard's prompt is its front and its answer is its back. The answer stays hidden until the owner chooses "Show answer" on that item. [auto]
6. Each item names one source note by its title and course, and choosing the name opens that note in Notes. A long title wraps and never forces sideways scrolling. [auto]
7. Study material is drawn from notes only, never from blog posts, published or draft (`knowledge-base` decomposition Decision 14). With a course chosen, only that course's notes are used; with a topic and no course, every course's notes are searched. [auto]
8. Whether the notes cover the request is decided from the search results. When nothing relevant is found the owner sees "Your notes do not cover this.", Claude is not called, nothing is listed and nothing is counted. When part of the request is covered, the set holds only what the notes support. [auto]
9. Notes that are not yet searchable are left out, as they are for questions. A request whose notes are all not yet searchable shows the same "Your notes do not cover this." message. [auto]
10. A set is generated from the notes as they are at that moment. Nothing is cached, so an edited note's old text and a deleted note never appear. [auto]
11. The server waits for the complete set before replying. Any failure, or a reply that cannot be read as a set, shows only a plain message and never part of a set. [auto]
12. While a request is running, "Generate" is disabled and shows "Generating", so two quick taps send one request. Choosing "Generate" again later makes a new set that replaces the one on screen. [auto]
13. A set is never stored and has no address of its own. Reloading, leaving Study or using the browser back button drops it. Only the usage count remains. [human: intent §2.4, §5]
14. Each request that reaches Anthropic adds one to today's and this month's usage; a refused, blank, not-covered or failed-before-sending request adds nothing. [auto]
15. Only the topic and the text of the chosen notes are sent to Anthropic and DeepInfra. No blog post, profile, image, experience, project, certification or tech stack content and no email address is sent. [human: intent §5]
16. Only the owner, signed in with the Google account in `ADMIN_EMAIL`, can use Study; any other request is refused before anything is read, sent or counted. [human: intent §5]
17. Study works at 375 pixels wide with no sideways scrolling and reads correctly in the light and dark themes. [human: intent §5]
18. In the test run both outside services are stand-ins that answer at once, so a set appears in under 3 seconds. The real-key timing is a manual check. [human: intent §6]
19. Two tabs need no handling: each request is independent and nothing is shared between tabs. Study has no date logic of its own, since days and months are counted by the usage lines in UTC. [auto]

## Out of Scope

- Summaries of a course or topic (the next slice, `summaries-from-notes`)
- Study material drawn from blog posts
- Choosing the number of items, their difficulty or the question type
- Saving, exporting, printing or sharing a set
- Typing an answer and having it marked, scoring, progress or spaced repetition
- Editing, removing or regenerating a single item
- Streaming the set to the screen while it is written
- Importing files, slides or photos as a source of material

## Deferred

- Choosing several courses at once — deferred, one course or all courses covers the owner's stated need
- A choice of item count — deferred until the owner finds 10 too many or too few
- Typed-answer marking — deferred, needs a way to judge an answer against the notes without guessing
