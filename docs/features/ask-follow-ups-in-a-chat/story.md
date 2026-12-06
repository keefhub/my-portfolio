# Ask Follow-Up Questions In A Chat

```gherkin
Feature: Ask follow-up questions in a chat
  As the site owner studying from my notes
  I want to ask in one chat where a follow-up builds on the questions before it and answers appear as they are written
  So that I can study by conversation without retyping the topic each time

  Scenario: Owner asks a follow-up that does not restate the topic and it is answered below the first answer
    Given the owner has a searchable note "Entropy basics" that explains entropy with three points
    And the owner asked "What is entropy?" and the answer named "Entropy basics"
    When the owner asks "Explain the second point more simply"
    Then the new question and its answer should appear below the first answer
    And the first question and answer should still be on screen
    And the answer should be about the second point of "Entropy basics"
    And the sources of the new answer should include "Entropy basics"
    And the day's question count should have gone up by 2

  Scenario: Owner watches an answer appear while it is being written
    Given the owner has a searchable note "Entropy basics"
    When the owner asks "What is entropy?"
    Then the answer should start to show before it is complete
    And the answer should grow as more of it is written
    And no sources should be listed until the answer is complete
    And when the answer is complete its sources should appear, including "Entropy basics"

  Scenario: Owner starts a new chat and its first question does not use the earlier chat
    Given the owner has a searchable note "Entropy basics" and a searchable note "Titration"
    And the owner asked "What is entropy?" and then "Explain the second point more simply" in the open chat
    When the owner chooses "New chat"
    Then the chat should be empty
    When the owner asks "Explain the second point more simply"
    Then the owner should see an answer saying the notes do not cover the question
    And the answer should list no sources

  Scenario: The answer service fails partway through an answer
    Given the owner has a chat with one question and its finished answer
    When the owner asks a follow-up and the answer stops partway
    Then the owner should see a plain message that the answer could not be finished
    And no part of the unfinished answer should stay on screen
    And the first question and answer should be unchanged
    And the day's question count should not have gone up for the follow-up
    When the owner asks the same follow-up again
    Then the follow-up should be answered below the first answer

  Scenario: A long chat only remembers its most recent turns
    Given the owner has a searchable note "Entropy basics" and a searchable note "Titration"
    And the owner asked "What is a titration?" as the first question of a chat
    And the owner then asked 10 more questions about entropy in the same chat
    When the owner asks "Tell me more about that first topic"
    Then the answer should not be built on the first question
    And the owner should see an answer saying the notes do not cover the question

  Scenario: A follow-up with courses chosen stays inside those courses
    Given the owner has a note "Entropy basics" in the course "Physics 101"
    And the owner has a note "Entropy in reactions" in the course "Chemistry 201"
    And the owner has a published blog post "Entropy for beginners"
    And all of them are searchable
    And the owner has chosen only the course "Physics 101" in the Ask area
    And the owner asked "What is entropy?" and the answer named "Entropy basics"
    When the owner asks "Give me a second example"
    Then the sources should not include "Entropy in reactions"
    And the sources should not include "Entropy for beginners"
    And every source should belong to "Physics 101"

  Scenario: A follow-up sends out only the owner's words, note and post text and the same chat's earlier turns
    Given the owner has a profile with a name and a photo, an experience entry, a project, a certification, a tech stack category and an uploaded image
    And the owner has a searchable note "Entropy basics"
    And the owner has a second chat open in another browser tab that holds the question "What is a titration?"
    And the owner asked "What is entropy?" and the answer named "Entropy basics"
    When the owner asks "Explain the second point more simply"
    Then the search service should have received only the typed words of the follow-up and of the earlier questions of this chat
    And the answer service should have received only the follow-up, the earlier questions and answers of this chat and the matching text of "Entropy basics"
    And neither service should have received the profile, the photo, the experience, the project, the certification, the tech stack, an uploaded image or the owner's email address
    And neither service should have received the question or the answer of the other tab's chat

  Scenario Outline: A follow-up sent without the owner's sign-in is refused
    Given the visitor is <visitor>
    When the visitor sends a follow-up that carries an earlier question and answer
    Then the request should be refused
    And no note text should appear
    And no earlier question or answer should be sent to an outside service

    Examples:
      | visitor                                                  |
      | signed out                                               |
      | signed in with a Google account that is not the owner's |

  Scenario Outline: The chat fits a phone screen
    Given the owner has a chat of several questions with long answers and a long note title in a source
    And the owner uses the <theme> theme on a screen 375 pixels wide
    When the owner opens the Ask area
    Then the chat should show every question, answer and source without sideways scrolling
    And the chat and the "New chat" button should be readable

    Examples:
      | theme |
      | light |
      | dark  |
```

