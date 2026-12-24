import { formatQuantity } from "@/core/scale";
import type { ParseResult } from "@/core/schema";
import { checksOf, pastFailures, scaledText, unitLabel, type PassedRow, type Row, type Scale } from "../view";
import styles from "./IngredientList.module.css";
import { Icon, onJump, Quote, RowLetter, type Links } from "./ui";
import ui from "./ui.module.css";

type Props = {
  result: ParseResult;
  rows: Row[];
  sourceText: string;
  scale: Scale | null;
  noun: string;
  onReset: () => void;
  links: Links;
};

export function IngredientList({ result, rows, sourceText, scale, noun, onReset, links }: Props) {
  return (
    <section aria-labelledby="ingredients-title">
      <div className={styles.head}>
        <h2 id="ingredients-title" tabIndex={-1}>
          Ingredients
          {scale && (
            <>
              {" "}
              for <span className={styles.scaled}>{scale.to}</span> {noun}, written for {scale.from}
            </>
          )}
        </h2>
        {scale && (
          <button type="button" className={ui.button} onClick={onReset}>
            Back to original
          </button>
        )}
      </div>

      <div className={`${styles.caption} ${ui.small} ${ui.muted}`} aria-hidden="true">
        <span />
        <span className={styles.amount}>Amount</span>
        <span>Ingredient, and the words it came from</span>
        <span>Check</span>
      </div>
      {/* Safari drops the list role from lists without markers. */}
      <ol className={styles.list} role="list">
        {rows.map((row) => (
          <li key={row.index} className={styles.row}>
            <RowLetter id={`row-${row.letter}`} letter={row.letter} name={row.name} links={links} />
            {row.kind === "passed" ? (
              <Passed row={row} result={result} scale={scale} />
            ) : (
              <>
                <div className={styles.amount}>
                  <span className={`${styles.number} ${styles.gap}`} aria-hidden="true">
                    ?
                  </span>
                  <span className={ui.hidden}>Amount not confirmed</span>
                </div>
                <div className={`${styles.title} ${styles.name}`}>{row.name}</div>
                <div className={`${styles.check} ${styles.look}`}>
                  <Icon name="warning" />{" "}
                  <a href={`#look-${row.letter}`} onClick={onJump(`look-${row.letter}`)}>
                    Needs a look{scale && ", not scaled"}
                  </a>
                </div>
              </>
            )}
            <div className={styles.detail}>
              <Quote text={row.quote} recipe={sourceText} placed={links.placed.has(row.letter)} active={links.active === row.letter} />
            </div>
          </li>
        ))}
      </ol>
      {scale && <p className={`${styles.after} ${ui.small} ${ui.muted}`}>Cooking times and pan sizes are not adjusted.</p>}
    </section>
  );
}

function Passed({ row, result, scale }: { row: PassedRow; result: ParseResult; scale: Scale | null }) {
  const { ing } = row;
  const scaled = scale && scaledText(ing, scale);
  const written = formatQuantity(ing.amount, ing.amount_max, null);
  const past = pastFailures(result, row);
  const checks = checksOf(ing);
  const toCheck = checks.length > 0 && `, check the ${checks.map((c) => c.what).join(" and the ")}`;
  return (
    <>
      <div className={styles.amount}>
        {ing.amount === null ? (
          <span className={ui.muted}>{scale ? "not scaled" : "not given"}</span>
        ) : (
          <>
            <span className={scaled ? `${styles.number} ${styles.scaled}` : styles.number}>{scaled?.amount ?? written}</span> {unitLabel(ing.unit)}
            {scaled && (
              <span className={`${styles.was} ${ui.small} ${ui.muted}`}>was {formatQuantity(ing.amount, ing.amount_max, unitLabel(ing.unit))}</span>
            )}
          </>
        )}
      </div>
      <div className={styles.title}>
        <span className={styles.name}>{ing.name}</span>
        {ing.note && <span className={`${ui.small} ${ui.muted}`}> {ing.note}</span>}
      </div>
      <div className={styles.check}>
        {past.length > 0 ? (
          <span className={styles.fixed}>Fixed on try {ing.passedOn}{toCheck}</span>
        ) : (
          <span className={ui.muted}>
            <span className={styles.tick}>
              <Icon name="check" />
            </span>{" "}
            Passed{ing.passedOn > 1 && ` on try ${ing.passedOn}`}
            {toCheck}
          </span>
        )}
      </div>
      {ing.alternative && (
        <div className={styles.detail}>
          Alternative: {ing.alternative.text}
          {scaled && (
            <>
              {", "}
              {scaled.alternative === null ? (
                <span className={ui.muted}>not scaled</span>
              ) : (
                <span className={styles.scaledWords}>
                  scaled: {scaled.alternative} {unitLabel(ing.alternative.unit)}
                </span>
              )}
            </>
          )}
        </div>
      )}
      {past.map((p) => (
        <div key={p.attempt} className={`${styles.detail} ${ui.small}`}>
          Try {p.attempt} failed: {p.text}
        </div>
      ))}
      {checks.map((c) => (
        <div key={c.what} className={`${styles.detail} ${ui.small}`}>
          {c.why}
        </div>
      ))}
    </>
  );
}
