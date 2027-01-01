# Notes Become Searchable

```gherkin
Feature: Notes become searchable
  As the site owner
  I want each study note I save to be set up for searching, to see when one is not yet searchable, and to rebuild searching for all my notes
  So that the notes I write can be found by meaning later, and a problem with the search service never costs me a note

  Scenario: Owner saves a new note and it becomes searchable
    Given the owner is signed in and has opened the Notes area of the Knowledge base
    And the owner has no note titled "Networks week 1"
    When the owner saves a note titled "Networks week 1" in the course "COMP2310" with the text "TCP uses a three-way handshake"
    Then the note "Networks week 1" should appear in the list of notes
    And within a minute the note should show "Searchable"
    And the summary should read "1 of 1 notes searchable"

  Scenario Outline: Owner saves a note when searching cannot be set up
    Given the owner is signed in and has opened the Notes area of the Knowledge base
    And <cause>
    When the owner saves a note titled "Networks week 2" in the course "COMP2310" with the text "UDP has no handshake"
    Then the note "Networks week 2" should appear in the list of notes with its full text
    And the note should show "Not yet searchable"
    And the owner should see "<message>"
    And the other sections of the panel should open as before

    Examples:
      | cause                                  | message                                                        |
      | no key is set for the search service   | Searching is not set up yet. Your note is saved.               |
      | the search service is not answering    | The search service could not be reached. Your note is saved.   |

  Scenario: Owner edits a searchable note while the search service is down
    Given the note "Networks week 1" shows "Searchable"
    And the search service is not answering
    When the owner changes its text to "TCP uses a three-way handshake and a four-way close" and saves
    Then the note should show the new text
    And the note should show "Not yet searchable"
    And the note should not show "Searchable" for the old text at any point

  Scenario: Owner rebuilds searching after the search service returns
    Given the owner has the note "Networks week 1" showing "Searchable"
    And the owner has the note "Networks week 2" showing "Not yet searchable"
    And the owner has the note "Old draft" showing "Not yet searchable"
    And the owner deletes the note "Old draft" and confirms
    And the summary reads "1 of 2 notes searchable"
    And the search service is answering again
    When the owner chooses "Rebuild searching"
    Then the owner should see "Searching was rebuilt for 2 notes."
    And both remaining notes should show "Searchable"
    And the summary should read "2 of 2 notes searchable"

  Scenario Outline: Searching status and its messages fit a phone in both themes
    Given the owner is signed in on a screen 375 pixels wide with the <theme> theme
    And the note "Networks week 2" shows "Not yet searchable"
    When the owner opens the Notes area of the Knowledge base
    Then the status "Not yet searchable", the summary and "Rebuild searching" should be readable
    And the page should not scroll sideways

    Examples:
      | theme |
      | light |
      | dark  |

  Scenario Outline: A request without the owner's sign-in is refused
    Given the owner has the note "Networks week 1" with the text "TCP uses a three-way handshake"
    And a request comes from <requester>
    When it asks for the searching status of the notes or to rebuild searching
    Then the request should be refused
    And no note text should be shown to the requester
    And nothing should be sent to the search service

    Examples:
      | requester                             |
      | a visitor who is signed out           |
      | a person signed in with another Google account |

  Scenario: Only the note's own words go to the search service
    Given the owner has a profile, published posts, uploaded images and a signed-in email address
    And the owner has the course "COMP2310"
    When the owner saves a note titled "Networks week 1" with the text "TCP uses a three-way handshake"
    Then the search service should have received only "Networks week 1" and "TCP uses a three-way handshake"
    And it should not have received the course, any profile, post, image, experience, project, certification or tech stack content, or the email address
    And no key for the search service should appear anywhere in the panel
```

## Assumptions

