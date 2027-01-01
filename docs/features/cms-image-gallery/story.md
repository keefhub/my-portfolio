# CMS Image Gallery

```gherkin
Feature: Image gallery with details and drag-and-drop upload
  As the site owner
  I want to see each uploaded image with its size, dimensions and where it is used, and to upload by dropping a file or browsing
  So that I can tell which pictures are safe to delete and add new ones without hunting for a file button

  Scenario: The menu shows how many images are uploaded
    Given the owner is signed in and has uploaded 3 images
    When the owner opens the panel
    Then the menu should show the count 3 beside "Images"
    And after the owner uploads one more image the menu should show 4 beside "Images"
    And after the owner deletes one image the menu should show 3 beside "Images"

  Scenario Outline: Owner sees each image with its details, at a desk and on a phone
    Given the owner is signed in with a window <width> wide
    And the owner has uploaded "headshot.png", a 300 KB PNG that is 800 by 600 pixels
    When the owner chooses "Images" in the menu
    Then the owner should see a preview of "headshot.png" with its name, "300 KB" and "800 × 600"
    And the "Images" screen should not scroll sideways

    Examples:
      | width       |
      | 1280 pixels |
      | 375 pixels  |

  Scenario Outline: Owner sees where an image is used
    Given the owner has uploaded "headshot.png"
    And <use> is saved with the address of "headshot.png"
    When the owner chooses "Images" in the menu
    Then "headshot.png" should show "<where>"

    Examples:
      | use                                                   | where                          |
      | the profile photo                                     | Used in: Profile photo         |
      | the project "Portfolio site" as its image             | Used in: Project "Portfolio site" |
      | the draft post "Hello" as its cover                   | Used in: Post "Hello" (draft)  |
      | the certification "AWS Cloud Practitioner" as its badge | Used in: Certification "AWS Cloud Practitioner" |
      | nothing                                               | Not used                       |

  Scenario: Owner sees the images even when where they are used cannot be read
    Given the owner has uploaded "headshot.png" and "logo.svg"
    And where images are used cannot be read right now
    When the owner chooses "Images" in the menu
    Then the owner should see "headshot.png" and "logo.svg" with their sizes
    And each image should show "Usage unavailable"
    And the owner should see "Where images are used could not be loaded."

  Scenario: An image with no intrinsic size shows a dash for its dimensions
    Given the owner has uploaded "logo.svg", a 2 KB SVG that declares no width or height
    When the owner chooses "Images" in the menu
    Then "logo.svg" should show "2 KB" and "—" as its dimensions

  Scenario Outline: Owner adds an image by dropping it or by browsing
    Given the owner is on the "Images" screen and the gallery shows only "headshot.png"
    When the owner <action> a 1.5 MB JPEG named "photo.jpg"
    Then the gallery should show "photo.jpg" with "1.5 MB" and its dimensions
    And the gallery should still show "photo.jpg" after the owner reloads the page

    Examples:
      | action                                      |
      | drops onto the drop area                    |
      | chooses with "Browse" in "Image file"       |

  Scenario Outline: Owner drops or chooses a file the panel refuses
    Given the owner is on the "Images" screen and the gallery shows only "headshot.png"
    When the owner <action> <file>
    Then the owner should see "<message>"
    And the gallery should still show only "headshot.png"

    Examples:
      | action                   | file                      | message                                            |
      | drops onto the drop area | a PNG of 5 MB plus 1 byte | That image is over 5 MB                            |
      | drops onto the drop area | a PDF document            | Only PNG, JPEG, WebP or SVG images can be uploaded |
      | drops onto the drop area | an empty PNG file         | That file is empty                                 |
      | drops onto the drop area | two PNG files at once     | Drop one image at a time                           |
      | chooses with "Browse"    | a 6 MB PNG                | That image is over 5 MB                            |

  Scenario: Image details and uploads are refused to anyone but the owner
    Given the owner has uploaded "headshot.png"
    When a visitor who is not signed in, or a Google account that is not the owner's, asks directly for the image list with its usage, or sends an upload
    Then the request should be refused
    And nothing about "headshot.png" or where it is used should be shown to that sender
```

## Assumptions

1. Where an image is used means its address appears in the saved profile photo, the saved Experience, Projects, Certifications and Tech stack entries, or a saved post's cover or body, drafts and not-yet-published edits included. [auto]
2. The usage text names the section and the entry title; an image used in more than one place lists every place. [auto]
3. Dimensions are read in the browser from the loaded image and are not stored; an image that cannot be measured, such as an SVG with no declared size, shows a dash. [auto]
4. The type and size limits, the "Copy address" action and the confirmed, permanent delete are unchanged from the earlier image library, and the earlier uploads, delete and owner-only checks stay as tested. [human: intent §5, §6]
5. Dropping several files at once is refused rather than uploading them one by one, as the earlier library accepts a single file per upload. [auto]
6. Dropping a file outside the drop area does nothing, and browsing stays available for keyboard use. [auto]
7. The gallery's empty state, "No images uploaded yet", is unchanged, so it has no new scenario. [auto]
8. Two uploads of the same file name stay as two images, as before, so duplicate names add no scenario. [auto]
9. An upload that fails after the file is accepted keeps the gallery as it was and shows the earlier upload failure message, so it adds no scenario. [auto]
10. Several panel tabs on the same images fall under last save wins; the gallery shows the other tab's changes after a reload. [human: intent §8]
11. The gallery and usage list use only the colour tokens and read in both themes, and no motion beyond the existing panel transitions is added. [human: intent §5]
12. The gallery needs the panel shell's menu and layout. The shell shows no count beside Images and defers it to this story, so this story adds the Images count to the menu: the number of uploaded images, read when the panel opens and after each upload or delete. When the count cannot be read it shows as unavailable, never as 0, as the shell does for its counts. [auto]
13. Edge-case sweep, all ten categories closed. (1) Empty and zero state: N/A — the empty gallery and its message are unchanged (Assumption 7), and a count of 0 is the true answer for it. (2) Boundaries and precision: covered by the 5 MB plus 1 byte refusal and the dash for an unmeasurable size. (3) Invalid and malformed input: covered by the refused file scenarios (too large, wrong type, empty, several files). (4) Duplicates and collisions: N/A — same-name uploads stay separate images (Assumption 8). (5) State and lifecycle conflicts: N/A — an image deleted in another tab is handled by last save wins and a reload (Assumption 10); an image used in several places lists every place (Assumption 2). (6) Persistence failure: covered by "where they are used cannot be read" and Assumption 9 for a failed upload. (7) Navigation and interruption: N/A — a reload shows the stored gallery again, covered by the reload step of the upload scenario. (8) Offline and time: N/A — the gallery shows no dates or times, and a lost connection is the unreadable cases already covered. (9) Presentation and scale: covered by the 375 pixel scenario and Assumption 11 for themes. (10) Multi-actor and permissions: covered by "refused to anyone but the owner" and Assumption 10. [auto]

## Out of Scope

- Editing, cropping, resizing or converting an image
- Uploading several images with one drop
- Storing image width or height
- Replacing an image in place while keeping its address
- Blocking a delete of an image that is still in use

## Deferred

- A warning on delete that lists the places still using the image, deferred until the owner asks, since the existing confirmation already names the risk
- Searching or filtering the gallery by name or by used and unused, deferred because the owner has a few dozen images
