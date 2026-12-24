# How the right answers were decided

The answers in `gold/` were decided from the recipe text before the recipe reader was run, so they are not its output with the mistakes taken out. Where a phrase can be read in more than one way, these rules decide.

| Case | Rule | Example |
|---|---|---|
| Package with a size | The package is the unit. The size is a note. | `1 (15 oz) can kidney beans` is 1 can |
| Vague container with an exact measure | Use the exact measure. | `half a box of spaghetti (8oz)` is 8 oz |
| Counted things | Unit is null. | `2 eggs` is 2, null |
| A pinch | One pinch. | `pinch of salt` is 1 pinch |
| No quantity | Amount and unit are null. | `salt to taste`, `parmesan?? lots` |
| A second quantity or a substitute | It is the alternative. | `(2 if you like it hot)`, `or 1 1/2 tsp jarred` |
| A warning | It is not an alternative. | `(NOT soda)` |
| Two parts of one food | One ingredient. | `zest of 1 lemon plus the juice` is 1 lemon |
| Food the author removed | It is not an ingredient. | `heavy cream but i cut it` |
| Number of items made | It is a yield. The number of people stays null. | `Makes about 12 pancakes` |
| Nothing about servings | Everything is null. | recipe 3 |

## How answers are compared

- Entries are paired by quoted text first, then by name. An entry that is missing, extra or on the needs-a-look list is not right, and has its own column in the summary.
- Names ignore case and a plural s. `also` lists other names that are just as right.
- Amounts must be equal. Units must be equal after `lbs` becomes `lb`.
- An alternative must have the right amount and unit. Its wording may differ.
- Quotes may be a little longer or shorter than the gold quote, because "about half a box" and "half a box" are both exact quotes. The checker has already made sure that the quote is in the recipe.
- Notes are not scored. They are free text. Neither is "about" in the servings.
- In the summary, `wrong`, `missing` and `extra` count ingredients. `unresolved` counts the whole needs-a-look list, with servings, so it can overlap with `missing` and `servings`. `result` is the verdict: `ok` only when everything is right and nothing is left over.
