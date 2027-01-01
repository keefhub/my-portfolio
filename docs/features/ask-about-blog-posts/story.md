# Ask About Blog Posts Too

```gherkin
Feature: Ask about my blog posts too
  As the site owner
  I want my published and draft blog posts to be searched when I ask a question in the Knowledge base
  So that answers also come from what I wrote on the blog, and I can see which post each one came from

  Scenario Outline: Owner asks about something written in a post and the answer names that post
    Given the owner is signed in with their own Google account
    And the owner has a <status> post titled "<title>" that says "<statement>"
    When the owner asks "<question>" in the Ask area with "All courses" chosen
    Then the answer should be written from the statement in "<title>"
    And the sources should list "<title>" marked "<status>"
    And only the text of "<title>" and the question should have been sent to the outside services
    And nothing from the profile, images, experience, projects, certifications or tech stack, and no email address, should have been sent

    Examples:
      | status    | title                       | statement                                                       | question                                  |
      | Published | Notes on Postgres indexing  | A B-tree index speeds up equality and range lookups             | What does a B-tree index speed up?        |
      | Draft     | Draft thoughts on caching   | Stale-while-revalidate serves the old copy while a new one builds | What does stale-while-revalidate serve?   |

  Scenario Outline: Owner opens a post from the sources of an answer
    Given an answer lists the <status> post "<title>" among its sources
    When the owner chooses "<title>" in the sources
    Then the Posts section should open with "<title>" ready to edit

    Examples:
      | status    | title                       |
      | Published | Notes on Postgres indexing  |
      | Draft     | Draft thoughts on caching   |

  Scenario: Owner edits a post and the next question uses the new text only
    Given the post "Notes on Postgres indexing" says "The default fill factor is 90"
    And the owner has asked "What is the default fill factor?" and the answer named that post
    When the owner changes the post to say "The default fill factor is 100" and saves it in the Posts section without pressing Publish
    And the owner asks "What is the default fill factor?" again less than a minute later
    Then the answer should say the default fill factor is 100
    And no answer or source should show "90"

  Scenario: Owner deletes a post and it never appears in answers again
    Given the post "Draft thoughts on caching" is the only place that says "Stale-while-revalidate serves the old copy while a new one builds"
    And the owner has asked "What does stale-while-revalidate serve?" and the answer named that post
    When the owner deletes "Draft thoughts on caching" in the Posts section and confirms
    And the owner asks "What does stale-while-revalidate serve?" again less than a minute later
    Then the answer should say the notes and posts do not cover the question
    And the answer should list no sources

  Scenario: Owner asks about one course only and no post is used
    Given the owner has a note in the course "Databases" and a published post titled "Notes on Postgres indexing"
    And both say something about B-tree indexes
    When the owner asks "What is a B-tree index?" in the Ask area with the course "Databases" chosen
    Then the answer should be written from the "Databases" note only
    And the sources should not list "Notes on Postgres indexing"
    And no text from any post should have been sent to the outside services

  Scenario Outline: Search for posts cannot be set up when the owner asks
    Given the owner has a published post titled "Notes on Postgres indexing"
    And <condition>
    When the owner asks "What does a B-tree index speed up?" in the Ask area with "All courses" chosen
    Then the owner should see a plain message that the question could not be answered right now
    And no part of an answer and no sources should be shown
    And the post "Notes on Postgres indexing" should still be in the Posts section exactly as it was saved

    Examples:
      | condition                                |
      | the search service cannot be reached     |
      | the search service key is not set        |

  Scenario Outline: Someone other than the owner asks a question that a draft post covers
    Given the owner has a draft post titled "Draft thoughts on caching" that says "Stale-while-revalidate serves the old copy while a new one builds"
    When a visitor who is <visitor> tries to ask "What does stale-while-revalidate serve?" in the Knowledge base
    Then the visitor should be refused
    And the visitor should see no text from "Draft thoughts on caching"
    And the public blog list, the feed and the sitemap should not list "Draft thoughts on caching"

    Examples:
      | visitor                                        |
      | signed out                                     |
      | signed in with a different Google account      |
```

