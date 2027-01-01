# Ask A Question Of My Notes

```gherkin
Feature: Ask a question of my notes and get an answer that names them
  As the site owner studying for a course
  I want to ask a question in my own words and get an answer written only from my notes, with the notes it came from listed
  So that I can trust the answer, check it against what I wrote, and stop hunting through scattered apps

  Scenario: Owner asks a question a saved note answers and sees the answer with its source
    Given the owner is signed in and has saved a note titled "Process scheduling" in the course "Operating Systems"
    And the note says "Round robin gives each process a time slice of 10 ms"
    And the note was saved less than a minute ago
    And the outside services reply at once
    When the owner opens "Ask" in the "Knowledge base" section, types "How long is a round robin time slice?" and chooses "Ask"
    Then the owner should see an answer that says the time slice is 10 ms within 3 seconds
    And the owner should see "Sources" listing "Process scheduling" with the course "Operating Systems"
    And the outside services should have received only the question and text from the matching notes
    And no key for the answer service should appear anywhere in the panel or in the reply
    And reloading the page should show an empty "Ask" screen with no earlier question or answer

  Scenario Outline: Owner opens a listed source from an answer on a phone
    Given the owner is signed in on a screen 375 pixels wide using the <theme> theme
    And an answer has listed the source "Process scheduling"
    When the owner chooses "Process scheduling" under "Sources"
    Then the note "Process scheduling" should open with its title, course and full text
    And the question, the answer and the sources should have shown with no sideways scrolling

    Examples:
      | theme |
      | light |
      | dark  |

  Scenario Outline: Owner asks something the notes do not cover
    Given the owner is signed in and <notes>
    When the owner asks "What is the capital of Australia?"
    Then the owner should see "Your notes do not cover this question."
    And the owner should see no "Sources"
    And the owner should see no answer drawn from anything outside the notes

    Examples:
      | notes                                              |
      | has saved notes that are only about other topics   |
      | has not saved any notes yet                        |

  Scenario: Owner edits a note and the next answer uses the new text only
    Given the owner is signed in and the note "Process scheduling" says "Round robin gives each process a time slice of 10 ms"
    And the owner has asked "How long is a round robin time slice?" and seen 10 ms
    When the owner changes the note to say "Round robin gives each process a time slice of 20 ms" and saves it
    And the owner asks "How long is a round robin time slice?" again within a minute
    Then the owner should see an answer that says the time slice is 20 ms
    And the answer should not mention 10 ms
    And "Process scheduling" should be listed once under "Sources"

  Scenario: Owner deletes a note and it never appears in an answer again
    Given the owner is signed in and the note "Process scheduling" is the only note that answers "How long is a round robin time slice?"
    When the owner deletes the note "Process scheduling" and confirms the delete
    And the owner asks "How long is a round robin time slice?"
    Then the owner should see "Your notes do not cover this question."
    And "Process scheduling" should not appear under "Sources" or anywhere in the answer

  Scenario Outline: Owner asks while an outside service cannot answer
    Given the owner is signed in and has saved the note "Process scheduling"
    And <condition>
    When the owner asks "How long is a round robin time slice?"
    Then the owner should see "Answers are not available right now. Your notes are saved."
    And the owner should see no partial answer and no "Sources"
    And the note "Process scheduling" should still be in the notes list with its text unchanged

    Examples:
      | condition                                |
      | the answer service is down               |
      | the answer service key is not set        |
      | the search service is down               |

  Scenario Outline: A signed-out visitor or another Google account asks a question
    Given <person>
    When a request to ask "How long is a round robin time slice?" reaches the site
    Then the request should be refused
    And the response should contain no note text and no source
    And the outside services should have received nothing

    Examples:
      | person                                                      |
      | nobody is signed in                                         |
      | someone is signed in with a Google account that is not the owner's |
```

## Assumptions

