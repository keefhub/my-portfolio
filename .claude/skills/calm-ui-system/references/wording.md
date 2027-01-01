# Words

The same idea reads the same everywhere. Put the shared words in one module (`templates/words.ts`) and build every label from it.

| Rule | Use | Not |
| --- | --- | --- |
| Create | "Add <thing>" on every create button and window title ("Add task", "Add card") | "New", "Create", "+" alone |
| Save | "Save <thing>" on every form ("Save task", "Save note", "Save entry") | "Save" alone, "Submit", "OK" |
| Cancel | "Cancel" | "Close" on a form footer (Close is the × in the header) |
| Delete vs Remove | Delete when the thing is gone for good, after a confirm. Remove only when the original stays (a link, a paragraph of an unsaved form) | mixing the two for the same act |
| Edit vs Rename | Rename when only the name changes (a column, a card). Edit when more does | Rename for a form with several fields |
| Window titles | name the action and its target: "Add task to To do", "Edit Netflix" | "Task", "Form", "Details" |
| Full stops | sentences end with one, empty states included ("No notes yet.") | full stops on buttons, labels, headings, chips |
| Errors | "<The thing> could not be <done>." then "Try again." when trying again can help ("The card could not be saved. Try again.") | "Error!", "Something went wrong", codes, blame ("You entered…") |
| Confirms | a question naming the thing and the result ("Delete Netflix? This cannot be undone.") | "Are you sure?" |
| Leaving | "Leave without saving?" with "Keep editing" and "Leave without saving" | "Discard?" with "Yes" / "No" |
| Case | sentence case; section and product names keep their capitals ("Open Tasks") | Title Case On Every Word |
| Statuses | one word or short phrase, the same everywhere ("Overdue", "Due today", "Due this week", "In progress", "Coming up soon") | synonyms for the same status on different screens |
| Numbers | figures with units ("SGD 12.90", "3 points"), tabular numbers; one currency per figure, never added across currencies | "12.9", mixed units |

Plain words: say what happened and what to do next. No filler ("Please note that"), no emoji in the interface, no exclamation marks.

## Changing words in an existing repo

- Make a table first: where, today's words, proposed words, how many tests read the exact words.
- Change a word only when it breaks a rule above. A word that already follows the rules stays.
- Update the tests that read the exact words in the same change. A test still checks the same behaviour; only the words it reads change.
- Keep accessible names that are not in the table exactly as they are.
