import type { AttemptLog as Attempt, ParseResult } from "@/core/schema";
import { failuresOn, plantedName, targetName, usd, type Row } from "../view";
import styles from "./AttemptLog.module.css";
import ui from "./ui.module.css";

const number = (n: number) => n.toLocaleString("en-US");

export function AttemptLog({ result, rows }: { result: ParseResult; rows: Row[] }) {
  const { attempts, totalUsd } = result;
  // The messages and notes count entries from 0. The letters do not.
  const hasIndexes = attempts.some((a) =>
    [...a.notes, ...[...a.errorsSent, ...a.errorsAfter].flatMap((e) => e.failures.map((f) => f.message))].some((text) => /\b(?:entry|index) \d/.test(text)),
  );
  return (
    <details className={styles.log} open={attempts.length > 1}>
      <summary>
        How it was checked: {attempts.length} {attempts.length === 1 ? "AI call" : "AI calls"}, {usd(totalUsd)}
      </summary>
      {hasIndexes && <p className={`${ui.small} ${ui.muted}`}>Messages to and from the AI count the ingredients from 0.</p>}
      <ol role="list">
        {attempts.map((a, i) => (
          <Try key={a.attempt} a={a} retries={a.attempt - 1} rows={rows} last={i === attempts.length - 1} />
        ))}
      </ol>
    </details>
  );
}

function Try({ a, retries, rows, last }: { a: Attempt; retries: number; rows: Row[]; last: boolean }) {
  const stats = [
    ["Time", `${(a.ms / 1000).toFixed(1)} s`],
    ["Cost", usd(a.costUsd)],
    ["Tokens in", number(a.usage.input + a.usage.cacheWrite)],
    ["cached", number(a.usage.cacheRead)],
    ["out", number(a.usage.output)],
  ];
  return (
    <li className={styles.try}>
      <h3>
        Try {a.attempt}, {retries === 0 ? "first answer" : `retry ${retries} of 2`}
      </h3>
      <p>
        Asked for:{" "}
        {a.kind === "extract" ? "the whole recipe" : a.errorsSent.map((e) => targetName(e.target, rows)).join(", ")}
      </p>
      {a.faultInjected && <p className={ui.muted}>Error planted for testing: {plantedName(a.faultInjected)}</p>}

      {a.errorsSent.length > 0 && (
        <div className={styles.group}>
          <p>Told the AI:</p>
          <ul role="list" className={`${styles.group} ${ui.small} ${ui.muted}`}>
            {a.errorsSent.map((e) => (
              <li key={e.target}>
                {targetName(e.target, rows)}: {e.failures.map((f) => f.message).join(" ")}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={styles.group}>
        <p>Failed the check:{a.errorsAfter.length === 0 && " nothing"}</p>
        {a.errorsAfter.length > 0 && (
          <ul role="list" className={`${styles.group} ${ui.error}`}>
            {a.errorsAfter.map((e) => (
              <li key={e.target}>
                {targetName(e.target, rows)}: {failuresOn(a, e.failures)}
                {/* Earlier tries show this as what the next try was told. */}
                {last && a.stopReason === "end_turn" && (
                  <div className={`${ui.small} ${ui.muted}`}>{e.failures.map((f) => f.message).join(" ")}</div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {a.notes.map((note, i) => (
        <p key={i} className={`${ui.small} ${ui.muted}`}>
          Note: {note}
        </p>
      ))}
      <dl className={`${styles.stats} ${ui.small} ${ui.muted}`}>
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
