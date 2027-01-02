# my-portfolio — Feature Overview

Standing context for every feature. `/help-discover-this` and `/spec-this` read §1–3 before any
analysis; §4 is only an index. Individual stories assume this context and don't repeat it.

## 1. Product Overview

my-portfolio is the personal portfolio and blog of Keith Lim, published at
`https://thegoldenpothos.xyz`. The public site is Next.js served by Vercel: its pages are static pages whose content is read from Supabase on the server and kept as the last good copy until the owner publishes: a single-page scroll landing page (Hero, About, Experience, Tech Stack, Projects, Certifications) plus a Markdown blog with RSS, sitemap and robots.

The one job it must do well is present Keith's professional work credibly and quickly: hiring
managers and recruiters skim the landing page; peers and search visitors read blog posts. The owner (Keith) is the only author and enters content in the admin panel.

## 2. Confirmed Requirements

Decisions the user has confirmed. Later features inherit them without re-litigating. A story that
conflicts with anything here stops and asks. `/help-discover-this` appends to this section when a
sweep confirms a decision that later features would otherwise reopen.

1. Public pages are static pages whose content is read from Supabase on the server and kept by Vercel (`last good copy`); the owner's Publish or a code deploy renews them. No middleware and no timer. See item 8.
2. Blog content lives only in the database: the owner saves posts in the admin panel and a post is shown after the owner presses Publish. Posts are Markdown and trusted, because only the owner writes them; there is no user-submitted content and the repository holds no post files. [human: intent §4]
3. Theming uses CSS custom properties with a `[data-theme="dark"]` override, not Tailwind dark variants.
4. `trailingSlash: true` stays consistent across `next.config.ts`, `vercel.json` and `absoluteUrl()`.
5. Superseded in part by item 6 (hosting, sign-in and storage) and by item 8 (content). Owner ruling, 2026-11-26 (`docs/requirements/admin-content-panel-intent.md`): a private owner-only admin panel at `/bright-warm-greenhouse/` edits all content (blog posts as Markdown).
6. Owner ruling, 2026-11-27 (`docs/requirements/hosting-and-backend-migration-intent.md`): hosting is Vercel (free plan), the owner signs in with Auth.js using their own Google account, and editable content and uploaded images move to Supabase (free plan); the earlier backend is removed. The static-export ruling is lifted for sign-in and the panel only, and public pages stay prebuilt; `trailingSlash: true` stays consistent across `next.config.ts`, `vercel.json` and `absoluteUrl()`. This supersedes the panel parts of items 1, 4 and 5. Only the owner's verified Google email (held in a setting, never committed) is allowed, and no secret value or owner email is committed. [human: intent §2.4, §4, §5]
7. Owner ruling, 2026-11-27 (`docs/requirements/hosting-and-backend-migration-intent.md`): uploaded images are PNG, JPEG, WebP or SVG, at most 5 MB each, and live in Supabase Storage. Anyone may open an uploaded image by its address. Only the owner may upload or delete one, and the server refuses any other request, including one sent without the panel. A delete asks for confirmation and is permanent. [human: intent §2.4, §5]
8. Owner ruling (`docs/requirements/public-site-reads-database-intent.md`): public pages read their content from Supabase on the server and Vercel keeps the last good copy, renewed only when the owner presses Publish in the panel or at a code deploy; content lives only in Supabase. This supersedes the prerender-at-build part of item 1 and the repo-content parts of items 2 and 5. No deploy hook, dependency or setting is added. [human: intent §4]
9. Owner ruling (`docs/requirements/cms-admin-redesign-intent.md`): the admin panel is a CMS with the sections Overview, Profile, Experience, Projects, Certifications, Tech stack, Posts and Images; every panel screen works at 375 pixels wide with no sideways scrolling, reads correctly in the light and the dark theme using only the tokens in `globals.css`, and public pages load no admin, editor or sign-in code. Visitors see no change. [human: intent §5, §6]
10. Owner ruling (`docs/requirements/knowledge-base-intent.md`): the panel holds a private study knowledge base, the owner's notes grouped by course, that no visitor and no other Google account can read or change and that no public page, feed or sitemap contains; notes come only from typing or pasting. Only note text, post text and the owner's question may leave the site, and only to Anthropic and DeepInfra (later slices). [human: intent §2.4, §3, §5] Amended in part by the ask-from-tasks slice: a task's title, description, checklist items and notes may also be sent, for Ask only, to the same two services. [human: intent §4]
11. Owner ruling (`docs/requirements/knowledge-base-intent.md`): a note is saved first and set up for searching after; if searching cannot be set up, the note is still saved and shown as not yet searchable, and an edited note never stays searchable on its old text. [human: intent §5]
12. Owner ruling (`docs/requirements/knowledge-base-intent.md`): an answer, quiz, flashcard set or summary is written only from the owner's own notes and posts and lists the notes or posts it used, each opening the original; when they do not cover the question it says so and lists no sources; a follow-up's answer is also written only from the notes and posts, never from the earlier turns; Ask chats are kept until the owner deletes them (item 16), while quiz, flashcard and summary results are never stored, and the owner is never refused a question because of cost. [human: intent §2.4, §3, §5]
13. Owner ruling (`docs/requirements/knowledge-base-intent.md` §4): the search service is DeepInfra, model `Qwen/Qwen3-Embedding-8B`, reached with plain web requests and the setting `DEEPINFRA_API_KEY` (the site reads eight settings); each part of a note is stored as 1024 numbers with its model name and size; only a note's title, text and heading paths are sent. [human: intent §4]
14. Owner ruling (`docs/requirements/knowledge-base-intent.md` §4): the answer service is Anthropic's Claude API with the model Haiku (`claude-haiku-5-5`), reached with plain web requests and the setting `ANTHROPIC_API_KEY` (the site reads nine settings); only the question and the text of the matching notes are sent, and a follow-up also sends the 10 most recent earlier turns of the same chat; a follow-up in a saved chat sends turns read from that chat, and the questions and answers of Ask chats are stored only in the owner's database (item 16). [human: intent §4] With one exception to the Haiku model, the Overview assistant uses Claude Sonnet 5.5 (`claude-sonnet-5-5`) through the same setting, and only the owner's typed instruction, the board's tag names and today's date are sent. [human: intent §4 of docs/requirements/overview-assistant-intent.md] For a follow-up the Overview assistant also sends the 10 most recent earlier turns of the open chat to Anthropic (the owner's messages and the model's own earlier reply texts); they are never stored or logged. [human: intent §4 of docs/requirements/assistant-fills-missing-fields-intent.md] For a new task the Overview assistant also sends the title, priority, points and tags of the 30 most recently changed tasks and the names of the board's columns and sprints, and never a description, note, checklist item, time entry or link. [human: intent §4 of docs/requirements/assistant-fills-missing-fields-intent.md]
15. Owner ruling (`docs/requirements/ask-chat-and-courses-intent.md` §2.4, §4): for a follow-up in the Ask area, the earlier questions and answers of the same conversation, the most recent turns only up to a fixed cap of about 10, are sent to Anthropic with the new question; nothing else new leaves the site, and Anthropic and DeepInfra stay the only outside services. [human: intent §2.4, §4]
16. Owner ruling (`docs/requirements/ask-chat-and-courses-intent.md` §2.4, §4): Ask conversations (the questions, the answers, the sources they listed and the courses chosen) are stored in the owner's private database, visible only in the panel, never on a public page, and kept until the owner deletes them; a delete asks for confirmation and is permanent. Quiz, flashcard and summary results are still never stored, and the usage count still records no wording. This supersedes "questions and answers are never stored" in items 12 and 14 for Ask conversations only. [human: intent §2.4, §4]

