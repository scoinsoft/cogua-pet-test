# 10,000 users in 4 weeks, with one engineer

**The bet:** people come back if the ingredients are right, and if the app says so when it isn't sure. Everything that doesn't serve that waits.

## What ships, in order

Each week has three lines of work: what the user sees, how good the reading is, and what keeps the service running. They touch different parts of the code, so they move at the same time.

| Week | For the user | For the reading | For running it | Done when |
|---|---|---|---|---|
| 1 | The current flow, hosted. Sign-in by email link. Every recipe you read is kept in your history. A privacy page, and a button that deletes your data. | A "this is wrong" and a "something is missing" button on every result. Eval grows from 3 recipes to 40. Common units that are missing today are added, and every unknown unit is counted. | A database, holding the limit per user and the daily budget. A Console spend limit. Error alerts. Tests, build and eval on every change. A staging copy. Logs that no longer quote the recipe. A page with the numbers below. | 20 people I know use it without me in the room, and the numbers come from real use |
| 2 | Fixing a "needs a look" entry on the page, and correcting any other entry. Switching between US and metric units. Copy and print. | Every fix is saved as a new test case. Eval grows to 150, with recipes written to attack it. A new rule warns when an amount in the recipe is in no entry. When two readings are both in the text, the page shows both. A unit we don't know is shown in the recipe's own word, with a "check the unit" mark. | The eval runs before each prompt change and blocks a bad one. It also runs every night, to catch a change in the model. Backups, with one restore tried. Fixing in batches: the worker server, the admin list and the review page, described below. A "suggested units" list on the admin page, if the counts from week 1 call for it. | 200 users, a bad prompt change is blocked by the eval, the restore worked, and a batch of 25 comes back with proposals in under 10 minutes |
| 3 | Pasting a link to a recipe. Sharing a result by link. A waiting list with invites. A pass over phone layout, keyboard use and screen readers. A help page. | Eval grows to 300. A trial of Haiku for the first try and Sonnet for the retries, on the eval first and then on one user in ten. | Saved results for repeated recipes. A queue for busy moments. A load test at 5 times the expected peak. An off switch for AI calls, and one for each new feature. A security check of sign-in, limits, link reading and the review page. A status page. Review by group, so one decision covers every entry that failed the same way. | 1,000 users, the load test passes, and the off switch was used once on staging |
| 4 | Opening in steps: 2,500, 5,000, then 10,000. No new features, only fixes. | Reading the corrections and the review queue every day and adding them to the eval. | Watching the numbers. Written steps for each alert. | Each step holds for a day before the next |

Fixing entries comes second because it does two jobs. It rescues the user, and it tells me where the AI is wrong.

Three items answer gaps the checker has today:

- **A missed ingredient.** The checker sees only what the AI returned. The new rule looks for amounts in the recipe that no entry quotes, and the "something is missing" button catches the rest.
- **Two true readings.** "Half a box of spaghetti (8oz)" supports both. The page shows both and the user picks.
- **Numbers nobody measures.** The goals below mean nothing until week 1 counts them.

Links and the Haiku trial have a condition. Links ship only if fewer than 5% of recipes needed a correction in week 2. Haiku goes to users only if it matches Sonnet on the 300 recipes.

## Fixing "needs a look" in batches

Today an entry that fails the checker three times stops there. From week 2 those entries are collected, and an admin or developer sends them to an AI agent in batches. The agent is the Claude Code CLI, signed in on a server of its own, so this work runs on a Claude Code plan and not on the API account that reads recipes.

**Why a plan: to keep the cost down.** On the API, fixing would cost up to about $120 a month at 10,000 users. A plan has a fixed price. I'd start on the Pro plan at $20 a month.

**When Pro is not enough, we upgrade the plan.** If batches stop on the plan's limit more than once a week, I upgrade to the next Claude Code plan up, and again later if needed. The upgrade is a change of subscription only: the worker, the admin page and the review stay as they are. I'd tell you in the weekly update before each upgrade, with the new monthly price.

Sending batches by hand is part of the same choice: nothing runs unless a person asks for it, so the plan's allowance is spent only on entries someone will review.

