# Intent: Study notes with main topics and sub topics

- **Slug:** `study-note-subtopics`
- **Owner:** Keith Lim, the site owner and the only user of the knowledge base
- **Status:** ready

## 1. Goal

A study note in the panel's Knowledge base can be a main topic that holds several sub topics, one level down, so that a
large topic is kept as one overview note with its detail split across sub topic notes instead of being squeezed into
one note. How notes are cut up for searching, and how Ask, quizzes, flashcards and summaries answer, stay as they are.

## 2. Business context

### 2.1 The problem today

Every note stands alone under a course. A main topic with several sub topics has to be either crammed into one long
note or spread over unrelated notes whose relationship is lost, which makes notes hard to write, find and keep tidy.

### 2.2 Why now, and what success looks like

The owner's notes have outgrown one-note-per-topic. Success: the owner can open a main topic, see its sub topics
under it, add a sub topic to it, and the notes list shows the main topic with its sub topics beneath it, while
questions keep answering from every note exactly as before.

### 2.3 Users and their situation

The owner alone, in the admin panel's Knowledge base section (and the Overview assistant), when writing and
organising study notes for a course. No visitor sees notes.

### 2.4 Business rules

- There are two levels only: a main topic, and its sub topics. A sub topic never holds sub topics of its own.
- A main topic is a note with its own title and text (an overview); a sub topic is a note with its own title and text.
- A sub topic takes its main topic's course; changing a main topic's course changes its sub topics' course with it.
- Every existing note becomes a main topic with no sub topics; nothing about it changes.
- A sub topic can be moved under another main topic, or made a main topic of its own.
- A main topic that holds sub topics cannot itself be placed under another main topic.
- Deleting a main topic that holds sub topics deletes them too, only after a confirmation that says how many sub
  topics go with it; Cancel keeps everything.
- Each note, main or sub, keeps its own saved versions, searchability and sources in answers, as a note does today.
- The Overview assistant, when it adds or changes a note, can name the main topic the note sits under; a main topic
  it cannot match to one existing note is asked about, never guessed.

### 2.5 What happens when it goes wrong

The worst outcomes: a note, or its saved versions, lost or changed in the switch to the new shape; a sub topic deleted
or moved without the owner's confirmed action; answers that change because of the new shape; notes reaching a public
page or a new outside service.

## 3. Non-goals

- More than two levels (sub topics of sub topics).
- Any change to how notes are cut into pieces for searching, what is sent to the search or answer service, or how an
  answer, quiz, flashcard set or summary is written or lists its sources.
- Folders or main topics without text.
- Sharing, publishing or exporting notes.
- Reordering sub topics by hand beyond what the agent judges the simplest order (see §8).

## 4. Pre-approved decisions

None. The change stores a link between notes in the existing Supabase database through the usual migration; no new
dependency, setting, outside service, sign-in or hosting change is needed.

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | | | |
| External service or provider | None | | | |
| Data store, sign-in or hosting change | None | | | |
| Other choice the agent would otherwise guess | None | | | |

## 5. Hard constraints

- Every note that exists before the change is still there afterwards with the same title, course, text, saved
  versions and searchability, as a main topic with no sub topics.
- A sub topic is never deleted except by the owner's confirmed delete of it or of its main topic, and never moved
  except by the owner's save or an assistant proposal the owner approved.
- The confirmation for deleting a main topic that holds sub topics states how many sub topics will be deleted.
- No note is ever nested more than one level deep.
- Ask, quizzes, flashcards and summaries read, send and answer exactly as before: a sub topic is searched and listed
  as a source like any other note, and nothing new about notes (such as the main topic link) is sent to DeepInfra or
  Anthropic.
- Notes stay owner-only: no visitor or other account can read or change them, and they are on no public page, feed
  or sitemap and not in Publish.
- Every Knowledge base screen touched works at 375 pixels wide in both themes.

## 6. Definition of done

- [ ] The owner can add a note as a sub topic of an existing main topic, and the notes list shows it under that main
      topic.
- [ ] Opening a main topic shows its sub topics, each opening its own note.
- [ ] A sub topic shows the course of its main topic; changing the main topic's course changes it on its sub topics.
- [ ] The owner can move a sub topic to another main topic, or make it a main topic, and the list shows it there.
- [ ] A main topic that holds sub topics cannot be placed under another main topic, and the form says why.
- [ ] Deleting a main topic that holds sub topics asks for confirmation naming how many sub topics go too; Cancel
      keeps all of them, confirming removes all of them.
- [ ] Notes saved before the change appear unchanged as main topics with no sub topics, with their saved versions.
- [ ] A question whose answer is in a sub topic is answered from it, and the sub topic is listed as a source.
- [ ] Asked to add a note under a named main topic, the Overview assistant proposes it under that main topic; with a
      main topic name it cannot match, it asks which one.
- [ ] Signed out, or signed in as another account, the notes routes refuse as before.

## 7. Human-only items

- None beyond merging the pull request, which applies the migration to SIT and later production.

## 8. Notes for the agent (optional)

- Inferred, not said by the owner: problem, why now and people (§2.1–2.3) are drawn from the feature text; the
  limit on sub topics per main topic, the order of sub topics in the list (simplest: by title or by creation), and
  how a restore of an older version treats the main topic link are left to the agent.
- The owner said chunking and output stay as they are: a note's searchable fingerprint stays its own title and text,
  so a sub topic that moves is not re-embedded.
- Precedent: `study_notes` table and `src/lib/server/noteSql.ts` first-use step; the migration rules in CLAUDE.md
  (new file, safe to run twice, runtime step updated too); `entry_versions` for note history; `assistantNotes` for
  the assistant's note proposals and its which-one question.