17. Owner ruling (`docs/requirements/task-board-intent.md` §2.4, §3, §5): the panel holds a private task board, the Tasks section, that only the owner's verified Google account can read or change, with no assignees, sharing, second account, import or email and text reminders, and with no task data on any public page, feed, sitemap or in Publish; every board screen works at 375 pixels wide in both themes; a task, checklist item, note, time entry or link is never lost without the owner's confirmed delete. [human: intent §2.4, §3, §5]

18. Owner ruling (`docs/requirements/task-board-intent.md` §2.4, §5): "overdue", "due today" and the morning reminder count days in Singapore time; a task due yesterday in Singapore is overdue and one due today is not, and a finished task is never overdue. [human: intent §2.4, §5]

19. Owner ruling (`docs/requirements/task-board-intent.md` §2.4, §5): task text (title, description, checklist items and notes on a task), and only that, may be sent to DeepInfra and Anthropic and to no other service, only for Ask, and only for a question that names no course; tags, priority, due date, column, time, estimate and sprint are never sent. This amends item 10 for task text only. [human: intent §2.4, §5] With one further exception: the Overview assistant, text the owner types into the Overview assistant, which may name task text, is also sent to Anthropic. For a follow-up the Overview assistant also sends the 10 most recent earlier turns of the open chat to Anthropic (the owner's messages and the model's own earlier reply texts); they are never stored or logged. [human: intent §4 of docs/requirements/assistant-fills-missing-fields-intent.md] For a new task the Overview assistant also sends the title, priority, points and tags of the 30 most recently changed tasks and the names of the board's columns and sprints, and never a description, note, checklist item, time entry or link. [human: intent §4 of docs/requirements/assistant-fills-missing-fields-intent.md]

