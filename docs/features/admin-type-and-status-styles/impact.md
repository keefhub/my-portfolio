# Shared Type, Button Kinds And Status Styles In The Admin Panel — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-20.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/app/components/admin/controls.module.css` | add | `git ls-files` shows it absent | `formParts.tsx`, `StatusLabel.tsx` only (B6) | the one home of the error and status looks |
| `src/app/components/admin/StatusLabel.tsx` | add | `git ls-files` shows it absent | `PublishButton.tsx` | the status label with its table |
| `src/app/globals.css` | change | opened; the two admin blocks are at lines 94 and 129 | every admin screen; no public rule | three status tokens, type scale, interaction layer |
| `src/app/components/admin/formParts.tsx` | change | opened; `buttonStyle`, `errorStyle`, `Notice`, `FieldError` live here | importers of `buttonStyle` (unchanged object), every user of `errorStyle` (Step 2) | button kinds, `ErrorMessage` |
| `src/app/components/admin/AdminPanel.tsx` | change | opened; owner `<section data-admin-root>` at line 208, sign-in `main` at 338 | owner shell only; sign-in card untouched | `data-admin-shell`, theme control quiet |
| `src/app/components/admin/PublishButton.tsx` | change | opened | `AdminPanel.tsx` | primary kind, error message, then status label |
| `panel.module.css`, `taskBoard.module.css`, `subscriptions.module.css`, `notes.module.css`, `entryList.module.css`, `imagePicker.module.css`, `postEditor.module.css`, `searchBar.module.css` (all `src/app/components/admin/`) | change | opened the class definitions (`.alert`, `.pickerNote`, `.tagAlert` … `.fieldAlert`, `.tagChoiceAlert`, `.linkError`, `.error`) | the components that use each class | heading rules in Step 1; old error classes removed in Step 2 |
| `PanelNav.tsx` | read-only | `PanelNav.tsx:37` renders an `h2` per menu group inside `nav[aria-label="Admin sections"]` | none | its group `h2`s keep 13px / 600 through `.menuGroupHeading`; E2E-01 counts only `h2` outside a `nav`, E2E-19 guards the size |
| `SaveIndicator.tsx`, `Overview.tsx`, `MyTasksCard.tsx`, `TaskBoard.tsx`, `ListEditor.tsx` (same folder) | change | `grep "<h[1-6]"`: page titles are `h2` in Overview, TaskBoard, SubscriptionsSection and `EditorHeading` | Experience, Projects, Certifications, Tech stack, Blog posts, Knowledge base through `EditorHeading` | page and card title rules; alerts in Step 2 |
| `BlogPostsEditor`, `BoardConfirms`, `BottomBarPicker`, `CertificationsEditor`, `HistoryPanel`, `ImageLibrary`, `PostBodyField`, `PostBodyVisual`, `PostImagePicker`, `PostPreview`, `ProfileEditor`, `ReminderToggle`, `SearchBar`, `SubscriptionEntry`, `SubscriptionTagChoice`, `TagManager`, `TagParts`, `TaskChecklist`, `TaskForm`, `TaskLinks`, `TaskNotes`, `TaskTagsEditor`, `TaskTime`, `TechStackEditor` (`.tsx`, same folder) | change | `grep 'role="alert"'` lists each | their own screens only | each renders its alert through `ErrorMessage` |
| `e2e/admin-type-and-status-styles.spec.ts` | add | free | none | this feature's rows |
| `e2e/owner-uploads-images`, `owner-manages-certifications`, `owner-manages-experience`, `owner-manages-tech-stack`, `owner-manages-projects`, `owner-manages-blog-posts`, `owner-edits-profile` (`.spec.ts`) | change | `grep accent-secondary-ink e2e` finds the alert colour assertion in each | that assertion only (D12) | the story replaces that look |
| `e2e/hosting-and-backend-migration-acceptance.spec.ts` | change | opened `E2E-ACC-37` (line 2276): alert colour (2348) and "a button is not --surface-alt" (2349) | the theme paint check | theme control becomes quiet (Step 1); alert colour changes (Step 8) |
| `e2e/blog-featured-and-readable-posts.spec.ts`, `e2e/golden-pothos-site-frame.spec.ts` | don't-touch | their `accent-secondary-ink` matches are palette and docs checks, not admin alerts | none | not an admin alert assertion |
| `e2e/admin-panel-redesign-design.spec.ts` | read-only | opened; B4–B8, B14 already run | none | boundaries stay green |
| `src/app/page.tsx`, `src/app/blog/**`, `src/lib/server/**`, `supabase/**`, `package.json`, `src/app/api/**` | don't-touch | intent §3 and the design | none | public, server and data files are out of scope |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| Status tokens and type scale in `globals.css` | The public site, blog and sign-in card do not change | 3 | Tokens sit in selectors containing `[data-admin-root]`; the scale sits under `[data-admin-shell]`, set only on the owner `<section>`; E2E-11, E2E-12 and design B5 run it |
| `buttonStyle` becomes `BUTTON_KINDS.secondary` | Importing files render as before | 3 | Same object; no importer edited |
| Alerts move to `ErrorMessage` | No message loses its words, role or id | 3 | Same `<p role="alert">` with `id`; older specs locate by role and text; D12 lists the only assertions amended |
| Theme switch | A colour is never read half-way | 3 | No transition on `color` or `background-color`; E2E-07 reads at once and 500 ms later |

**Risks**: an older spec locating a heading by its size or a button by its fill (`cms-panel-shell.spec.ts`, `hosting-and-backend-migration-acceptance.spec.ts`), carried by the Verify lines of Steps 1 and 2; a red whose contrast falls under 4.5 : 1 on the tint, carried by E2E-05 to E2E-08 and D3.
**Before merge**: E2E-01 to E2E-12 and the design spec; `npm run build` for the server and client boundary.