## Assumptions

1. The Ask area, its "All courses" and course choices, the not-covered answer and the sources list already exist from the earlier slices (`ask-notes-with-sources`, `ask-within-one-course`). Their story files were not opened for this slice, so the wording in the scenarios is taken from the decomposition document and must be checked against those specs. This slice only adds posts to what they search. [auto]
2. Every post in the Posts section is searchable, published and draft alike, using the text last saved, whether or not Publish has been pressed since. The public copy of a post is never used. [human: intent §2.4]
3. A source line for a post shows the post title and a status word, "Published" or "Draft", written out as text and not only by colour. A source line for a note keeps the form the earlier slices gave it. [auto]
4. A source line for a post opens that post in the Posts section for editing, the same way a result of the top-bar search does. If the post was deleted after the answer was shown, the owner gets the Posts section's existing handling of a post that no longer exists. [auto]
5. Posts are kept in step by a check at the time a question is asked: a post whose last save is newer than what was searched is set up again, and a post that no longer exists is dropped, before the answer is written. The Posts section and its saving are not changed, so a post save never waits on, or fails because of, the knowledge base. A change made less than a minute ago is therefore used by the next question. [auto]
6. The status word on a source follows the post's current status at the time of the question. A post switched from Published back to Draft is marked "Draft" at once, even though the public site keeps its last published copy until Publish. [auto]
7. If a post cannot be set up for searching when a question is asked (the search service is down or its key is missing), the whole question fails with the plain message. No answer is written from the notes alone while posts are out of step, because that could miss a changed or deleted post. Nothing partial is shown (intent §6, definition of done 14). [auto]
8. Only the post title and body text are sent to the outside services, with the owner's question. Tags, excerpt, cover image and its alt text, dates, the slug and every other part of the site are not sent. [auto]
9. A question scoped to one course uses only that course's notes and no posts. The default choice, "All courses", uses every note and every post. [auto]
10. When a note and a post both say the same thing, both are listed as sources. When two posts have the same title, each source opens its own post. [auto]
11. The not-covered rule of the earlier slices applies to the combined notes and posts: when neither covers the question the answer says so and lists no sources. No separate scenario repeats it for posts. [auto]
12. The first question after many posts exist may take longer while they are set up, and "Rebuild searching" from the earlier slice also covers posts. The timing of that first question is not a scenario here, and the 3 second limit with instant stand-ins is proved by `ask-notes-with-sources`. [auto]
13. Two browser tabs: a question uses the text last saved. Unsaved changes in an open post editor are not used. Opening a source while the editor has unsaved changes follows the panel's existing leave warning. [auto]
14. This slice adds no screen of its own, only a status word and a link on source lines. The 375 pixel and both-theme rules are proved by the screen slices, and long post titles wrap inside the source line. A question that is empty or too long is handled by `ask-notes-with-sources`, since this slice adds no input. Answers need the network, so there is no offline path, and no date is shown. [auto]
15. A signed-out or other-account request is refused before any post is read or any text is sent to an outside service. [human: intent §5]

## Out of Scope

- Posts as input to quiz questions, flashcards or summaries; those use notes only (`quiz-and-flashcards-from-notes`, `summaries-from-notes`).
- Any change to the Posts section, its saving, Publish, the blog pages, the feed or the sitemap. [human: intent §3]
- Saving, editing or deleting a post from the Knowledge base.
- Searching or sending anything except post text and the question: no profile, image, experience, project, certification or tech stack content. [human: intent §5]
- Storing questions, answers or a history of them. [human: intent §3]
- Answering from general knowledge when neither notes nor posts cover the question. [human: intent §3]
- Counting questions; that is `question-usage-counts`.
- Importing posts from files or other sites. [human: intent §3]

## Deferred

- Updating a post's searchable form at the moment it is saved, instead of at the next question — deferred because it needs a change to the Posts save path, which the intent leaves as it is.
- Showing the post's date or tags on a source line — deferred until the owner asks to tell apart posts with the same title.
- Asking about posts only, with no notes — deferred because the intent asks only for one course or everything.