1. Notes exist with a title, a course and text, and are saved, listed, edited and deleted as `study-notes-by-course` builds them; each saved note is made searchable within the save as `notes-searchable-by-meaning` builds it. Neither has a spec yet, so this slice relies on their stories only. [auto]
2. The Ask area is a new area of the "Knowledge base" section, next to Notes. It has one question box and an "Ask" button. [auto]
3. This slice searches all of the owner's notes. It does not search blog posts and has no course limit; those come in `ask-within-one-course` and `ask-about-blog-posts`. [auto]
4. Each answer shows its text, then a "Sources" list. Each source shows the note title and course. Choosing a source opens that note in the Notes area. A note that supplied several pieces is listed once, and at most 5 sources are listed, most relevant first. The cap of 5 applies to the notes whose text is sent to the answer service, so every source listed is a note the answer was written from and no note the answer used is left out of the list. [auto]
5. The server replies once the answer and its sources are complete and shows a waiting message while it works; it never shows text that arrives partway, so no partial or garbled answer can appear. [auto]
6. When the search finds nothing relevant, the answer is "Your notes do not cover this question." with no sources, and the answer service is not called. When it finds pieces, the answer service is told to answer only from them and to say they do not cover the question if they do not. [auto]
7. A note shown as not yet searchable is not used in answers. An edited note whose new text could not be set up for searching is also not used, so the old text never comes back. [human: intent §5]
8. One plain message covers every failure: "Answers are not available right now. Your notes are saved." The question stays in the box so the owner can try again. A missing key, an outage, a timeout and a browser that cannot reach the site all show it. [auto]
9. A blank question, or one with only spaces, keeps "Ask" disabled. A question over 1000 characters is refused in the panel with a message that gives the limit, and nothing is sent. [auto]
10. "Ask" is disabled while an answer is being written, so a double tap sends one question. Asking again replaces the earlier question and answer on screen. [auto]
11. Questions and answers are held in the page only. Reloading or leaving the Ask area clears them, and nothing of them is stored. A count of use is added in `question-usage-counts`. [human: intent §3]
12. Only the question and the text of the matching notes go to the outside services. No profile, image, experience, project, certification or tech stack content and no email address is sent. [human: intent §5]
13. A source whose note was deleted after the answer was written opens the Notes list with "That note no longer exists." [auto]
14. Two notes with the same title in different courses are told apart by the course shown beside each title. [auto]
15. The Ask screen works at 375 pixels wide in both themes using only the tokens in `globals.css`. A long answer, note title or course name wraps and never scrolls sideways. [human: intent §5]
16. The answer service key and the search service key are read only on the server. The test run uses stand-in values and a stand-in answer that is built from the supplied pieces, so no real provider is called. [human: intent §5]
17. The ask request is owner-checked before the body is read and before anything is stored or sent. [human: intent §5]
18. Edge-case sweep, empty state: a question with no notes saved is covered by the second row of the "do not cover" scenario. [auto]
19. Edge-case sweep, boundaries and invalid input: the question limits are in assumption 9 and the source limit is in assumption 4. These are not given a scenario of their own because the story is at its size limit. [auto]
20. Edge-case sweep, duplicates: assumptions 4, 10 and 14. [auto]
21. Edge-case sweep, state and lifecycle: the edited and deleted note scenarios cover the main cases, with assumptions 7 and 13 for the rest. [auto]
22. Edge-case sweep, persistence failure: covered by the outage scenario. A failed read of notes shows the same plain message, never an empty answer that looks like "not covered". [auto]
23. Edge-case sweep, navigation and interruption: reload and leave are covered by assumption 11 and the first scenario. A deep link to a note that does not exist is covered by assumption 13. [auto]
24. Edge-case sweep, offline and time: N/A for dates, because the feature shows no date. An offline browser is covered by assumption 8. [auto]
25. Edge-case sweep, presentation and scale: the phone and theme scenario and assumption 15. [auto]
26. Edge-case sweep, multi-actor and permissions: the signed-out and other-account scenario covers who may ask. Two browser tabs each ask and answer from the notes as saved at that moment, so there is no shared state to conflict. [auto]

27. This slice adds the answer service setting `ANTHROPIC_API_KEY` and the ask route, so it updates `CLAUDE.md` (Settings and Routes) and `Reference.md` to name them; `.claude/repo-profile.md` is left unchanged, and its stale settings count is recorded as an open finding in `docs/requirements/knowledge-base.md`; the key is never in the repo, the browser, a page, a reply or a log, and the first scenario checks it is not in the panel or the reply. [human: intent §4]

## Out of Scope

- Searching blog posts, published or draft, which is `ask-about-blog-posts`.
- Limiting a question to one course, which is `ask-within-one-course`.
- Counting or showing the use of questions, which is `question-usage-counts`.
- Quiz questions, flashcards and summaries.
- Saving questions, answers or any conversation history. [human: intent §3]
- Following up on an earlier answer; each question is answered alone.
- Showing the answer as it is being written.
- A limit on cost or a refusal to answer because of use. [human: intent §3]
- Answers from general knowledge outside the notes. [human: intent §3]
- Importing files, slides or photos. [human: intent §3]
- Any change to the public site, the blog, the feeds or the sitemap. [human: intent §3]

## Deferred

- Showing the exact passage of the note that supported the answer — deferred until the owner finds that opening the whole note is too slow to check.
- A button to copy an answer — deferred until the owner asks for it.
- Rating an answer — deferred, because ratings would have to be stored and nothing is stored from a question.
