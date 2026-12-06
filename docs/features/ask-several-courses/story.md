# Ask About Several Courses

```gherkin
Feature: Ask about several courses
  As the site owner
  I want to pick any number of courses from a searchable list when I ask a question
  So that a question that spans related courses uses exactly those courses' notes and nothing else

  Scenario: Owner picks two courses and gets an answer from only those courses
    Given the owner has searchable notes in the courses "Physics", "Chemistry" and "History"
    And the Ask area of the Knowledge base section is open
    When the owner picks "Physics" and "Chemistry" from the course list
    And the owner asks a question that the "Physics" and "Chemistry" notes cover
    Then the owner should see an answer in the "Answer" region
    And the line "Asked about: Physics, Chemistry" should be shown
    And every note under "Sources" should belong to "Physics" or "Chemistry"
    And no blog post should be listed under "Sources"

  Scenario: Owner types to narrow the course list and picks from what is left
    Given the owner has notes in the courses "Physics", "Chemistry" and "Physical Education"
    When the owner types "phys" into the course list
    Then the list should offer "Physics" and "Physical Education" and not "Chemistry"
    And picking "Physics" should show it as picked while "Physical Education" stays unpicked
    And typing "zzz" should show "No course matches" with nothing to pick

  Scenario: Owner asks about something that only a blog post or an unpicked course covers
    Given the owner has picked "Physics" and "Chemistry"
    And the answer to a question exists only in a "History" note or in a blog post
    When the owner asks that question
    Then the owner should see "Your notes do not cover this question."
    And no sources should be listed

  Scenario: Owner asks with no course picked and all notes and posts are still used
    Given the owner has picked no course
    And a question is covered only by a published blog post
    When the owner asks that question
    Then the owner should see an answer
    And the blog post should be listed under "Sources"
    And the line "Asked about: All courses" should be shown

  Scenario: Every picked course has no notes
    Given the owner picked "Astronomy" and "Geology" and then deleted all their notes in another tab
    When the owner asks a question
    Then the owner should see "Astronomy, Geology have no notes now. Choose other courses."
    And no answer and no sources should be shown
    And no question should have been counted

  Scenario: Answer service fails and the owner keeps the typed question and the picked courses
    Given the owner has picked "Physics" and "Chemistry" and typed a question
    When the answer service is unavailable and the owner asks
    Then the owner should see "Answers are not available right now. Your notes are saved."
    And the typed question and both picked courses should still be shown
    And no question should have been counted

  Scenario: Asking about picked courses sends out only the question and the notes' text
    Given the owner has picked "Physics" and "Chemistry"
    And the owner's profile, images, experience, projects, certifications, tech stack and sign-in email hold recognisable words
    When the owner asks a question that the "Physics" and "Chemistry" notes cover
    Then the search service should receive only the typed question
    And the answer service should receive only the typed question and the heading paths and text of the matching notes
    And neither service should receive the names "Physics" or "Chemistry" as course labels
    And neither service should receive any profile, image, experience, project, certification, tech stack or email content

  Scenario: Study area keeps its single course choice
    Given the owner has notes in several courses
    When the owner opens the Study area
    Then the course choice should offer "All courses" and one course at a time, as before
    And nothing the owner picks in the Ask area should change it

  Scenario: Course list works on a phone in both themes
    Given the owner has a course named "Introduction to Computational Neuroscience and Cognitive Modelling"
    When the owner opens the Ask area on a 375 pixel wide screen in the light theme and in the dark theme
    Then the whole course name should be readable without sideways scrolling
    And picked courses should be readable and distinguishable from unpicked ones without relying on colour alone
```

## Assumptions

1. A pick is one course; picking again unpicks it. Picked courses are shown together, each with a way to remove it, and a "Clear" control empties the pick. [auto]
2. The list offers each course a saved note currently uses, once, in the order of the notes list, with no limit on how many are listed. Two labels that differ only by letter case or spaces are one course, as in the notes list. [auto]
3. Typing narrows the list by letter case and surrounding spaces ignored, matching any part of the name; the typed text is never sent anywhere and is not stored. [auto]
4. With nothing picked, the question covers all notes and posts exactly as today. "All courses" is not an item of the list; the empty pick means it. [human: intent §2.4]
5. With one or more courses picked, only those courses' notes are searched, no blog post is, and every listed source belongs to a picked course. [human: intent §2.4, §5]
6. A picked course with no notes is ignored when at least one other picked course has notes; the "no notes now" message appears only when none of the picked courses has a note, and it names the picked courses in the order picked. A single picked course keeps its earlier wording, "<course> has no notes now. Choose another course." [auto]
7. The course labels are never sent to the search service or the answer service; only the question and the text of the matching notes are. [human: intent §5]
8. The picked courses are fixed when "Ask" is pressed. The "Asked about" line shows them as picked, joined by a comma and a space; changing the pick afterwards changes neither the line, the answer nor the sources. [auto]
9. The picked courses start empty each time the Ask area opens and are not stored, not after a reload and not after leaving the Ask area. [auto]
10. The list is a labelled control that works with the keyboard alone and tells assistive technology which courses are picked. It is built with what the site already has; no package is added. [human: intent §4]
11. A request that does not come from the signed-in owner is refused before anything is read, stored or sent, whatever courses it carries. A request whose courses are not a list of non-blank labels of at most 100 characters each is refused as invalid and nothing is sent. [human: intent §5]
12. Every answered question counts once in the usage count, as today, however many courses are picked; a question that was refused, found no notes or failed is not counted. The count records no wording. [human: intent §2.4]
13. Reading the course list can fail; then the Ask area shows "The notes could not be loaded." and no question is sent. [auto]
14. Opening the same note or post from a source works as before. Nothing is stored for later: an answer is held in the open page only, as today. [auto]
15. Two tabs: each reads the course list when the Ask area opens; a course whose last note was deleted since is answered with the "no notes now" message, never from another course. [auto]
16. Offline: with no connection the question cannot be sent and the owner sees the same unavailable message as when the answer service fails; the typed question and the picked courses stay, and nothing is counted. [auto]
17. Existing end-to-end specs that drive the single course choice in the Ask area are updated by this slice. [auto]

## Out of Scope

- Several courses in the Study area (quiz, flashcards, summary); it keeps its single choice. [human: intent §3]
- Chat threads, follow-up questions, streamed answers (next slice) and saved conversations (the slice after).
- Remembering the last pick, or opening the Ask area with courses preselected.
- Renaming, merging or deleting courses, and narrowing to a topic, heading or note.
- A cap on the number of courses picked.
- A package for a dropdown or a combo box. [human: intent §4]
- Any change to how notes are written, saved, searched or versioned, to the Posts section, or to the public site, blog, feeds and sitemap. [human: intent §3]

## Deferred

- Picking several courses for study material — deferred until the owner asks; the owner ruled Ask only for now.
- Picking blog posts together with courses — deferred; with courses picked posts stay out by the owner's rule.
