# Reopen Past Ask Conversations

```gherkin
Feature: Reopen past Ask conversations
  As the site owner studying from my notes
  I want my Ask chats saved, listed, reopened, continued and deleted
  So that an explanation that helped is still there next week and I can carry on from where I stopped

  Scenario: Owner reopens the panel and finds a past chat with every question, answer and source in order
    Given the owner has a note "Entropy basics" in the course "Physics 101"
    And the owner had a chat in which "What is entropy?" was answered with the source "Entropy basics"
    And the owner then asked "Explain the second point more simply" in the same chat and it was answered
    And the owner had chosen only the course "Physics 101" for both questions
    When the owner closes the panel and opens the Ask area again
    Then the list of past chats should include a chat named "What is entropy?"
    When the owner opens that chat
    Then the chat should show "What is entropy?" with its answer and the source "Entropy basics"
    And below it the chat should show "Explain the second point more simply" with its answer and its sources
    And each question should show that it was asked about "Physics 101"
    And the answers should read exactly as they did when they finished

  Scenario: Owner continues a reopened chat with a follow-up that builds on it
    Given the owner has a searchable note "Entropy basics" and a searchable note "Titration"
    And the owner has a saved chat that began with "What is entropy?" and its answer
    And the owner has another saved chat that began with "What is a titration?"
    And the day's question count is 5
    When the owner opens the chat that began with "What is entropy?"
    And the owner asks "Explain that more simply"
    Then the new question and its answer should appear below the earlier turns
    And the answer should be about entropy and not about titration
    And the day's question count should be 6
    When the owner closes the panel and opens that chat again
    Then the chat should show the earlier turns and the new turn in order
    And the other chat should still show only its own turns

  Scenario: An answer that fails partway is not saved and the saved chat is unchanged
    Given the owner has a saved chat with one question and its finished answer
    When the owner opens the chat and asks a follow-up and the answer stops partway
    Then the owner should see a plain message that the answer could not be finished
    And the owner should be able to ask the same follow-up again
    When the owner closes the panel and opens that chat again
    Then the chat should show only the first question and its finished answer
    And no part of the unfinished answer should be shown
    And the follow-up should not appear as a question without an answer

  Scenario: Owner deletes a chat after confirming and it is gone for good
    Given the owner has saved chats that began with "What is entropy?" and "What is a titration?"
    When the owner chooses to delete the chat that began with "What is entropy?"
    Then the owner should be asked to confirm the delete
    When the owner cancels
    Then both chats should still be in the list
    When the owner chooses to delete the chat again and confirms
    Then the list should show only the chat that began with "What is a titration?"
    And opening the chat that began with "What is entropy?" from an old link or tab should show that it no longer exists
    And its questions and answers should not appear anywhere in the Ask area
    When the owner deletes the last chat and confirms
    Then the list should say there are no past chats yet

  Scenario: A source that was deleted since the chat was saved is shown as no longer available
    Given the owner had a chat in which "What is entropy?" was answered with the source "Entropy basics"
    And the owner then deleted the note "Entropy basics"
    When the owner opens that chat
    Then the answer should still be shown as it was saved
    And the source should show "Entropy basics" marked as no longer available
    And that source should not open anything

  Scenario Outline: A request about saved chats without the owner's sign-in is refused
    Given the visitor is <visitor>
    When the visitor asks for the list of saved chats, opens a saved chat, deletes a saved chat or sends a follow-up in a saved chat
    Then every request should be refused
    And no question, answer or chat name should appear
    And nothing should be stored, deleted or sent to an outside service

    Examples:
      | visitor                                                  |
      | signed out                                               |
      | signed in with a Google account that is not the owner's |

  Scenario: Saved chats cannot be reached from the public site
    Given the owner has a saved chat that began with "What is entropy?"
    When a visitor who is signed out opens the public pages, the blog, the feed and the sitemap
    Then none of them should contain "What is entropy?" or any saved answer
    And no public address should open a saved chat
    And the public pages should look and behave as they did before
    And a quiz, flashcard set or summary the owner made should not be in the list of past chats

  Scenario: Saving, listing, opening and deleting chats send nothing out and the usage count holds no wording
    Given the owner has a note "Entropy basics" and a saved chat that began with "What is entropy?"
    And the day's question count is 5
    When the owner lists the past chats, opens that chat and deletes another saved chat after confirming
    Then no request should have been sent to the search service or the answer service
    And the day's question count should still be 5
    When the owner asks one follow-up in the opened chat and it is answered and saved
    Then the services should have received only the follow-up words, the matching note text and the earlier turns of that same chat
    And they should have received nothing from the profile, images, experience, projects, certifications, tech stack, the owner's email, the course names or any other chat
    And the day's question count should be 6
    And the usage line should show only the counts for the day and the month
    And no question or answer wording should be held in the usage counts

  Scenario Outline: The list of past chats and a reopened chat fit a phone screen
    Given the owner has a saved chat whose first question is very long and whose answers and source titles are long
    And the owner uses the <theme> theme on a screen 375 pixels wide
    When the owner opens the Ask area and then opens that chat
    Then the list of past chats should show the long chat name without sideways scrolling
    And the reopened chat should show every question, answer and source without sideways scrolling
    And the list, the delete confirmation and the chat should be readable

    Examples:
      | theme |
      | light |
      | dark  |
```

