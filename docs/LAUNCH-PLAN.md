# 10,000 users in 4 weeks, with one engineer

**The bet:** people come back if the ingredients are right, and if the app says so when it isn't sure. Everything that doesn't serve that waits.

## What ships, in order

| Week | Ships | Done when |
|---|---|---|
| 1 | The current flow, hosted. Sign-in by email link, a database, a limit per user, error alerts, a Console spend limit. | 20 people I know use it without me in the room |
| 2 | Fixing a "needs a look" entry on the page. Every fix is saved as a new test case. Eval grows from 3 recipes to 100 and runs before each prompt change. | 200 users, and a bad prompt change is blocked by the eval |
| 3 | Saved results for repeated recipes, a queue for busy moments, a load test at 5 times the expected peak, an off switch for AI calls. | 1,000 users, and the load test passes |
| 4 | Opening in steps: 2,500, 5,000, then 10,000. No new features. | Each step holds for a day before the next |

Fixing entries comes second because it does two jobs. It rescues the user, and it tells me where the AI is wrong.

## What I cut

- Photos and links to recipes. Text first, because it is the cheapest way to learn whether the reading is good.
- Unit conversion, meal plans, shopping lists, sharing.
- Native apps. The page works on a phone.
- Passwords, teams and an admin panel. I'll use the database directly.

If I fall behind, saved results go first, then the 5,000 step. The spend limits, the eval and the off switch stay.

## How I know it's working

| Question | Number | Goal | If it misses |
|---|---|---|---|
| Is it right? | Recipes the user had to correct | under 5% | Stop the rollout, add the cases to the eval |
| Does it know when it's unsure? | Recipes with a "needs a look" entry | under 10% | Look at which rule fires most |
| Do people come back? | Users who read a second recipe within 7 days | over 30% | Talk to 5 who didn't |
| Is it fast? | Time for 95% of recipes | under 15 s | Show results as they pass |
| Can we afford it? | Cost per recipe, and today's spend against the limit | under $0.02 | Move easy recipes to Haiku, once the larger eval says which ones are safe |

The goals are starting guesses. I'll reset them after week 1 with real numbers.

**Budget:** 10,000 users reading 4 recipes a month at $0.01 is about $400 a month in AI calls. I'd set the Console limit at $1,000 and an alert at half of it.

## Biggest risks

- **I'm the only engineer.** Nothing is released on a Friday. The off switch and the restore steps are written down, so someone else can use them.
- **The AI account's rate limit is too low.** I already hit it by running ten evals at once. I'd ask for a higher limit in week 1, and the queue in week 3 smooths out the peaks.
- **The AI service goes down.** Pasted recipes are saved and read later, and the page says so.
- **Real recipes are messier than the test ones.** That is what week 2 is for.

## Your weekly update

Every Friday, one page, always in this order:

1. On track, at risk or late, in one sentence.
2. The five numbers above, next to last week's.
3. What shipped, with a link to try it.
4. What went wrong and what I changed.
5. What ships next week.
6. Decisions I need from you, with my recommendation.

If a number goes badly wrong or a date moves, you hear it that day and not on Friday.
