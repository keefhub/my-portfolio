# Tokens

Every colour, size and state is a token. Components read tokens and never hold raw values. Dark mode overrides the same tokens under one selector; components never carry their own dark rules.

## Colour roles

In an existing repo, map the repo's own colours onto these roles and keep them. Add only the roles it lacks (usually the three status colours). In a new repo, use the defaults below: a warm, quiet palette that keeps colour for meaning.

| Role | Token | Light | Dark | Used for |
| --- | --- | --- | --- | --- |
| Page | `--background` | `#faf8f6` | `#0f0f1a` | page behind everything |
| Page, alternate | `--background-alt` | `#f3efeb` | `#151528` | lane tints, strips |
| Card | `--surface` | `#ffffff` | `#1a1a2e` | cards, windows |
| Field | `--surface-alt` | `#f9f7f5` | `#1f1f35` | inputs, secondary buttons |
| Raised | `--surface-elevated` | `#ffffff` | `#222240` | menus, popovers |
| Ink | `--foreground` | `#2d2d2d` | `#e4e4ec` | body text, primary button fill |
| Ink, soft | `--foreground-soft` | `#4a4a4a` | `#c8c8d4` | secondary text |
| Muted | `--muted` | `#6b6b6b` | `#9e9eb0` | meta lines, help, quiet buttons |
| Muted, soft | `--muted-soft` | `#9a9a9a` | `#707088` | placeholders, disabled (never for text that must be read) |
| Marker | `--accent-primary` | `#7eb8da` | `#6498c7` | chosen marker, focus ring, Medium priority dot. Never as a fill behind white text: it fails contrast |
| Border | `--border` | `rgba(0,0,0,.06)` | `rgba(255,255,255,.06)` | quiet dividers, add-row dash |
| Border, strong | `--border-strong` | `rgba(0,0,0,.10)` | `rgba(255,255,255,.10)` | cards, fields |
| Danger | `--status-danger` | `#b42318` | `#ff9b92` | Overdue, failed, every error, Urgent |
| Warning | `--status-warning` | `#b54708` | `#fdb022` | Due today, due soon, coming up, High |
| Success | `--status-success` | `#067647` | `#75e0a7` | In progress, active |
| Tag 1–8 | `--tag-1` … `--tag-8` | pastel set | deep set | user-chosen tag colours (with the tag's name always shown) |

Shadows: `--shadow-sm` (`0 1px 2px` at 4% / 20%), `--shadow-md` (`0 4px 16px` at 6% / 30%), `--shadow-lg` (`0 12px 40px` at 8% / 40%). A card has no shadow at rest; it gains `--shadow-md` on hover only.

Measured contrast of the defaults (WCAG ratio; every pair passes 4.5 : 1):

| Text | on card, light | on page, light | on lane tint, light | on card, dark | on page, dark | on lane tint, dark |
| --- | --- | --- | --- | --- | --- | --- |
| danger | 6.57 | 6.21 | 5.75 | 8.41 | 9.38 | 8.85 |
| warning | 5.43 | 5.12 | 4.74 | 9.27 | 10.34 | 9.75 |
| success | 5.69 | 5.37 | 4.97 | 10.54 | 11.76 | 11.09 |
| muted | 5.33 | 5.03 | 4.66 | 6.47 | 7.22 | 6.81 |
| error text on its 8% tint | 5.75 | | | 7.33 | | |

**The status colours are the only new colours this system needs.** Each reaches 4.5 : 1 or more on `--surface` and `--background` in its theme. If you change the surface colours, recheck all three and darken (light theme) or lighten (dark theme) until they pass.

**Primary buttons are ink** (`--foreground` fill, `--background` text), not the accent, because white on a light accent fails contrast. If a brand needs coloured buttons, pick an accent dark enough for 4.5 : 1 with white text first.

## Type scale

System sans by default (`ui-sans-serif, system-ui, sans-serif`). An existing repo keeps its font.

| Use | Size | Weight | Extra |
| --- | --- | --- | --- |
| Page title (`h2`, one per screen) | 26 px / 1.625 rem | 650 | letter-spacing −0.022em, `text-wrap: balance` |
| Card or window title (`h3`) | 17 px / 1.0625 rem | 600 | letter-spacing −0.012em |
| Area title (`h4`) | 15 px / 0.9375 rem | 600 | |
| Status label | 13–15 px | 700 | status colour and icon |
| Field label | 15 px | 500 | |
| Field input | 16 px | 400 | 16 px stops phones zooming on focus |
| Body | 16 px | 400 | line-height 1.55, `text-wrap: pretty` |
| Meta, counts | 13–14 px | 400 | `font-variant-numeric: tabular-nums` |
| Money figures | 17–26 px | 650 | tabular numbers |

## Weight ladder

Weight carries meaning, so keep to this ladder:

| Weight | Only for |
| --- | --- |
| 700 | status labels and their count pills. Nothing else |
| 650 | page titles, money figures (totals, prices) |
| 600 | card, area and window titles, column names, error messages, primary button text |
| 500 | button text, field labels |
| 400 | body, item titles in lists, meta lines, notes |

## Shape and spacing

- Radius: `--radius-md` 0.5 rem for fields and buttons; cards and windows 14 px; pills 999 px.
- Touch target: every control at least 44 × 44 px.
- Spacing steps: 4, 8, 12, 16, 24, 32 px. Stack gap inside a card 12–16 px; between page areas 24–32 px.
- Window widths: 36 rem (short forms), 62 rem (long forms, notes, list entries). Bottom sheet below 640 px, 92 dvh tall at most.
- Top bar: 64 px tall, sticky, frosted (`backdrop-filter: blur(16px)` over a translucent surface).

## Interaction layer

Defined once, at zero specificity (`:where(...)`), scoped to the app shell, so any component rule still wins:

- **Hover:** a 6% ink wash laid over whatever fill the control has (`background-image: linear-gradient(color-mix(in srgb, var(--foreground) 6%, transparent), …)`), so it works on every button kind without per-kind rules.
- **Press:** `transform: translateY(1px)`.
- **Focus:** `outline: 2px solid var(--accent-primary); outline-offset: 2px` on `:focus-visible` only.
- **Disabled:** no hover or press; `cursor: not-allowed`; text stays readable.

Colours switch instantly with the theme. Do not transition `color` or `background-color` on the app shell: tests and screenshots that read colour just after a toggle would see a half-way value, and fades read as lag.

Respect `prefers-reduced-motion`: cut animation and transition durations to near zero.

## Where the tokens live

- One global stylesheet holds both theme blocks and the interaction layer (`templates/tokens.css`).
- If the app shares a stylesheet with a public site, scope the app's tokens to the app root (the reference used `html:has([data-admin-root])`) so the public site is untouched.
- Tailwind: expose tokens through the theme (`@theme inline { --color-background: var(--background); … }`) and style with them; never use `dark:` variants.
