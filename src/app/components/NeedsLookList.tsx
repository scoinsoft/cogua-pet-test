import { formatQuantity } from "@/core/scale";
import type { NeedsLook, Servings } from "@/core/schema";
import { plainFailures, unitLabel, type Row } from "../view";
import styles from "./NeedsLookList.module.css";
import { onJump, Quote, RowLetter, type Links } from "./ui";
import ui from "./ui.module.css";

const REASONS: Record<NeedsLook["reason"], string> = {
  checker: "Still wrong after every try.",
  refusal: "The AI declined to answer.",
  budget: "Stopped, because another try could pass the spend cap for one recipe.",
  api_error: "Stopped, because the AI service could not be reached.",
};

const NOT_CALLED = "The AI was not called, because one call could pass the spend cap for one recipe.";

/** Why the retries ended, and how many calls that took. */
const reasonText = ({ reason, attempts }: NeedsLook) => (attempts === 0 ? NOT_CALLED : `${REASONS[reason]} Tries: ${attempts}.`);

type Props = { needsLook: NeedsLook[]; rows: Row[]; sourceText: string; links: Links };

export function NeedsLookList({ needsLook, rows, sourceText, links }: Props) {
  const look = rows.filter((r) => r.kind === "look");
  const servings = needsLook.find((item) => item.target === "servings");
  const servingsQuote = (servings?.last as Servings | null | undefined)?.source_text;
  const recipe = needsLook.find((item) => item.target === "recipe");

  return (
    <section className={styles.box} aria-labelledby="look-title">
      <h2 id="look-title">Needs a look</h2>
      <ul role="list">
        {recipe && (
          <li className={styles.item}>
            <p>{reasonText(recipe)}</p>
            <Problems item={recipe} />
            <p>Edit the recipe or choose the other AI model, then read it again.</p>
          </li>
        )}
        {look.map((row) => (
          <li key={row.index} id={`look-${row.letter}`} tabIndex={-1} className={styles.item}>
            <div className={styles.title}>
              <RowLetter id={`look-letter-${row.letter}`} letter={row.letter} name={row.name} links={links} />
              <h3>{row.name}</h3>
            </div>
            <p>{reasonText(row.item)}</p>
            <Problems item={row.item} />
            <p>
              <Quote text={row.quote} recipe={sourceText} placed={links.placed.has(row.letter)} active={links.active === row.letter} />
            </p>
            <Fields
              title="The AI’s last answer"
              fields={[
                ["Amount", formatQuantity(row.last.amount, row.last.amount_max, null) || "none"],
                ["Unit", unitLabel(row.last.unit) ?? "none"],
                ["Name", row.last.name],
                ...(row.last.alternative ? [
                      ["Alternative", row.last.alternative.text] as const,
                      ["Alternative amount", formatQuantity(row.last.alternative.amount, null, unitLabel(row.last.alternative.unit)) || "none"] as const,
                    ] : []),
                ...(row.last.note ? [["Note", row.last.note] as const] : []),
              ]}
            />
            <p>Check this one against your recipe.</p>
          </li>
        ))}
        {servings && (
          <li id="look-servings" tabIndex={-1} className={styles.item}>
            <h3>Servings</h3>
            <p>{reasonText(servings)}</p>
            <Problems item={servings} />
            {servingsQuote && (
              <p>
                <Quote text={servingsQuote} recipe={sourceText} placed={false} />
              </p>
            )}
            <Fields title="The AI’s last answer" fields={[["Servings", servingsAnswer(servings.last as Servings | null)]]} />
            {rows.length > 0 && (
              <p>
                <a href="#servings" onClick={onJump("servings")}>
                  Enter the servings yourself
                </a>
              </p>
            )}
          </li>
        )}
      </ul>
    </section>
  );
}

function servingsAnswer(last: Servings | null): string {
  if (!last) return "none";
  const parts = [
    formatQuantity(last.value, last.max, null) && `serves ${formatQuantity(last.value, last.max, null)}`,
    last.yield && `makes ${last.yield.amount} ${last.yield.unit}`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "none given";
}

function Problems({ item }: { item: NeedsLook }) {
  return plainFailures(item.failures).map((text) => (
    <p key={text} className={ui.error}>
      {text}
    </p>
  ));
}

function Fields({ title, fields }: { title: string; fields: (readonly [string, string])[] }) {
  return (
    <div>
      <p className={ui.small}>{title}</p>
      <dl className={styles.fields}>
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
