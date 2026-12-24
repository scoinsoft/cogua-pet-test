# Recipe reader: design system

> When you build or change a page, read `pages/<page>.md` first. Its rules override this file. If there is no page file, use this one.

Generated with UI UX Pro Max 2.15.0 on 23 December 2026, then edited by hand. The generator's query was `document scanner minimal accessible` (variance 3, motion 2, density 5). **Do not run it again with `--force`:** that would replace the decisions below.

Token values live in [`src/app/globals.css`](../../src/app/globals.css). This file says what they are for. If you change one, change both and check the contrast again.

## The idea: a marked-up recipe

The product reads a recipe and proves where each value came from. So the recipe itself stays on the page, and the words behind each ingredient are marked in it, like a proofreader's page.

1. **Proof next to the claim.** Every ingredient shows the exact words it came from. Never behind a hover, a tooltip or a click.
2. **Say only what is true.** "Passed", never "correct" or "verified": the checker cannot catch everything. No confidence scores. No invented progress.
3. **A gap is better than a guess.** An unknown amount is a dashed "?". Unknown servings are an empty box.
4. **Quiet until something needs a person.** Filled boxes are only for the servings question, "Needs a look" and errors.

## Colour

One job each. Do not use a colour for anything else.

| Job | Tokens |
|---|---|
| **Yellow:** these words were found in the recipe | `--mark` `--on-mark` `--mark-line`, and `--mark-active` `--on-mark-active` for the chosen one |
| **Blue:** servings, and every number scaled by them | `--ask` `--ask-bg` `--ask-line` |
| **Red:** needs a look, a failed try, an error | `--look` `--look-bg` `--look-line` |
| **Green:** the tick of a passed check, nothing else | `--ok` |
| **Ink:** buttons, selected chips, links, focus, the waiting line | `--primary` `--primary-hover` `--on-primary` `--focus` |
| **Neutral:** page, sheet, dividers, control edges, the track of the waiting line, the dashed gap | `--bg` `--surface` `--sunken` `--text` `--muted` `--line` `--control-line` |

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#F3F5F6` | `#121416` |
| `--surface` | `#FFFFFF` | `#1B1E21` |
| `--sunken` | `#E8EBED` | `#25292D` |
| `--text` | `#16191C` | `#ECEEF0` |
| `--muted` | `#535A61` | `#A9B0B8` |
| `--line` | `#D5DADE` | `#363C42` |
| `--control-line` | `#737B83` | `#818A93` |
| `--primary` | `#16191C` | `#ECEEF0` |
| `--primary-hover` | `#343A40` | `#C9CED3` |
| `--on-primary` | `#FFFFFF` | `#16191C` |
| `--mark` | `#FFE970` | `#57490A` |
| `--on-mark` | `#16191C` | `#FFF3BF` |
| `--mark-line` | `#8A6D00` | `#CDAF33` |
| `--mark-active` | `#FFD000` | `#FFDE4D` |
| `--on-mark-active` | `#16191C` | `#16191C` |
| `--ask` | `#134E86` | `#A6CFF5` |
| `--ask-bg` | `#E6F0FA` | `#152A3E` |
| `--ask-line` | `#3B78B3` | `#5F97CB` |
| `--look` | `#A3201A` | `#FFB3A9` |
| `--look-bg` | `#FDECEA` | `#3B1C1A` |
| `--look-line` | `#C8463C` | `#D9695D` |
| `--ok` | `#25663D` | `#8CCB9F` |

### Contrast

Text needs 4.5:1. Borders that show a control, and the focus ring, need 3:1. These are the tightest pairs in use:

