# Page: the reader (`/`)

Only page of the app. Colours, type and shared parts come from [`MASTER.md`](../MASTER.md). This file adds the layout and the states.

## Order

The same at every width: title, recipe, outcome, servings, needs a look, ingredients, left out, log.

## Layout

| Window | What changes |
|---|---|
| **320px** | One column, 288px of content. Examples wrap. "Read recipe" is full width. The two options stack |
| **375px** | The same, with 343px. After a read, the outcome is at the top of the screen |
| **768px** | One column, 46rem at most, centred. The options sit side by side. Rows get their fourth column |
| **1024px** | Recipe on the left, result on the right. The recipe stays in view while the result scrolls, if the window is at least 48rem high |
| **1440px** | The same, 78rem at most. More width goes to the margins |

### Ingredient row

One list and one grid, not a table. Scaling adds no column.

| Width of the result | Columns |
|---|---|
| under 15rem (very large text) | letter, then everything else stacked |
| base | letter, amount, name. Check, alternative and quote go below, across both |
| 30rem and up | letter, amount (right-aligned), name with alternative and quote, check. A caption line appears above |

- The amount leads: 1.25rem, bold. When scaled, the scaled amount takes its place in blue, with "was 2 lb" below.
- "not given" and "not scaled" are words, never a dash. A tiny amount is "under 1/8", never 0.
- An entry that needs a look keeps its place, with a dashed "?" and a link to the details.

### Log

One entry per try, never a table: what was asked, what the AI was told word for word, what failed in plain words, then time, cost and tokens on a line that wraps.

## States

| State | What the page shows |
|---|---|
| Empty | One muted sentence about what you get. No picture |
| Nothing pasted | "Paste a recipe first." under the box, which gets focus |
| Over 4,000 characters | The length and the limit under the box. Nothing is cut and nothing is sent |
| Busy | What happens, "Usually 5 to 20 seconds", a moving line and the seconds. After 20 s: "Still working." An earlier result stays below, labelled as earlier |
| Request error | Red box under the button, with the server's message and "Try again". The recipe and the earlier result stay |
| Outcome | Counts that add up, then model, calls, time and cost. "On the first try" only if there was one try |
| Planted error | "Test mode" under the outcome, so the AI is not blamed |
| Recipe read | The box becomes the marked copy, with "Edit this recipe" and "Paste another recipe" |
| Text changed since | The box is open, a line says that the result is for the earlier text, and row letters are not links |
| Servings known | "Serves 4" or "Makes about 12 pancakes", the quote, "Scale to". No box, because nothing is asked |
| Servings are a range | Blue box, radio choices, none chosen. More than 6 choices become a number field |
| Servings not given | Blue box with an empty field. "Scale to" appears after the answer |
| Servings not confirmed | The same, but it says that the AI's answer did not pass. Never "the recipe doesn't say" |
| Fixed on a retry | "Fixed on try 2", and a line with what failed before |
| Name not in the quote | "Passed, check the name", and why |
| Needs a look | Red box above the ingredients: why it stopped, what was wrong, the quote, the last answer as fields, what to do |
| Nothing could be read | "We could not read this recipe." and the reason. No servings, no ingredient list |

A new read starts with empty servings. The servings of one recipe must never carry over to the next.

## Left out on purpose

An entrance animation, a theme switch, print styles, a servings bar that stays in view, shortening long recipes, and editing the "needs a look" entries on the page.
