import { parseCount, type Count, type ServingsMode } from "../view";
import styles from "./Servings.module.css";
import { FieldError, onJump, Quote } from "./ui";
import ui from "./ui.module.css";

/** More choices than this are typed, not picked. */
const MAX_CHIPS = 6;

type Props = {
  mode: ServingsMode;
  quote: string | null;
  sourceText: string;
  placed: boolean;
  active: boolean;
  base: string;
  setBase: (text: string) => void;
  /** The written servings are known, so scaling makes sense. */
  ready: boolean;
  target: string;
  setTarget: (text: string) => void;
};

export function ServingsBox({ mode, quote, sourceText, placed, active, base, setBase, ready, target, setTarget }: Props) {
  const { kind, title, noun, range } = mode;
  const asks = kind !== "known";
  const chips = range && range.max - range.min < MAX_CHIPS;

  return (
    <section id="servings" tabIndex={-1} className={asks ? styles.box : styles.known} aria-labelledby="servings-title">
      <h2 id="servings-title">{title}</h2>
      {quote && (
        <p>
          <Quote text={quote} recipe={sourceText} placed={placed} active={active} />
        </p>
      )}

      {kind === "unknown" && <p>The recipe doesn’t say. Enter the servings for the recipe as written, then scale it.</p>}
      {kind === "unconfirmed" && (
        <p>
          The AI’s answer{" "}
          <a href="#look-servings" onClick={onJump("look-servings")}>
            did not pass the check
          </a>
          . Enter the servings for the recipe as written, then scale it.
        </p>
      )}
      {(kind === "unknown" || kind === "unconfirmed") && (
        <Field id="base" label="As written it serves" value={base} onChange={setBase} count={parseCount(base)} asked />
      )}

      {range && chips && (
        <fieldset>
          <legend>Choose how many servings the written amounts make for you.</legend>
          <div className={styles.chips}>
            {Array.from({ length: range.max - range.min + 1 }, (_, i) => String(range.min + i)).map((n) => (
              <label key={n} className={`${ui.chip} ${styles.option}`} data-checked={base === n}>
                <input type="radio" name="base" className={styles.radio} value={n} checked={base === n} onChange={() => setBase(n)} />
                <span className={styles.ring} />
                {n}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {range && !chips && (
        <>
          <p>Choose how many servings the written amounts make for you.</p>
          <Field id="base" label={`From ${range.min} to ${range.max}`} value={base} onChange={setBase} count={parseCount(base, range.min, range.max)} asked />
        </>
      )}

      {ready && <Field id="target" label="Scale to" unit={noun} value={target} onChange={setTarget} count={parseCount(target)} />}
    </section>
  );
}

type FieldProps = { id: string; label: string; unit?: string; value: string; onChange: (text: string) => void; count: Count; asked?: boolean };

function Field({ id, label, unit, value, onChange, count, asked = false }: FieldProps) {
  return (
    <div>
      <div className={styles.line}>
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          className={asked ? `${ui.field} ${styles.asked}` : ui.field}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          aria-invalid={count.error !== null}
          aria-describedby={count.error ? `${id}-error` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        {unit && <span>{unit}</span>}
      </div>
      {count.error && <FieldError id={`${id}-error`}>{count.error}</FieldError>}
    </div>
  );
}