| Pair | Needs | Light | Dark |
|---|---|---|---|
| `--muted` on `--sunken` | 4.5 | 5.84 | 6.69 |
| `--muted` on `--look-bg` | 4.5 | 6.12 | 7.01 |
| `--muted` on `--bg` | 4.5 | 6.39 | 8.43 |
| `--look` on `--look-bg` | 4.5 | 6.61 | 8.98 |
| `--look` on `--bg` | 4.5 | 6.91 | 10.79 |
| `--look` on `--mark` | 3 | 6.17 | 5.19 |
| `--ask` on `--ask-bg` | 4.5 | 7.40 | 8.98 |
| `--ok` on `--bg` | 4.5 | 6.30 | 9.81 |
| `--on-mark` on `--mark` | 4.5 | 14.41 | 7.97 |
| `--on-mark-active` on `--mark-active` | 4.5 | 12.00 | 13.28 |
| `--on-primary` on `--primary-hover` | 4.5 | 11.51 | 11.14 |
| `--control-line` on `--surface` | 3 | 4.29 | 4.78 |
| `--control-line` on `--bg` | 3 | 3.93 | 5.27 |
| `--control-line` on `--ask-bg` | 3 | 3.72 | 4.18 |
| `--control-line` on `--look-bg` | 3 | 3.76 | 4.38 |
| `--control-line` on `--sunken` | 3 | 3.59 | 4.18 |
| `--mark-line` on `--mark` | 3 | 4.02 | 4.14 |
| `--ask-line` on `--ask-bg` | 3 | 4.03 | 4.73 |
| `--ask-line` on `--surface` | 3 | 4.64 | 5.40 |
| `--look-line` on `--look-bg` | 3 | 4.18 | 4.48 |
| `--look-line` on `--surface` | 3 | 4.78 | 4.89 |
| `--focus` on `--ask-bg` | 3 | 15.30 | 12.60 |
| `--focus` on `--look-bg` | 3 | 15.43 | 13.21 |
| `--focus` on `--mark` | 3 | 14.41 | 7.64 |

Rules that follow from the numbers:

- `--line` is only for dividers and decoration. It is too faint to show where a control is. Controls use `--control-line`.
- Only `--on-mark` goes on yellow. Muted text and `--control-line` do not have enough contrast there.
- On the active yellow, text, icon, underline and border are all `--on-mark-active`.
- Colour is never the only sign. Every state also has a word, and most have an icon.

Both themes follow the system. There is no switch.

## Type

Two voices, so it is always clear who is speaking.

| Voice | Font | Used for |
|---|---|---|
| Ours | Source Sans 3 (`--ui`) | Everything we say and every value we show |
| The recipe's | Source Serif 4 (`--recipe`) | Words that are in the pasted recipe, and nothing else |

If the AI quotes words that are not in the recipe, they stay in Source Sans, after "The AI quoted:". Headings are never serif.

Both load through `next/font/google` in `layout.tsx`: one variable file each, served from our own domain. The first build needs internet access to download them.

| Size | Value | For |
|---|---|---|
| `--h1` | 1.5 to 1.875rem, fluid | Page title |
| `--h2` | 1.25rem, 600 | Section titles, and amounts (700) |
| `1.125rem` | line height 1.8 | The recipe |
| `--body` | 1.0625rem | Text |
| `1rem` | line height 1.6 | Quotes in rows |
| `--small` | 0.875rem | Labels, details. Nothing is smaller |

Sizes are in rem, so the browser's text size setting works. Form fields are never under 16px, or iOS zooms the page. No capitals for labels, no extra letter spacing, no monospace.

## Space and shape

- Space: `--s1` to `--s7` are 0.25, 0.5, 0.75, 1, 1.5, 2 and 3rem. Between sections `--s6`, inside a box `--s4`.
- Corners: 0 for the recipe sheet and the state boxes, `--radius` (4px) for controls, `--radius-mark` (2px) for marks and letters.
- Lines are 1px. 2px only for an invalid field, the empty servings field and the dashed gap. No shadows. No box inside a box.

## Touch, focus, motion

- Buttons, chips, fields and disclosure lines are at least `--target` (2.75rem, 44px) high and wide, with 0.5rem between them. This is for wet hands in a kitchen. WCAG 2.2 AA asks for 24px. The marks inside the recipe text are the exception: a bigger area would cover the lines above and below.
- Focus is a 3px ink ring with a 2px gap, on everything. The gap is needed, because the ring has the same colour as the main button.
- 120ms for hover and pressed. One loop, the waiting line. All motion sits inside `prefers-reduced-motion: no-preference`.
- In forced colours, a selected chip gets a thick system border, because its fill disappears.

## Responsive

- Start from the narrow layout and add to it. One DOM order, one copy of everything. Never a second version for phones.
- Parts follow the width of their own box (`@container`). Only the page frame follows the window (`@media`).
- The page never scrolls sideways, from 320px up and at 400% zoom. There are no scrolling tables: rows and log entries stack.
- Grid children get `min-width: 0`. Long words wrap (`overflow-wrap: anywhere`).