## Assumptions

1. `ask-several-courses` has no spec yet, so this story assumes it provides the course choice of the Ask area (any number of courses, none meaning all notes and posts), and that a question with courses chosen uses only those courses' notes and no blog post. This story adds the chat on top and does not change that rule. [auto]
2. The chat lives in the open page only. Closing or reloading the page loses it until `saved-ask-conversations`. "New chat" asks for no confirmation, because nothing is stored. [auto]
3. A chat is a thread of turns, oldest at the top. Each turn shows the question, the answer and the sources it listed. The question box stays below the thread, and the thread scrolls to the newest turn when a turn is added. [auto]
4. A follow-up is sent with the most recent earlier turns of the same chat, up to a cap of 10 turns, and never turns of another chat. The earlier questions and answers go to Anthropic with the new question, and nothing else new leaves the site (intent §4). The cap is named once, in the spec. [human: intent §4]
5. To find notes for a follow-up, the search uses the follow-up plus the questions of the most recent turns, not their answers, so a vague follow-up such as "what about the second one?" still finds the right notes. Only the typed words go to DeepInfra. [auto]
6. The answer is written only from the owner's notes and posts, as before. A follow-up that the notes do not cover gets the plain "not covered" answer with no sources, however well the earlier turns were covered. Earlier answers are context for what "that" means, never a source of facts. [human: intent §2.4]
7. The answer appears word by word as it is written. The sources, and the "not covered" wording when it applies, appear once the answer is complete. A "not covered" answer may appear in one piece. [auto]
8. Only a finished answer joins the chat. An answer that fails or is cut off partway is removed from the screen and replaced by a plain message, the earlier turns stay unchanged, and the owner can ask the same question again. The question text stays in the question box so it can be sent again. [human: intent §5]
9. A turn that fails is not counted. Every answered turn, a "not covered" one included, adds one to the day's question count, a follow-up the same as a first question. The owner is never refused a question because of cost. [human: intent §2.4]
10. The course choice stays on screen between turns and may be changed between turns. Each turn is asked with the choice shown when it was sent, and its sources belong to that choice. A turn already on screen is not changed by a later choice. [auto]
11. While an answer is being written, the question box and "New chat" cannot start a second question, so two questions are never in flight in one chat. [auto]
12. "New chat" is the way to start a fresh thread. It empties the thread, keeps the course choice, and sends nothing. [auto]
13. A question box with only spaces is not sent, as before. A question longer than the existing limit is refused with the existing message and the chat is unchanged. [auto]
14. Two browser tabs each hold their own chat. They do not share turns. [auto]
15. A request for a follow-up goes through the same owner-only route as any question. The owner check runs first, before the earlier turns are read or anything is sent. [human: intent §5]
16. When the owner has no connection, or the answer service is not set up, the chat shows the same plain messages as the single-answer Ask area ("Answers are not available right now. Your notes are saved." for a missing key). The thread and the typed question stay unchanged. Streaming runs inside the hosting plan's function time limit, and a cut-off at that limit is the failure of scenario 4. This story shows no date or time. [auto]
17. The standing docs (`CLAUDE.md` § Content storage, `Reference.md`, `docs/features/OVERVIEW.md` §2 item 14) are amended by this slice's build so that "only the question and the matching notes are sent" also names the capped earlier turns. The "never stored" wording stays until `saved-ask-conversations`. [human: intent §4]

## Out of Scope

- Saving a chat, listing past chats, reopening, continuing or deleting one (`saved-ask-conversations`)
- Choosing courses in the chat itself; the course choice is the one `ask-several-courses` provides
- Multi-course choice in the Study area (quiz, flashcards, summary), and storing their results
- Answers from general knowledge outside the owner's notes and posts
- Renaming, sharing or exporting a chat
- Editing or resending an earlier question, or deleting a single turn
- Stopping an answer while it is being written
- A limit or warning on cost; the usage line only counts

## Deferred

- Stopping a long answer midway. The owner has not asked for it, and a failed or cut-off answer already leaves the chat unchanged.
- Showing how many earlier turns the chat still remembers. The owner will judge the cap in real use (intent §7) and may ask for a change.