20. Owner ruling (`docs/requirements/assistant-understands-free-wording-intent.md` §4): an Overview assistant value may be worked out from the owner's words and is then marked with those words; this replaces the exact-words rule. Nothing is invented, nothing is saved before Approve and no stored data is sent to Anthropic.

## 3. Assumptions to Confirm

Things the pipeline is treating as true but nobody has confirmed. Specs say which number they rely
on. Move an item to §2 when it is confirmed.

1. None recorded yet. `/help-discover-this` appends here when a sweep surfaces an unconfirmed assumption.

## 4. Feature Index

One row per feature, appended by `/help-discover-this` Mode B and `/agentic-discover`. Titles and links only.

| Feature | Story |
| ------- | ----- |
| Admin sign-in | [admin-sign-in](admin-sign-in/story.md) |
| Owner-only database access | [admin-owner-only-access](admin-owner-only-access/story.md) |
| Manage profile | [manage-profile](manage-profile/story.md) |
| Manage experience | [manage-experience](manage-experience/story.md) |
| Manage projects | [manage-projects](manage-projects/story.md) |
| Manage certifications | [manage-certifications](manage-certifications/story.md) |
| Manage tech stack | [manage-tech-stack](manage-tech-stack/story.md) |
| Manage blog posts | [manage-blog-posts](manage-blog-posts/story.md) |
| Preview blog post | [preview-blog-post](preview-blog-post/story.md) |
| Manage image library | [manage-image-library](manage-image-library/story.md) |
| Owner signs in with Google | [owner-google-sign-in](owner-google-sign-in/story.md) |
| Owner edits profile | [owner-edits-profile](owner-edits-profile/story.md) |
| Owner uploads images | [owner-uploads-images](owner-uploads-images/story.md) |
| Owner manages experience | [owner-manages-experience](owner-manages-experience/story.md) |
| Owner manages projects | [owner-manages-projects](owner-manages-projects/story.md) |
| Owner manages certifications | [owner-manages-certifications](owner-manages-certifications/story.md) |
| Owner manages tech stack | [owner-manages-tech-stack](owner-manages-tech-stack/story.md) |
| Owner manages blog posts | [owner-manages-blog-posts](owner-manages-blog-posts/story.md) |
| Owner previews blog post | [owner-previews-blog-post](owner-previews-blog-post/story.md) |
| Retire Firebase and document the new stack | [retire-firebase](retire-firebase/story.md) |
| Owner publishes profile | [owner-publishes-profile](owner-publishes-profile/story.md) |
| Owner publishes experience | [owner-publishes-experience](owner-publishes-experience/story.md) |
| Owner publishes tech stack | [owner-publishes-tech-stack](owner-publishes-tech-stack/story.md) |
| Owner publishes projects | [owner-publishes-projects](owner-publishes-projects/story.md) |
| Owner publishes certifications | [owner-publishes-certifications](owner-publishes-certifications/story.md) |
| Owner publishes blog posts | [owner-publishes-blog-posts](owner-publishes-blog-posts/story.md) |
| Owner publishes posts to RSS and the sitemap | [owner-publishes-posts-to-feeds](owner-publishes-posts-to-feeds/story.md) |
| Visitors keep seeing published content during a database outage | [site-survives-database-outage](site-survives-database-outage/story.md) |
| Retire the repo copy of the content and amend the standing docs | [retire-repo-content](retire-repo-content/story.md) |
| CMS panel shell: side menu, phone bottom bar and Overview | [cms-panel-shell](cms-panel-shell/story.md) |
| CMS entry lists: tables and cards for every section | [cms-entry-lists](cms-entry-lists/story.md) |
| CMS reorder entries: drag and move controls | [cms-reorder-entries](cms-reorder-entries/story.md) |
| CMS global search: find any entry from the top bar | [cms-global-search](cms-global-search/story.md) |
| CMS editor save state: saved or unsaved indicator and leave guard | [cms-editor-save-state](cms-editor-save-state/story.md) |
| CMS autosave: existing entries save themselves | [cms-autosave](cms-autosave/story.md) |
| CMS publish tracking: not-live count, overview list and last publish time | [cms-publish-tracking](cms-publish-tracking/story.md) |
| CMS entry history: open an entry's last saves and restore one | [cms-entry-history](cms-entry-history/story.md) |
| CMS profile history: open the profile's last saves and restore one | [cms-profile-history](cms-profile-history/story.md) |
| CMS post date calendar: choose a post date from a calendar | [cms-post-date-calendar](cms-post-date-calendar/story.md) |
| CMS experience months: choose an entry's start and end as months | [cms-experience-months](cms-experience-months/story.md) |
| CMS post visual editor: write a post body visually, stored as Markdown | [cms-post-visual-editor](cms-post-visual-editor/story.md) |
| CMS post library images: insert a library image into a post | [cms-post-library-images](cms-post-library-images/story.md) |
| CMS image gallery: details, usage and drag-and-drop upload | [cms-image-gallery](cms-image-gallery/story.md) |
| Golden-pothos palette, fonts and page frame | [golden-pothos-site-frame](golden-pothos-site-frame/story.md) |
| Hero with tilted polaroid and About | [hero-polaroid-and-about](hero-polaroid-and-about/story.md) |
| Experience as a timeline with a left rail | [experience-rail-timeline](experience-rail-timeline/story.md) |
| Projects as cards that grow | [project-cards-that-grow](project-cards-that-grow/story.md) |
| Certification links and tech stack readable on the phone | [certifications-and-tech-stack-readable](certifications-and-tech-stack-readable/story.md) |
| Blog list with a featured post and readable posts | [blog-featured-and-readable-posts](blog-featured-and-readable-posts/story.md) |
| Keep study notes by course | [study-notes-by-course](study-notes-by-course/story.md) |
| Notes become searchable | [notes-searchable-by-meaning](notes-searchable-by-meaning/story.md) |
| Restore an earlier version of a note | [study-note-history](study-note-history/story.md) |
| Ask a question of my notes | [ask-notes-with-sources](ask-notes-with-sources/story.md) |
| Ask about one course only | [ask-within-one-course](ask-within-one-course/story.md) |
| Ask about my blog posts too | [ask-about-blog-posts](ask-about-blog-posts/story.md) |
| See how much I have asked | [question-usage-counts](question-usage-counts/story.md) |
| Practice questions from my notes | [quiz-and-flashcards-from-notes](quiz-and-flashcards-from-notes/story.md) |
| Summarise a course or topic | [summaries-from-notes](summaries-from-notes/story.md) |
| Ask about several courses | [ask-several-courses](ask-several-courses/story.md) |
| Ask follow-up questions in a chat | [ask-follow-ups-in-a-chat](ask-follow-ups-in-a-chat/story.md) |
| Reopen past Ask conversations | [saved-ask-conversations](saved-ask-conversations/story.md) |
| A Tasks section with columns | [task-board-columns](task-board-columns/story.md) |
| Add a task with its main fields | [add-tasks-to-board](add-tasks-to-board/story.md) |
| Delete a task after confirming | [delete-a-task](delete-a-task/story.md) |
| Tag tasks | [tag-tasks](tag-tasks/story.md) |
| Move and reorder tasks | [move-tasks-between-columns](move-tasks-between-columns/story.md) |
| Checklists on a task | [task-checklists](task-checklists/story.md) |
| Dated notes on a task | [task-dated-notes](task-dated-notes/story.md) |
| Track time on a task | [task-time-tracking](task-time-tracking/story.md) |
| Estimate a task in points | [task-estimates-and-points](task-estimates-and-points/story.md) |
| Mark which column means finished | [mark-a-done-column](mark-a-done-column/story.md) |
| Repeat a routine task | [recurring-tasks](recurring-tasks/story.md) |
| Plan work in sprints | [task-sprints](task-sprints/story.md) |
| See a sprint's burndown | [sprint-burndown](sprint-burndown/story.md) |
| Link a task to notes and posts | [link-tasks-to-notes-and-posts](link-tasks-to-notes-and-posts/story.md) |
| Show what is overdue and due today | [show-overdue-tasks](show-overdue-tasks/story.md) |
| Filter the board | [filter-the-board](filter-the-board/story.md) |
| My tasks on the Overview | [overview-my-tasks-card](overview-my-tasks-card/story.md) |
| Turn reminders on or off in this browser | [turn-on-task-reminders](turn-on-task-reminders/story.md) |
| Get one reminder at 08:00 | [send-the-daily-task-reminder](send-the-daily-task-reminder/story.md) |
| Ask about my tasks | [ask-from-tasks](ask-from-tasks/story.md) |
| Add a task from a chat instruction | [assistant-adds-task](assistant-adds-task/story.md) |
| Change or delete a task from the chat | [assistant-edits-and-deletes-tasks](assistant-edits-and-deletes-tasks/story.md) |
| Add, change or delete a certification from the chat | [assistant-manages-certifications](assistant-manages-certifications/story.md) |
| Add, change or delete experience, projects and tech stack from the chat | [assistant-manages-other-lists](assistant-manages-other-lists/story.md) |
| Change the profile from the chat | [assistant-edits-profile](assistant-edits-profile/story.md) |
| Draft or change a blog post from the chat | [assistant-drafts-blog-posts](assistant-drafts-blog-posts/story.md) |
| Create, change or delete a study note from the chat | [assistant-writes-study-notes](assistant-writes-study-notes/story.md) |
| Add subscriptions to a private list in the admin panel | [add-subscriptions](add-subscriptions/story.md) |
| Change or delete a subscription | [change-and-delete-subscriptions](change-and-delete-subscriptions/story.md) |
| See the monthly total of subscriptions per currency | [subscription-monthly-totals](subscription-monthly-totals/story.md) |
| See each subscription's next renewal and what is coming up soon | [subscription-renewals-coming-up](subscription-renewals-coming-up/story.md) |
| Be told about subscription renewals in the daily notification | [subscription-renewal-reminders](subscription-renewal-reminders/story.md) |
| Add, change or delete a subscription from the chat | [assistant-manages-subscriptions](assistant-manages-subscriptions/story.md) |
| Create, rename and delete subscription tags | [manage-subscription-tags](manage-subscription-tags/story.md) |
| Give a subscription a tag, or remove it | [tag-a-subscription](tag-a-subscription/story.md) |
| Show only one tag's subscriptions | [filter-subscriptions-by-tag](filter-subscriptions-by-tag/story.md) |
| Record the monthly income and its currency | [set-monthly-income](set-monthly-income/story.md) |
| Pie of monthly subscription spend by tag | [subscription-spend-pie](subscription-spend-pie/story.md) |
| Show the Left over slice and the over-budget note on the pie | [subscription-pie-left-over](subscription-pie-left-over/story.md) |
| Reply in the chat to adjust the open proposal | [assistant-chat-follow-ups](assistant-chat-follow-ups/story.md) |
| Ask which entry or section is meant when the assistant is unsure | [assistant-asks-when-unsure](assistant-asks-when-unsure/story.md) |
| Suggest the task fields the owner left out, from recent tasks | [assistant-suggests-task-fields](assistant-suggests-task-fields/story.md) |
| Suggest the wording the owner left out for Experience, Projects and Tech stack entries | [assistant-suggests-list-fields](assistant-suggests-list-fields/story.md) |
| Suggest the wording the owner left out for the profile and blog drafts | [assistant-suggests-profile-and-post-fields](assistant-suggests-profile-and-post-fields/story.md) |
| Suggest the title and text structure the owner left out for study notes, and ask for the facts of a subscription | [assistant-suggests-note-and-subscription-fields](assistant-suggests-note-and-subscription-fields/story.md) |
| Keep a list of credit cards, with cash always listed | [manage-spending-cards](manage-spending-cards/story.md) |
| Record a month's total for each credit card and for cash | [record-monthly-spending](record-monthly-spending/story.md) |
| See one month's whole budget as a pie | [monthly-budget-pie](monthly-budget-pie/story.md) |
| See the year's spending month by month | [yearly-spending-bars](yearly-spending-bars/story.md) |
| Choose how a subscription is paid, by a card or Cash | [set-subscription-payment-method](set-subscription-payment-method/story.md) |
| Take paid subscriptions off the card or Cash amount in the charts | [no-double-count-paid-subscriptions](no-double-count-paid-subscriptions/story.md) |
| Propose the payment of a subscription by the assistant | [assistant-sets-subscription-payment](assistant-sets-subscription-payment/story.md) |
| Group the menu sections under two headings | [group-admin-menu-sections](group-admin-menu-sections/story.md) |
| Choose the phone's bottom bar sections | [choose-phone-bottom-bar](choose-phone-bottom-bar/story.md) |
| Bottom bar falls back safely | [bottom-bar-falls-back-safely](bottom-bar-falls-back-safely/story.md) |
| Record friend repayments | [record-friend-repayments](record-friend-repayments/story.md) |
| Offsets lower the card's month in the charts | [offsets-lower-card-month](offsets-lower-card-month/story.md) |
| Assistant manages subscription tags and a subscription's tag | [assistant-manages-subscription-tags](assistant-manages-subscription-tags/story.md) |
| Assistant manages spending cards and defaults the currency to SGD | [assistant-manages-spending-cards](assistant-manages-spending-cards/story.md) |
| Assistant sets income and records monthly spending | [assistant-records-income-and-spending](assistant-records-income-and-spending/story.md) |
| Assistant records friend repayments | [assistant-manages-friend-repayments](assistant-manages-friend-repayments/story.md) |
| Assistant answers questions about stored Subscriptions data | [assistant-answers-subscription-questions](assistant-answers-subscription-questions/story.md) |
| Require a tag to publish a blog post | [require-tag-to-publish-post](require-tag-to-publish-post/story.md) |
| Filter the blog by tag | [filter-blog-by-tag](filter-blog-by-tag/story.md) |
| Link post tags to the blog filter | [link-post-tags-to-filter](link-post-tags-to-filter/story.md) |
| Add a sub topic under a main topic | [add-note-sub-topics](add-note-sub-topics/story.md) |
| Move a sub topic and keep its course with the main topic | [move-note-sub-topics](move-note-sub-topics/story.md) |
| Delete a main topic with its sub topics | [delete-main-topic-with-sub-topics](delete-main-topic-with-sub-topics/story.md) |
| Assistant adds a note under a named main topic | [assistant-names-main-topic](assistant-names-main-topic/story.md) |
| Shared type, button kinds and status styles in the admin panel | [admin-type-and-status-styles](admin-type-and-status-styles/story.md) |
| Admin top bar, menu and Overview status labels | [admin-shell-and-overview](admin-shell-and-overview/story.md) |
| Create and edit forms in a window in the admin panel | [admin-form-window](admin-form-window/story.md) |
| Task board lanes and due labels in the admin panel | [admin-task-board-look](admin-task-board-look/story.md) |
| Subscriptions order, toolbar and yearly chart in the admin panel | [admin-subscriptions-layout](admin-subscriptions-layout/story.md) |
| Wording table and Knowledge base switch in the admin panel | [admin-wording-and-knowledge-base](admin-wording-and-knowledge-base/story.md) |
| Values in everyday wording are understood and marked | [assistant-works-out-values-from-wording](assistant-works-out-values-from-wording/story.md) |
| A loosely named entry is found and shown in full | [assistant-finds-loosely-named-entries](assistant-finds-loosely-named-entries/story.md) |
| A whole experience entry is drafted from rough points | [assistant-drafts-experience-from-points](assistant-drafts-experience-from-points/story.md) |
| The other written entries are drafted from points | [assistant-drafts-entries-from-points](assistant-drafts-entries-from-points/story.md) |
| Keep talking about what was just approved | [assistant-follows-up-after-approve](assistant-follows-up-after-approve/story.md) |
| Move or finish a task and ask about tasks | [assistant-moves-and-answers-tasks](assistant-moves-and-answers-tasks/story.md) |
