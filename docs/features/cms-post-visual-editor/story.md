# CMS Post Visual Editor

```gherkin
Feature: Write a post body in a visual editor that stores Markdown
  As the site owner
  I want to write a post body visually, with a switch to the Markdown text
  So that I can format a post without typing Markdown, while the post is still stored and published as Markdown

  Scenario: Owner writes a post body with formatting and it renders as written
    Given the owner is signed in and has opened a new post in the panel
    And the owner has given the post a title and a date and left it as Published
    When the owner writes a heading, a bold phrase, an italic phrase, a bulleted list, a link and a line of code in the body using the visual editor
    And the owner presses Save and then Publish
    Then the post's public page should show the heading, the bold phrase, the italic phrase, the list, the link and the code as written

  Scenario: Owner switches between the visual editor and the Markdown view
    Given the owner has written "## Notes" and a bold phrase in the body using the visual editor
    When the owner switches to the Markdown view
    Then the owner should see the body as Markdown text, including the line "## Notes"
    When the owner adds a line of text in the Markdown view and switches back to the visual editor
    Then the visual editor should show the heading, the bold phrase and the added line
    And nothing the owner wrote should be lost

  Scenario: Existing post opened and saved without edits renders the same
    Given a published post "Hello world" exists
    And its public page has been noted
    When the owner opens the post in the panel and presses Save without changing anything
    And the owner presses Publish
    Then the post's public page should render exactly as it did before
    And the stored body should be the same text as before the owner opened it

  Scenario: Existing post whose body the visual editor cannot keep opens in the Markdown view
    Given a published post exists whose body contains raw HTML that the visual editor would rewrite
    When the owner opens the post in the panel
    Then the owner should see the body in the Markdown view
    And the owner should see a note that this post is edited as Markdown
    And the visual editor should be unavailable for this post
    And the post's public page should render as it did before

  Scenario: Public pages carry no editor code
    Given the visual editor has been added to the panel
    When a visitor opens the landing page, the blog list and a post page
    Then none of those pages should load the visual editor
    And the visitor should see the same pages as before

  Scenario: Save fails while the owner is writing in the visual editor
    Given the owner has opened an existing post in the visual editor and added a paragraph
    And the database cannot be reached
    When the owner presses Save
    Then the owner should see a message that the post could not be saved
    And the paragraph should still be in the editor
    And the post's public page should be unchanged

  Scenario: Owner edits the body of a draft post and it stays hidden
    Given a post "Work in progress" is marked Draft
    When the owner changes its body in the visual editor and presses Save
    And the owner presses Publish
    Then "Work in progress" should not appear on the blog list, its own address, the RSS feed or the sitemap
    And the post should still be marked Draft in the panel

  Scenario: Owner writes a post body on a phone
    Given the owner is signed in on a screen 375 pixels wide
    When the owner opens a post and writes in the visual editor
    Then the formatting controls should be reachable without the page scrolling sideways
    And the body should wrap inside the screen
```

## Assumptions

1. The visual editor covers headings, bold, italics, bulleted and numbered lists, links, code and images. Inserting an image from the library is the next slice (`cms-post-library-images`); this slice only keeps an image already written in a post as it is. [auto]
2. The body is saved as Markdown text in the same field as today. No second copy of the body exists, and the Markdown view shows the same text the post stores. [human: intent §2.4, §5]
3. An existing post is checked when it is opened. If reading it into the visual editor and writing it back would change its text, it opens in the Markdown view and the visual editor is disabled for it. [auto]
4. A post opened in the visual editor and saved without any edit stores the original text unchanged, not a re-written copy. [auto]
5. The visual editor and its code load only in the panel, when a post is opened, and not on any public page. [human: intent §5]
6. Switching between the visual editor and the Markdown view keeps all text and counts as the same editing session, not as a save. [auto]
7. A new post starts with an empty body in the visual editor, with the same rules for an empty body that apply today. [auto]
8. Pasting text into the visual editor inserts it as text with its formatting reduced to what the editor supports. Pasted raw HTML is not kept. Raw HTML stays possible only by typing it in the Markdown view. [auto]
9. The editor and its controls use only the colour tokens, in both themes, and the existing Preview of a post keeps working. [human: intent §5, §6]
10. Autosave, the saved or unsaved indicator and the leave guard apply to the body the same way as to the other fields. They come from earlier slices and are not tested again here. [auto]
11. The save, load and failure behaviour of a post is unchanged from today: a failed save keeps the owner's edits and shows a message. [auto]
12. Edge-case sweep. Empty and zero state: covered by assumption 7 (a new post starts with an empty body). Boundaries: covered by the unchanged-save scenario, where a body the editor would rewrite opens in the Markdown view instead. Invalid input: covered by assumption 8 (pasted raw HTML is reduced to text) and the raw HTML scenario. Duplicates: N/A, a post body is one text on one post, and the editor holds no list that could repeat. Lifecycle: covered by assumption 6 (switching views keeps the text) and the draft scenario. Persistence failure: covered by the failed-save scenario and assumption 11. Navigation: covered by assumptions 6 and 10 (the leave guard from earlier slices). Offline and time: N/A, the editor computes no date, and a lost connection behaves as an unreachable database. Presentation: covered by the phone scenario and assumption 9. Multi-actor and permissions: covered by assumption 5 (no editor code on public pages) and the owner-only panel; N/A beyond that, one owner. [auto]

## Out of Scope

- Inserting an image from the library by a button (next slice, `cms-post-library-images`)
- A visual editor for anything other than a blog post body
- Tables, embedded video, footnotes and other Markdown features beyond the list in Assumption 1
- Sanitising raw HTML in posts (the owner is the only author and it stays trusted)
- Changing how a post is rendered on the public site
- Comments, co-editing or tracked changes

## Deferred

- Rewriting an old post's raw HTML so the visual editor can open it, deferred until the owner asks; such a post is edited as Markdown
- Keyboard shortcuts for every format, deferred until the basic controls are in use