| Window | Page frame |
|---|---|
| under 40rem | One column, 1rem padding |
| 40rem | One column, up to 46rem wide |
| 64rem | Two columns (5 to 7), up to 78rem wide |

## Components

Shared parts are in [`src/app/components/ui.tsx`](../../src/app/components/ui.tsx) and `ui.module.css`.

| Part | Rule |
|---|---|
| **Letter** | A small boxed letter ties marked words to a row. Letters, not numbers, because a number beside "2 lbs" reads as an amount. It follows the order of the rows. It is a link while its partner is on the page, plain text when not |
| **Mark** | Yellow with an underline, then the letter. Words shared by two ingredients get one mark and two letters. An entry that needs a look keeps its mark, with a red underline and a warning icon |
| **Quote** | Yellow if it is marked in the recipe. Recipe typeface without yellow if it is there but could not be placed. Plain if it is not there |
| **Main button** | One per screen. While it works it stays focusable (`aria-disabled`, not `disabled`), keeps full contrast and changes its label |
| **Chip** | Selected is an ink fill, plus a tick for examples. A choice between servings is a radio group |
| **Field** | Visible label, no placeholder. Numbers use `inputmode="decimal"` and accept a decimal comma. The error is text under the field, linked with `aria-describedby` |
| **State box** | Blue for the servings question, red for "Needs a look" and errors |
| **Icon** | Tick and warning, drawn inline, always beside a word and hidden from screen readers |

## Screen readers

- Two live regions, always on the page. `role="status"` for the wait, the outcome and scaling. `role="alert"` for request errors, with only the message in it.
- When a result arrives, focus moves to the outcome, but only if the user has not gone elsewhere. Otherwise the outcome is announced. Never both.
- Moving focus by a letter lands on the partner letter. From a mark, Enter goes to the row in the ingredient list.
- When a pressed button goes away, focus moves to what replaced it, never to nothing.

## Words

Short, plain, no blame. Say what happened, then what to do. Name a thing the same way everywhere: "needs a look", "try", "servings". When an error was planted for a test, say so next to the outcome.

## Do not

- No landing page parts: hero, slogan, testimonials.
- No cream background, terracotta, serif headings or food pictures. That is the default look for recipes, and this is a tool.
- No gradients, shadows, pills, coloured side stripes, sparkle or robot icons.
- No skeleton rows while waiting: the number of ingredients is not known yet.
- No raw JSON on the page.

## Where this comes from

| Source | What we took |
|---|---|
| UI UX Pro Max, style "Minimalism & Swiss Style" | Grid, one quiet accent, no shadows |
| UI UX Pro Max, colours "Scanner & Document Manager" | Cool grey page with a white sheet. Not its blue accent |
| UI UX Pro Max, fonts "Corporate Trust" and "Minimalist Monochrome Editorial" | Source Sans 3 from one, Source Serif 4 from the other |
| UI UX Pro Max, UX rules | Colour is not the only sign, touch size, mobile first, table as cards, keep input after an error |
| [Bon Appétit](https://www.bonappetit.com/recipe/bas-best-bolognese), [BBC Good Food](https://www.bbcgoodfood.com/recipes/easy-pancakes) | Amount first, then name, with notes under it |
| [Mindee](https://docs.mindee.com/v1/workflows/workflows-ui-tour/review-interface), [Box](https://support.box.com/hc/en-us/articles/52518683878419-Citations-and-bounding-boxes-for-Box-Preview) | Links both ways between a value and its source |
| [NN/g on explaining AI](https://www.nngroup.com/articles/explainable-ai/), [on mobile tables](https://www.nngroup.com/articles/mobile-tables/), [on progress](https://www.nngroup.com/articles/progress-indicators/) | Evidence beside the claim, no wide tables, honest waiting text |
| [WCAG 2.2](https://www.w3.org/TR/WCAG22/) | Contrast, reflow at 320px, target size, status messages |

The generator's own picks for "recipe" were a hero page, claymorphism, testimonials and terracotta on cream. They were rejected because this is a tool, not a marketing page. The yellow, blue, red and green are our own values.

## Before you ship a change

- [ ] 320, 375, 768, 1024 and 1440px, light and dark: nothing scrolls sideways
- [ ] Every control is 44px or more, except marks inside the recipe text
- [ ] Keyboard only: read, follow a letter and come back, scale, open the log
- [ ] New colour pairs are measured
- [ ] No colour has a second job
- [ ] Nothing says more than the checker knows