1. **Entries collect.** Each "needs a look" entry goes on a list with the whole recipe, every answer that failed and the checker's reasons. Nothing runs yet, and the user's page does not wait.
2. **A person sends a batch.** The admin page shows the list. The admin or developer ticks entries by hand, or takes the next 10, 25 or 50, and sends them. One batch runs at a time.
3. **The worker fixes them.** The main server passes the batch to the worker server, where Claude Code works through the entries one at a time. For each it returns a corrected entry and one sentence on why. It can also say that the entry was right and the rule was wrong. It proposes, and applies nothing.
4. **The page shows progress.** A bar counts the entries done out of the batch, and each result appears as it arrives. If the page is closed, the batch goes on and the results are there on return. An entry that fails or runs too long is marked and goes back on the list.
5. **The checker reads each proposal.** The page shows whether it passes, and which rule it still breaks.
6. **A person decides.** For each proposal the page shows the recipe with the quoted words marked, the failed answers and the proposal. The reviewer can:
   - **approve** it as it is,
   - **edit** it and then approve,
   - **send it back** with a note, and it goes into the next batch with that note,
   - **reject** it, and the entry stays on "needs a look".
7. **Only an approved fix is applied.** It updates the recipe in the user's history, with a line that says the entry was corrected. It also becomes a test case in the eval. Each decision is stored with who made it and when.

The worker is closed off. It accepts batches only from the main server. Claude Code runs there with no tools, in an empty folder, and the worker cannot reach the database. It gets text and returns text.

An entry the user has already fixed leaves the list, and their fix stays.

In week 3 the page groups entries that failed the same way, so one batch and one decision can cover the group.

## Growing the list of units

The app keeps one list of units. The AI gets the names with every call, and the checker uses the same list, with the other spellings and the type of each unit. Adding one is a small change today. What is missing is knowing which ones to add.

"Needs a look" alone does not show that. For "3 ears corn" the AI may answer 3 with no unit, because "ear" is not on the list, and that passes. Or it says "ear", is corrected, and passes on the second try. So the app has to count these cases itself.

1. **Week 1: add and count.** I add the common units that are missing, such as ear, envelope, carton, fillet and sheet. From then on the app saves each unknown unit with a count and the ingredient line it came from. It looks at every try, not only the last one, and at entries that passed with no unit where an unlisted word follows the number.
2. **Week 2: show the cook.** When a recipe uses a unit we don't know, the page shows the recipe's own word with a "check the unit" mark. The amount still scales, and no word is lost while the list catches up.
3. **Week 2, if needed: suggest and approve.** The admin page lists the unknown units, most frequent first. For each one the admin adds it as a new unit, adds it as a spelling of a unit we have, or rejects it. I build this only if week 1 keeps finding new ones. A list of units tends to settle quickly, and until then I add them by hand.

Three rules keep the list safe:

- **Every new unit is tested.** It needs a type (weight, volume, count or approximate), its spellings and an example line that becomes a test. It goes live only after the tests and the eval pass, because a careless one weakens the checker: "can" is also a verb, and "clove" is also a spice. Approved units go out together, so one eval run covers them all.
- **Only an admin changes it.** The list is part of what the AI is told, so users can lead to a suggestion but never edit the list.
- **There is one list for everyone.** All calls share the same cached instructions, which keeps them cheap. A list for each user would lose that.

A longer list does not fix every wrong unit. When the AI reads 15 cans in "1 (15 oz) can", both units are already on the list. The checker catches that, and the retry or the review corrects it.

## What I cut

- Photos of recipes. Text and links first, because they are the cheapest way to learn whether the reading is good.
- Turning cups into grams. That depends on the food, and a wrong answer looks right. Units switch only weight to weight and volume to volume.
- Meal plans and shopping lists.
- Native apps. The page works on a phone.
- Passwords and teams.
- A full admin panel. The review page, with the suggested units, is the only admin screen, and I'll use the database directly for the rest.
- Fixes that apply themselves. Every one waits for a person, until the numbers say otherwise.

If I fall behind, the order is: suggested units, links, sharing, switching units, review by group, saved results, then the 5,000 step. The spend limits, the eval and the off switch stay.

## How I know it's working