1. `study-notes-by-course` is built first and has no spec yet. This story relies on it for: a note has a title, a course and its text, all three required; the Knowledge base section has a Notes area with a list of notes, a Save action, and a delete that asks for confirmation and is permanent; saving a note never loses other content. [auto]
2. A note is saved first and searching is set up after, in the same Save action. A failure while setting up searching never undoes or alters the save. [human: intent §5]
3. Each note shows a status as words, "Searchable" or "Not yet searchable", never by colour alone. While a save is still being set up the status reads "Setting up searching". A new note counts as searchable only when all its text has been set up. [auto]
4. The Notes area shows one summary line, "N of M notes searchable", and a "Rebuild searching" action. With no notes the summary reads "No notes yet" and "Rebuild searching" is not offered. [auto]
5. Saving or editing a note sets up searching again for the whole note, so the old text is dropped in the same step. An edited note whose new text could not be set up is "Not yet searchable" and is left out of searching entirely until it is set up, because showing old text is worse than showing none. [human: intent §5]
6. Deleting a note removes it and its searchable data in the same action; it leaves the summary count at once. Answers do not exist yet, so deletion is proved here through the count. Slice 4 proves it in answers. [human: intent §5]
7. The note's title and text are sent to the search service, cut along headings so each part keeps its heading path. The course is not sent; the course is read from the note, so changing only a note's course leaves it "Searchable". [auto]
8. The search service is DeepInfra with the model `Qwen/Qwen3-Embedding-8B`, reached with a plain web request and the setting `DEEPINFRA_API_KEY`. Each note part is stored as 1024 numbers, below the model's 4096 and the index limit, with no index. The model name and the size are stored with each part, so everything can be rebuilt. The note side carries no instruction wording; the question side will, in slice 4. [human: intent §4]
9. Searching by meaning and by exact words together is prepared here by keeping each part's words beside its numbers. This slice shows no search results. [auto]
10. The vector extension and the tables for notes' searchable parts are created by a new migration and also on first use by the app. The Validate job's throwaway database changes to an image that has the extension, so the pull request check can pass. If the tables cannot be created, the Knowledge base shows its own plain "could not be loaded" message. The owner should audit the image change in the pull request. [auto]
11. With no key set or the service down, the plain messages are "Searching is not set up yet. Your note is saved." and "The search service could not be reached. Your note is saved." A failed "Rebuild searching" leaves the statuses as they were and shows "Some notes could not be made searchable." with the same causes. No half-set-up note ever counts as "Searchable". [auto]
12. "Rebuild searching" sets up every note again, whatever its status, and then reports "Searching was rebuilt for N notes." If the hosting time limit stops one press early, the summary shows how many notes are still not searchable and the owner presses again. [auto]
13. Pressing "Rebuild searching" while a rebuild is running does nothing new; the action is disabled until the run ends. Saving the same note twice in a row leaves one set of parts, from the later save. Two notes with the same text are set up separately. [auto]
14. A note long enough that the search service refuses a part is shown "Not yet searchable" with the plain "could not be reached" message; its text is still saved in full. The note length limit is whatever `study-notes-by-course` sets. [auto]
15. Status is read from stored state when the Notes area opens, so a reload or leaving mid-set-up shows the true status. A rebuild that started keeps running on the server after the owner leaves the screen, within the time limit. Unsaved typing is protected by the panel's existing leave guard, not here. [auto]
16. After a save, "within a minute" is about when the status settles. The test run uses a stand-in search service that answers at once, so no real provider is called, and no real key is used. Nothing here shows a date or time, so time zones do not apply. [human: intent §5]
17. Offline after the page has loaded behaves as in `study-notes-by-course`: the save fails with that slice's message and nothing changes. Browser storage is not used. [auto]
18. There is one owner. Two tabs open on the same note: the later save wins and replaces the earlier note's parts, so old and new text are never mixed. No concurrent-edit warning is added. [auto]
19. Only the owner (the verified Google account in `ADMIN_EMAIL`) can read the status, rebuild searching or cause anything to be sent. The check runs before anything is read, stored or sent. [human: intent §5]
20. Only note text goes out: the title, the text and its heading paths. No profile, image, experience, project, certification, tech stack or post content, no course, and no email address is sent. Posts join in slice 6. [human: intent §5]
21. No key is in the repo, the browser, a page or a log. No package is added, and no outside service other than DeepInfra is called. The gate checks that, since no screen can show it. [human: intent §5]
22. The public site, the blog, the feeds and the sitemap are untouched and load none of this. That cannot be shown in this feature's screens and is checked by `/agentic-accept`. [human: intent §5]
23. This slice updates `CLAUDE.md`, `Reference.md` and `docs/features/OVERVIEW.md` for the new setting and the one data flow to DeepInfra, which makes the site's named settings eight. `.claude/repo-profile.md` is left for the owner. [auto]
24. Invalid input: this feature adds no field the owner types into; "Rebuild searching" takes no input, so nothing new needs refusing. [auto]

## Out of Scope

- Asking a question or seeing any search result (`ask-notes-with-sources`)
- Searching blog posts, drafts and keeping them in step with the Posts section (`ask-about-blog-posts`)
- Limiting searching to one course (`ask-within-one-course`)
- A restored note becoming searchable again, and the history of a note (`study-note-history`)
- Counting use, quizzes, flashcards and summaries
- Importing files, PDFs, slides or photos
- A self-hosted or local search model, or any service other than DeepInfra
- Any change to how the public site and the blog look, publish or read

## Deferred

- A per-note "Set up searching" action next to each note's status. A single "Rebuild searching" covers it, and one owner has few notes.
- Progress shown while a large rebuild runs. The summary line after each press is enough at the expected size.
- Changing the vector size or the model later. The model name and size are stored with each part so a rebuild can do it, but no screen offers it.
