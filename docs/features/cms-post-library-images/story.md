# CMS Post Library Images

```gherkin
Feature: Insert an image from the library into a post body
  As the site owner
  I want to put an image from my image library into a post while I write it
  So that I can illustrate a post without copying image addresses by hand

  Scenario: Owner inserts a library image into a post and it shows on the public page
    Given the owner is signed in and the image library holds an image named "greenhouse.png"
    And the owner has opened a new post in the panel, given it a title and a date, and left it as Published
    When the owner chooses "Insert image" in the visual editor and picks "greenhouse.png"
    Then the body should show the image "greenhouse.png" where the owner was writing
    When the owner presses Save and then Publish
    Then the post's public page should show the image "greenhouse.png" in the body

  Scenario: Saving a post with an inserted image does not change the public page before Publish
    Given a published post "Hello world" exists and its public page has been noted
    And the owner has inserted the library image "greenhouse.png" into its body
    When the owner presses Save without pressing Publish
    Then the public page of "Hello world" should still look as it did before
    And the saved body should contain the image "greenhouse.png"

  Scenario: Owner inserts a library image while editing the post as Markdown
    Given the owner has opened a post in the Markdown view
    When the owner chooses "Insert image" and picks "greenhouse.png"
    Then the Markdown text should gain one image line for "greenhouse.png" where the owner was writing
    And nothing else in the text should change

  Scenario: Owner opens the picker when the library has no images
    Given the image library holds no images
    When the owner chooses "Insert image"
    Then the owner should see "No images yet. Upload one in Images."
    And the body should stay as it was

  Scenario: Owner closes the picker without choosing an image
    Given the owner has written a paragraph in the body
    When the owner chooses "Insert image" and then closes the picker
    Then the body should stay exactly as it was
    And the post should not show unsaved changes it did not have before

  Scenario: The image library cannot be loaded
    Given the image library cannot be reached
    When the owner chooses "Insert image"
    Then the owner should see "The images could not be loaded."
    And the text the owner has already written should remain in the body

  Scenario: Owner inserts a library image on a phone
    Given the owner is using a screen 375 pixels wide
    When the owner chooses "Insert image" and picks "greenhouse.png"
    Then the picker should fit the screen with no sideways scrolling
    And the body should show the image "greenhouse.png"
```

## Assumptions

1. "Insert image" sits in the visual editor's toolbar and in the Markdown view's toolbar, and works the same way in both. [auto]
2. The picker lists the images already in the library, each by name with a small preview, and offers no upload of its own; uploading stays in Images. [auto]
3. The image is inserted with its stored address and its name as description text; the owner can edit that text afterwards. [auto]
4. In the Markdown view the image line goes at the cursor, or at the end of the text when the cursor has not been placed. [auto]
5. An inserted image counts as an edit: it makes an existing post unsaved, and autosave and the leave guard treat it like any other edit. [auto]
6. A post keeps the image's address after the image is deleted from the library; the owner removes the picture from the post by hand. [auto]
7. Posts are stored as Markdown and an inserted image is an ordinary Markdown image, so the public pipeline renders it unchanged and draft posts stay private. [human: intent §2.4, §5]
8. Images are shown unoptimised and at their uploaded size, as on the rest of the site (CLAUDE.md invariant 6). [auto]
9. Pictures from outside the library, pasted or typed by address in the Markdown view, keep working as today and are not added to the picker. [auto]
10. Two taps on a picture, or two quick presses, insert it once. [auto]
11. Two tabs: the picker shows the library as it is when opened, and the last save wins. [human: intent §8]
12. Edge-case sweep. Empty and zero state: covered by the no-images scenario. Boundaries: N/A, the picker inserts one image at a time and has no size or count limit of its own. Invalid input: N/A, the owner picks from a list and types nothing into the picker. Duplicates: covered by assumption 10; inserting the same image twice on purpose is allowed and adds a second picture. Lifecycle: covered by assumption 6 (an image deleted from the library stays in the post) and assumption 11 (the picker shows the library as it is when opened). Persistence failure: covered by the library-could-not-be-loaded scenario; browser storage is not used. Navigation and interruption: covered by the closed-picker scenario and assumption 5 (the leave guard treats an insert as an edit). Offline and time: N/A, no date is computed; a lost connection behaves as an unreachable library. Presentation: covered by the phone scenario; both themes follow the shell's token rules. Multi-actor and permissions: covered by assumption 11 (one owner, last save wins); the library list is owner-only as today. [auto]

## Out of Scope

- Uploading, renaming, deleting or editing images from inside the picker
- Resizing, cropping, aligning or captioning an inserted image
- Pasting or dragging an image file straight into the body
- Choosing a post's cover image (an existing picker)
- Warning the owner when an image still used by a post is deleted from the library
- Showing which posts use an image (the image gallery slice)

## Deferred

- Searching or filtering the picker, deferred until the library is large enough to need it
- Inserting several images at once, deferred because one at a time covers the owner's use
