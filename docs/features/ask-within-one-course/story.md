# Ask About One Course Only

```gherkin
Feature: Ask about one course only
  As the site owner studying several courses
  I want to limit a question to one course or ask about everything
  So that an answer about one subject is never built from notes of another

  Scenario: Owner asks about one course and the answer uses only that course's notes
    Given the owner has a note "Entropy basics" in the course "Physics 101"
    And the owner has a note "Entropy in reactions" in the course "Chemistry 201"
    And both notes are searchable
    And the owner has chosen the course "Physics 101" in the Ask area
    When the owner asks "What is entropy?"
    Then the answer should name the note "Entropy basics"
    And the sources should not include "Entropy in reactions"
    And the answer should say it was asked about "Physics 101"

  Scenario: Owner asks about a course whose notes do not cover the question
    Given the owner has a note "Entropy in reactions" in the course "Chemistry 201"
    And the owner has a note "Kinematics" in the course "Physics 101"
    And both notes are searchable
    And the owner has chosen the course "Physics 101" in the Ask area
    When the owner asks "What is entropy?"
    Then the owner should see an answer saying the notes do not cover the question
    And the answer should list no sources

  Scenario: Owner asks without choosing a course and the answer can use every course
    Given the owner has a note "Entropy basics" in the course "Physics 101"
    And the owner has a note "Entropy in reactions" in the course "Chemistry 201"
    And both notes are searchable
    When the owner opens the Ask area
    Then the course choice should show "All courses"
    When the owner asks "What is entropy?"
    Then the sources should include "Entropy basics"
    And the sources should include "Entropy in reactions"

  Scenario: Owner moves a note to another course and the old course stops using it
    Given the owner saved a note "Entropy basics" in the course "Chemistry 201"
    And the owner has another note "Titration" in the course "Chemistry 201"
    And the owner then changed the course of "Entropy basics" to "Physics 101"
    When the owner asks "What is entropy?" about "Chemistry 201"
    Then the owner should see an answer saying the notes do not cover the question
    And the answer should list no sources

  Scenario: Owner asks about a course that no longer has any notes
    Given the owner has chosen the course "Physics 101" in the Ask area
    And the owner then deleted the last note of "Physics 101"
    When the owner asks "What is entropy?"
    Then the owner should see "Physics 101 has no notes now. Choose another course."
    And no answer should be shown
    And the question should not be answered from any other course

  Scenario Outline: A request for a course answer without the owner's sign-in is refused
    Given the visitor is <visitor>
    When the visitor sends a question about the course "Physics 101"
    Then the request should be refused
    And no note text should appear

    Examples:
      | visitor                                      |
      | signed out                                   |
      | signed in with a Google account that is not the owner's |

  Scenario Outline: The course choice fits a phone screen with a long course name
    Given the owner has a note in the course "Introduction to Computational Methods in Applied Physics 101"
    And the owner uses the <theme> theme on a screen 375 pixels wide
    When the owner opens the Ask area
    Then the course choice should show the whole course name without sideways scrolling
    And the course choice should be readable

    Examples:
      | theme |
      | light |
      | dark  |
```

## Assumptions

1. `ask-notes-with-sources` has no spec yet, so this story assumes it provides the Ask area, the question box, an answer with its list of sources, and the plain "not covered" answer. This story adds only the course choice to that area. [auto]
2. The course choice is shown above the question box, labelled "Course", and starts on "All courses". A one-course question uses only the notes of that course; "All courses" uses every note. [human: intent §6]
3. A one-course question uses no blog posts. When `ask-about-blog-posts` arrives, "All courses" adds posts and a single course does not (decomposition Decision 13). Until then every answer comes from notes only. [auto]
4. The choice lists "All courses" first, then each course that at least one note currently uses, in alphabetical order. There is no separate course list to maintain (decomposition Decision 1). [auto]
5. With no notes at all, the choice lists only "All courses", and the Ask area shows the empty state of `ask-notes-with-sources`. [auto]
6. Two course labels count as the same course exactly when the notes list counts them as the same. This story adds no merging or spelling rules. [auto]
7. The note's course is read when the question is asked, so moving a note to another course takes effect on the next question. A note that is not yet searchable is not used in either scope, as in `ask-notes-with-sources`. [auto]
8. The answer shows the course it was asked about, or "All courses". Changing the choice afterwards does not change an answer already on screen. [auto]
9. When the chosen course has no notes at the moment of asking, the question is refused with the message in the scenario. It is not widened to all courses, and nothing is sent to an outside service. [auto]
10. The chosen course is not stored. Reloading the panel or opening the Ask area again starts at "All courses". [auto]
11. A question with a course goes through the same owner-only request as any question. A signed-out request, or one from another Google account, is refused before anything is read or sent, whatever the course. [human: intent §5]
12. The choice has no limit on the number of courses. It is a labelled control that works with the keyboard and announces the selected course to a screen reader. [auto]
13. When the list of courses cannot be read, the Ask area shows the plain "could not be loaded" message of the notes list and sends no question. Outside-service outages and missing keys keep the messages of `ask-notes-with-sources`. [auto]
14. Offline and time: when the owner has no connection, the course choice and the question cannot be sent, and the Ask area shows the same plain message that `ask-notes-with-sources` shows when a question cannot reach the site. The typed question and the chosen course stay on screen so the owner can send them again. This story shows no date or time, so time zones do not apply. [auto]

## Out of Scope

- Choosing more than one course for a single question
- Narrowing a question to a topic, heading or single note
- Remembering the last course chosen
- Opening the Ask area from a note or a course with the course already chosen
- Renaming, merging or deleting courses
- Blog posts in any scope (`ask-about-blog-posts`)
- Course scope for quizzes, flashcards and summaries (`quiz-and-flashcards-from-notes`, `summaries-from-notes`)

## Deferred

- Choosing several courses at once. The owner may take overlapping courses, but one course or all covers what was asked.
- Remembering the last course. It would need a stored setting, and the owner has not asked for it.