## Assumptions

1. `ask-follow-ups-in-a-chat` has no spec yet, so this story assumes it provides the chat thread (turns with question, answer and sources, oldest first), "New chat", word-by-word answers, the cap of the most recent 10 earlier turns sent with a follow-up, the plain failure message, and the count of one per answered question. This story adds saving, the list, reopening, continuing and deleting. A reopened chat continues with the same capped turns, taken from the saved chat. [auto]
2. Every answered turn is saved as soon as its answer has finished, with its question, its full answer, the sources it listed and the courses chosen for that turn. A chat is created when its first question is answered. A chat whose first answer failed is never created. [human: intent §2.4, §5]
3. An answer that fails or is cut off partway is never saved, as a finished answer or in part, and neither is its question on its own. The saved chat stays as it was. [human: intent §5]
4. A chat is named from its first question, trimmed to about 60 characters, and cannot be renamed. The list shows the newest chat first and shows no paging or search; the owner holds tens to hundreds of chats. [auto]
5. The course choice may change between turns of one chat. Each saved turn keeps the courses it was asked with, and its sources belong to them. A reopened chat shows each turn's courses and does not change the course choice on screen for the next question, which starts as "All courses" unless the owner picks courses. [auto]
6. A saved source whose note or post was deleted since shows its saved title with "no longer available" and does not open. A source that still exists opens the original as before. The saved answer is never rewritten. [auto]
7. Delete asks for confirmation in the panel's usual way, is permanent, and removes the whole chat with its questions, answers and sources. There is no undo, no recycle bin and no delete of a single turn. [human: intent §2.4]
8. "New chat" starts an empty chat that is saved only when its first question is answered. Leaving a new chat empty saves nothing. [auto]
9. Only the owner, signed in with the Google account whose email is the owner's, can list, open, continue, save or delete a chat. The check runs first, before anything is read, stored or sent. No saved question, answer or chat name is reachable from a public page, address, feed or sitemap. [human: intent §5]
10. A chat is kept until the owner deletes it. There is no automatic expiry and no cap on the number of chats. [human: intent §2.4]
11. Each answered turn adds one to the day's question count, a continued chat the same as a new one. Listing, opening and deleting a chat add nothing. The count stores no wording. Quiz, flashcard and summary results are never stored and never appear in the list. [human: intent §2.4]
12. Edge-case sweep, empty and zero state: a first visit with no chats shows the plain "no past chats yet" message with a way to start a chat (scenario 4 covers it after the last delete). [auto]
13. Edge-case sweep, boundaries: a very long first question gives a trimmed chat name and the full question inside the chat (scenario 8); the question length limit and the cap of 10 earlier turns are those of `ask-follow-ups-in-a-chat`. A chat with more turns than the cap is shown in full when reopened, and only the most recent turns are sent with the next follow-up. [auto]
14. Edge-case sweep, invalid input: a request to open or delete a chat that does not exist, or whose address is malformed, is answered with a plain "chat not found" and changes nothing; after a delete, the old address behaves the same (scenario 4). A follow-up sent with the address of another chat uses only the turns saved in that chat. [auto]
15. Edge-case sweep, duplicates: two chats may begin with the same question and have the same name; they are told apart by their position in the list, newest first, and each opens its own turns. Sending the same question twice in quick succession cannot happen because the question box is locked while an answer is written (`ask-follow-ups-in-a-chat`); a double tap on delete confirmation removes the chat once. [auto]
16. Edge-case sweep, state and lifecycle: the sources changing since saving is scenario 5. A note moved to another course since saving does not change the saved turn's courses. [auto]
17. Edge-case sweep, persistence failure: if the finished answer cannot be saved, the owner sees a plain message that the chat could not be saved, the answer stays on screen for that session, and the turn is not counted as saved; the next question still works. If the list or a chat cannot be read, for example while a paused database is restored, the owner sees a plain "The chats could not be loaded." message and not an empty list that looks like "no past chats". A failed delete leaves the chat in the list with a plain message. [auto]
18. Edge-case sweep, navigation and interruption: reloading the page mid-answer loses that unfinished answer, as scenario 3, and keeps the saved chat. The Ask area opens on a new empty chat, not on the last one. Opening a chat while another is open replaces it on screen and loses nothing saved. A chat open in the page whose chat was deleted elsewhere shows "chat not found" on the next question and saves nothing. [auto]
19. Edge-case sweep, offline and time: the list and the chats need a connection to be read or saved; with none, the plain "The chats could not be loaded." or "could not be saved" messages apply. The list shows no date or time. [auto]
20. Edge-case sweep, presentation and scale: scenario 8 covers 375 pixels wide in both themes. The list is one scrolling list of chat names, newest first, with a delete control reachable by keyboard and by touch; the confirmation states which chat it will delete; saving, loading and delete results are announced in text and not by colour alone. [auto]
21. Edge-case sweep, multi-actor and permissions: scenario 6 and assumption 9. Two tabs on the same chat both save their own new turns after the last saved turn, and the last save wins; no merging. Only note text, post text, the owner's questions and earlier turns of the same chat reach Anthropic and DeepInfra, as in `ask-follow-ups-in-a-chat`; saving, listing and deleting send nothing to any outside service. [human: intent §5]
22. A new table, or a pair of tables, for chats and their turns is created by a new migration and on first use, with a link so deleting a chat removes its turns. This is the only new storage; the build amends the standing docs (`CLAUDE.md` § Content storage and the ask route row, `Reference.md`, `docs/features/OVERVIEW.md` §2 items 12 and 14) so that "never stored" reads as the ruling of intent §2.4: Ask chats are kept until deleted, the rest is still never stored. [human: intent §4]

## Out of Scope

- Searching inside saved chats, and finding a chat from the global search
- Renaming a chat, pinning, folders or tags
- Sharing, exporting or a public or read-only view of a chat
- Editing, resending or deleting a single turn
- Paging or a limit on the number of chats
- Storing quiz, flashcard or summary results
- Answers from general knowledge outside the owner's notes and posts
- Merging a chat open in two tabs, or notifying a tab of changes made in another
- A limit or warning on cost; the usage line only counts

## Deferred

- Searching past chats by their words. The owner holds tens to hundreds of chats and has not asked for it.
- Renaming a chat. The first question as a name is enough until the owner finds it unclear.
- Showing how many earlier turns a long chat still remembers. The owner will judge the cap in real use (intent §7).
