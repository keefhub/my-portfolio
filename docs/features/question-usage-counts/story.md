# See How Much I Have Asked

```gherkin
Feature: See how many questions I have asked
  As the site owner studying from my notes
  I want to see how many questions I asked today and this month
  So that I can follow how much I use the outside services, with no question or answer kept

  Scenario: Owner sees the counts grow as questions are answered
    Given the owner is signed in and has asked no questions this month
    And the owner is in the "Knowledge base" section
    When the owner asks three questions and each one is answered, two of them worded exactly alike
    Then the usage line shows "Questions today (UTC): 3" and "Questions this month (UTC): 3" straight after the third answer
    And the usage line shows the same two figures after the owner reloads the panel
    And the separate study line shows "Study requests today (UTC): 0" and "Study requests this month (UTC): 0", unchanged by the questions

  Scenario Outline: The two counts follow the UTC calendar
    Given the current UTC date is 2 December 2026
    And the owner asked <nov30> questions on 30 November 2026, <dec1> on 1 December 2026 and <dec2> on 2 December 2026
    When the owner opens the "Knowledge base" section
    Then the usage line shows "Questions today (UTC): <today>"
    And the usage line shows "Questions this month (UTC): <month>"

    Examples:
      | nov30 | dec1 | dec2 | today | month |
      | 0     | 0    | 0    | 0     | 0     |
      | 4     | 0    | 0    | 0     | 0     |
      | 0     | 3    | 0    | 0     | 3     |
      | 4     | 3    | 2    | 2     | 5     |

  Scenario Outline: Only a question that is answered is counted
    Given the owner has asked 2 questions today and all were answered
    When the owner asks a question and <case>
    Then the owner sees <shown>
    And the usage line shows "Questions today (UTC): <today>"

    Examples:
      | case                                          | shown                                              | today |
      | the notes cover it                            | an answer that lists the notes it used             | 3     |
      | the notes do not cover it                     | the answer that the notes do not cover it, with no sources | 3     |
      | the answering service is down                 | the plain message that the question could not be answered | 2     |
      | the key for the answering service is missing  | the plain message that the question could not be answered | 2     |

  Scenario: Usage that cannot be loaded is not shown as zero
    Given the owner has asked 5 questions today
    And the usage counts cannot be read
    When the owner opens the "Knowledge base" section
    Then the usage line shows "Usage could not be loaded."
    And the usage line does not show "Questions today (UTC): 0"
    And the usage line does not show "Study requests today (UTC): 0"
    And the owner can still open the notes and ask a question

  Scenario: No question or answer wording is kept, only the counts
    Given the owner asked "What does a zorblat mutex protect?" and received an answer
    When everything the site has stored apart from the owner's notes and posts is searched for the words of that question and of that answer
    Then no match is found
    And the only usage kept is the number of questions for each day

  Scenario Outline: Usage counts are refused to anyone but the owner
    Given <visitor> is not the owner
    When <visitor> asks for the usage counts
    Then the request is refused
    And no usage figure appears in the refusal

    Examples:
      | visitor                                           |
      | a person who is not signed in                     |
      | someone signed in with another Google account     |

  Scenario Outline: The usage line fits a phone in both themes
    Given the owner has the "<theme>" theme on a screen 375 pixels wide
    And the owner has asked 2 questions today
    When the owner opens the "Knowledge base" section
    Then the whole usage line is visible with no sideways scrolling
    And its text is readable against the "<theme>" background

    Examples:
      | theme |
      | light |
      | dark  |
```

## Assumptions

1. This slice depends on `ask-notes-with-sources`, which has no spec yet. It assumes that slice supplies the Ask area, an answer that lists its sources, the "not covered" answer and a plain message when a question cannot be answered, and this slice only adds counting to them and the usage line. [auto]
2. The usage line sits at the top of the Knowledge base section whichever area is open, so the figures stay visible when later slices add the Study area. It has two lines (decomposition Decision 17): a questions line with "Questions today (UTC)" and "Questions this month (UTC)", and a separate study line with "Study requests today (UTC)" and "Study requests this month (UTC)". The exact wording is this story's own and the spec may refine it; the study slices reuse these labels. [auto]
3. Days and months are UTC dates, taken when the answer is delivered, and the labels say "UTC" so the figures do not look wrong near local midnight (OVERVIEW §2 and invariant 4 of `CLAUDE.md`). [auto]
4. A question counts once, when its answer is delivered, including the answer that the notes do not cover it. A question that ends in the plain failure message is not counted. This follows the rule of the decomposition that a request which fails before reaching Anthropic is not counted, and applies it to every failure the owner can see. [auto]
5. Each answered question adds one, so the same question asked twice counts twice, and two questions answered at the same moment are both counted. [auto]
6. Editing, restoring or deleting a note or post never lowers a count; the figures are a record of use, not of the notes. [auto]
7. If a count cannot be saved after an answer is ready, the owner still sees the answer, the question is not counted and no message appears. Counting never blocks a question (intent §3). [human: intent §3]
8. The figures are whole numbers with no upper limit and no warning level. [human: intent §3]
9. The usage line is read when the section opens and refreshed after each answer on the same screen. A second tab shows the new figures after a reload. [auto]
10. Only a count per day and per kind of request is stored; no question or answer wording is stored anywhere. [human: intent §2.4, §5]
11. Only the owner's verified Google account may read the counts; any other request is refused before any count is read. [human: intent §5]
12. This slice builds both lines and the kept count for each kind of request (a question, a study request), but only a question is counted here. The study line is shown from this slice and reads 0 until a study slice exists; it is never added into the two question figures, and a question never moves it. The study slices (`quiz-and-flashcards-from-notes`, `summaries-from-notes`) only record each request they send to Anthropic against the study line, in the same UTC day and month, and decide which of their outcomes count. This keeps the owner's view of how many questions were asked today and this month (intent §6) separate from study use. [auto]
13. A failure to read the counts shows "Usage could not be loaded.", in the same style as the panel's other load messages, and does not block the rest of the section. [auto]

14. The usage line takes no input, so there is nothing to refuse as invalid. If the browser is offline, a question cannot be asked at all, so no count changes and the last figures shown stay on screen. [auto]

## Out of Scope

- A spending cap, a warning level or refusing a question because of how much has been used (intent §3).
- Cost in money, tokens or per model; only the number of questions.
- Counts per course, per day history or a chart.
- Counting quiz, flashcard or summary requests; the study slices record those against the study line this slice shows.
- Saving, listing or showing past questions or answers (intent §3).
- Any usage figure on a public page, feed or sitemap.
- Resetting or editing a count by hand.

## Deferred

- Counting a question whose request reached Anthropic and then failed, because it was still charged. Deferred because the figures are a guide to use, not a bill, and a stand-in cannot show this case.
- A list of the figures for each earlier day. Deferred until the owner asks for more than today and this month.