| Question | Number | Goal | If it misses |
|---|---|---|---|
| Is it right? | Recipes the user had to correct | under 5% | Stop the rollout, add the cases to the eval |
| Does it know when it's unsure? | Recipes with a "needs a look" entry | under 10% | Look at which rule fires most |
| Do people come back? | Users who read a second recipe within 7 days | over 30% | Talk to 5 who didn't |
| Do they bring others? | New users who arrived from a shared link | over 15% | Ask 5 users who they would send a recipe to, and why they didn't |
| Is the agent right? | Proposals approved without an edit | over 70% | Read the rejected ones, then change what the agent is told |
| Is it fast? | Time for 95% of recipes | under 15 s | Show results as they pass |
| Can we afford it? | Cost per recipe, and today's spend against the limit. Batches stopped by the plan's limit | under $0.02, and under one batch a week | Bring the Haiku trial forward. Upgrade the Claude Code plan |

The goals are starting guesses. I'll reset them after week 1 with real numbers.

**Budget:** 10,000 users reading 4 recipes a month at $0.01 is about $400 a month in AI calls. The eval at 300 recipes is about $3 a run. Every night, plus each prompt change, comes to about $150 a month. I'd set the Console limit at $1,000 and an alert at half of it. Fixing in batches is not in that sum. To reduce cost it runs on a Claude Code plan: $20 a month on Pro to start, plus one small server for the worker, in place of up to $120 a month on the API. That makes about $570 a month in all. The $20 rises when we upgrade the plan.

## Biggest risks

- **I'm the only engineer.** Nothing is released on a Friday. The off switch and the restore steps are written down, so someone else can use them.
- **More ships each week, so more can break.** Every change passes the tests, the eval and staging before users see it. Each new feature has its own switch, so I can turn it off without a release.
- **The AI account's rate limit is too low.** I already hit it by running ten evals at once. I'd ask for a higher limit in week 1. The larger eval reads a few recipes at a time, and the queue in week 3 smooths out the peaks.
- **The AI service goes down.** Pasted recipes are saved and read later, and the page says so.
- **Real recipes are messier than the test ones.** That is what week 2 is for.
- **A new unit breaks a reading that worked.** The tests and the eval run before it goes live, and removing it from the list undoes it.
- **The review list grows faster than I can read it.** At 10,000 users it could be over 100 entries a day. Review by group cuts that down. The list is sorted by how many users an entry affects, and the user can still fix their own.
- **The agent is fooled by a hostile recipe.** It can only return a proposal. It cannot apply one, and Claude Code runs with no tools on a server that cannot reach the database. The proposal goes through the same checker.
- **The Claude Code plan may not allow this use.** Anthropic's terms keep a plan sign-in for the person who bought it, and point products and unattended runs to an API key. Sending users' recipes through a signed-in server is close to that line. I'd confirm it with Anthropic before week 2. If the answer is no, the same worker runs Claude Code with an API key. Nothing else in the design changes, and the cost becomes about $0.03 a proposal, at a guess, under its own daily limit.
- **The plan runs out in the middle of a batch.** A plan has a limit for each five hours and for each week, shared with whatever else that account does. The worker checks every result for the limit error. When it comes, the batch stops, the page says when the limit resets, and the entries left go back on the list. On Pro I'd start with batches of 10. The page counts how often a batch stops this way, and when it happens more than once a week I'd upgrade the plan.
- **Recipes sent on a personal plan can be used for training.** That is a setting on Pro and Max accounts. I'd turn it off, or use a Team plan, where it is off by default. The privacy page says who reads the recipes.
- **A reviewer sees what users pasted.** The privacy page says so. The review page shows the recipe and no name or email.
- **Sign-in emails land in spam.** I'd set up the sending domain in week 1 and test it with the first 20 people.
- **Reading links opens the server to other people's pages.** It fetches public addresses only, with a size limit. It keeps the ingredients and a link back, not the page.

## Your weekly update

Every Friday, one page, always in this order:

1. On track, at risk or late, in one sentence.
2. The numbers above, next to last week's.
3. What shipped, with a link to try it.
4. What went wrong and what I changed.
5. What ships next week.
6. Decisions I need from you, with my recommendation.

If a number goes badly wrong or a date moves, you hear it that day and not on Friday.
