import type { FormEvent, ReactNode, RefObject } from "react";
import type { Fault } from "@/core/faults";
import { MAX_RECIPE_CHARS } from "@/core/limits";
import { MODEL_IDS, MODELS, type ModelId } from "@/core/models";
import { SAMPLES } from "@/core/samples";
import { SERVINGS_KEY, type Row, type Segment } from "../view";
import styles from "./RecipePanel.module.css";
import { FieldError, Icon, onJump, type Links } from "./ui";
import ui from "./ui.module.css";

type Props = {
  recipe: string;
  onType: (text: string) => void;
  onSample: (text: string) => void;
  model: ModelId;
  setModel: (model: ModelId) => void;
  fault: Fault | "";
  setFault: (fault: Fault | "") => void;
  busy: boolean;
  /** Asked for a read while the box was empty. */
  missing: boolean;
  error: string | null;
  onSubmit: (event: FormEvent) => void;
  /** The marked copy, or null while the box is open. */
  copy: { segments: Segment[]; rows: Row[]; isYield: boolean; links: Links } | null;
  /** The box is open, but holds the text that was read. */
  canShowMarks: boolean;
  onShowMarks: () => void;
  onEdit: () => void;
  onPasteAnother: () => void;
  boxRef: RefObject<HTMLTextAreaElement | null>;
  submitRef: RefObject<HTMLButtonElement | null>;
  editRef: RefObject<HTMLButtonElement | null>;
};

export function RecipePanel(props: Props) {
  const { recipe, copy, busy, missing, error, model, fault } = props;
  const length = recipe.length.toLocaleString("en-US");
  const tooLong = recipe.length > MAX_RECIPE_CHARS;
  const problem = tooLong
    ? `This is ${length} characters. The limit is ${MAX_RECIPE_CHARS.toLocaleString("en-US")}, so shorten it first.`
    : missing && !recipe.trim()
      ? "Paste a recipe first."
      : null;

  return (
    <form className={styles.panel} onSubmit={props.onSubmit} noValidate>
      {copy ? <h2 id="copy-title">Your recipe</h2> : <label htmlFor="recipe">Paste a recipe, or start from an example.</label>}

      <div className={styles.chips} role="group" aria-label="Examples">
        {SAMPLES.map((s) => (
          <button key={s.id} type="button" className={ui.chip} aria-pressed={recipe === s.text} onClick={() => props.onSample(s.text)}>
            {recipe === s.text && <Icon name="check" />}
            {s.title}
          </button>
        ))}
      </div>

      {copy ? (
        <>
          <div className={`${styles.sheet} ${styles.copy}`} role="group" aria-labelledby="copy-title">
            {copy.segments.map((segment, i) => (segment.keys.length === 0 ? segment.text : <Marked key={i} segment={segment} {...copy} />))}
          </div>
          <div className={styles.secondary}>
            <button ref={props.editRef} type="button" className={ui.button} onClick={props.onEdit}>
              Edit this recipe
            </button>
            <button type="button" className={ui.button} onClick={props.onPasteAnother}>
              Paste another recipe
            </button>
          </div>
        </>
      ) : (
        <>
          <textarea
            id="recipe"
            ref={props.boxRef}
            className={styles.sheet}
            value={recipe}
            rows={5}
            aria-invalid={problem !== null}
            aria-describedby={problem ? "recipe-error" : undefined}
            onChange={(e) => props.onType(e.target.value)}
          />
          {problem && <FieldError id="recipe-error">{problem}</FieldError>}
          {props.canShowMarks && (
            <div className={styles.secondary}>
              <button type="button" className={ui.button} onClick={props.onShowMarks}>
                Show marks
              </button>
            </div>
          )}
        </>
      )}

      <div className={styles.actions}>
        {/* Not "disabled": that would drop keyboard focus while the AI works. */}
        <button ref={props.submitRef} className={`${ui.button} ${ui.primary} ${styles.submit}`} aria-disabled={busy}>
          {busy ? "Reading and checking…" : "Read recipe"}
        </button>

        <div className={error ? styles.failed : undefined}>
          <p role="alert">
            {error && (
              <span className={ui.error}>
                <Icon name="warning" /> {error}
              </span>
            )}
          </p>
          {error && <button className={ui.button}>Try again</button>}
        </div>

        <div className={styles.options}>
          <Option id="model" label="AI model" value={model} onChange={(v) => props.setModel(v as ModelId)}>
            {MODEL_IDS.map((id) => (
              <option key={id} value={id}>
                {MODELS[id].name}
              </option>
            ))}
          </Option>
          {/* The server ignores planted errors in production. */}
          {process.env.NODE_ENV !== "production" && (
            <Option id="fault" label="Test the checker" value={fault} onChange={(v) => props.setFault(v as Fault | "")}>
              <option value="">No planted error</option>
              <option value="unit">Plant a fake unit</option>
              <option value="amount">Plant a wrong amount</option>
              <option value="quote">Plant a wrong quote</option>
              <option value="always">Plant a fake unit on every try</option>
            </Option>
          )}
        </div>
      </div>
    </form>
  );
}

function Option({ id, label, value, onChange, children }: { id: string; label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <div className={styles.option}>
      <label className={`${ui.small} ${ui.muted}`} htmlFor={id}>
        {label}
      </label>
      <select id={id} className={ui.field} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </div>
  );
}

/** Marked words, followed by the letter of each ingredient that uses them. */
function Marked({ segment, rows, isYield, links }: { segment: Segment; rows: Row[]; isYield: boolean; links: Links }) {
  const active = segment.keys.some((key) => key === links.active);
  const look = segment.keys.some((key) => rows.find((r) => r.letter === key)?.kind === "look");

  const words = (
    <mark className={`${ui.mark} ${styles.words}`} data-active={active} data-look={look}>
      {segment.text}
      {look && (
        <>
          {" "}
          <Icon name="warning" />
        </>
      )}
    </mark>
  );
  const tag = (key: string) => (
    <span className={`${ui.letter} ${styles.tag}`} data-active={key === links.active}>
      {key === SERVINGS_KEY ? (
        isYield ? "Makes" : "Serves"
      ) : (
        <>
          <span className={ui.hidden}>, ingredient </span>
          {key}
        </>
      )}
    </span>
  );
  const link = (key: string) => ({
    id: `mark-${key}`,
    href: key === SERVINGS_KEY ? "#servings" : `#row-${key}`,
    className: styles.link,
    onClick: onJump(key === SERVINGS_KEY ? "servings" : `row-${key}`, () => links.setActive(key)),
  });

  if (segment.keys.length === 1) {
    return (
      <a {...link(segment.keys[0])}>
        {words}
        {tag(segment.keys[0])}
      </a>
    );
  }
  return (
    <>
      {words}
      {segment.keys.map((key) => (
        <a key={key} {...link(key)}>
          {tag(key)}
        </a>
      ))}
    </>
  );
}
