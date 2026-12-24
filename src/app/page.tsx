"use client";

import { useState, type FormEvent } from "react";
import type { Fault } from "@/core/faults";
import { DEFAULT_MODEL, MODEL_IDS, MODELS, type ModelId } from "@/core/models";
import { SAMPLES } from "@/core/samples";
import { formatAmount, formatQuantity, scaleIngredient } from "@/core/scale";
import type { CheckedIngredient, NeedsLook, ParseResult, Servings, Target } from "@/core/schema";
import styles from "./page.module.css";

const usd = (n: number) => `$${n.toFixed(4)}`;

export default function Home() {
  const [recipe, setRecipe] = useState("");
  const [model, setModel] = useState<ModelId>(DEFAULT_MODEL);
  const [fault, setFault] = useState<Fault | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ParseResult | null>(null);

  async function read(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipe, model, fault: fault || null }),
      });
      const body = await response.json().catch(() => null);
      if (response.ok && body) setResult(body);
      else setError(body?.error ?? "Something went wrong on the server. Its log has the details.");
    } catch {
      setError("The server did not answer. Is it still running?");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.main}>
      <header>
        <h1>Recipe reader</h1>
      </header>

      <form className={styles.form} onSubmit={read}>
        <label htmlFor="recipe">Paste a recipe, or start from an example.</label>
        <div className={styles.row}>
          {SAMPLES.map((s) => (
            <button key={s.id} type="button" className={styles.chip} aria-pressed={recipe === s.text} onClick={() => setRecipe(s.text)}>
              {s.title}
            </button>
          ))}
        </div>
        <textarea id="recipe" value={recipe} maxLength={4000} onChange={(e) => setRecipe(e.target.value)} />
        <div className={styles.row}>
          <button className={`${styles.button} ${styles.primary}`} disabled={busy || !recipe.trim()}>
            {busy ? "Reading and checking…" : "Read recipe"}
          </button>
          <label className={`${styles.small} ${styles.muted}`} htmlFor="model">
            AI model
          </label>
          <select id="model" value={model} onChange={(e) => setModel(e.target.value as ModelId)}>
            {MODEL_IDS.map((id) => (
              <option key={id} value={id}>
                {MODELS[id].name}
              </option>
            ))}
          </select>
          <span className={styles.spacer} />
          <label className={`${styles.small} ${styles.muted}`} htmlFor="fault">
            Test the checker
          </label>
          <select id="fault" value={fault} onChange={(e) => setFault(e.target.value as Fault | "")}>
            <option value="">No planted error</option>
            <option value="unit">Plant a fake unit</option>
            <option value="amount">Plant a wrong amount</option>
            <option value="quote">Plant a wrong quote</option>
            <option value="always">Plant a fake unit on every try</option>
          </select>
        </div>
      </form>

      <div role="status" aria-live="polite">
        {error && <div className={`${styles.card} ${styles.bad}`}>{error}</div>}
      </div>

      {result && <Result result={result} />}
    </main>
  );
}

function Result({ result }: { result: ParseResult }) {
  const { servings, ingredients, needsLook, notIngredients } = result;
  // A range has two honest answers, so neither is chosen in advance.
  const known = servings.yield?.amount ?? (servings.max === null ? servings.value : null);
  const [base, setBase] = useState(known === null ? "" : String(known));
  const [target, setTarget] = useState("");

  const from = Number(base);
  const to = Number(target);
  const scaling = from > 0 && to > 0 && Number.isFinite(from) && Number.isFinite(to);

  return (
    <>
      {ingredients.length > 0 && (
        <ServingsCard servings={servings} base={base} setBase={setBase} target={target} setTarget={setTarget} />
      )}

      {needsLook.length > 0 && (
        <section>
          <h2>Needs a look</h2>
          <div className={styles.stack}>
            {needsLook.map((item) => (
              <NeedsLookCard key={item.target} item={item} />
            ))}
          </div>
        </section>
      )}

      {ingredients.length > 0 && (
        <section>
          <h2>Ingredients</h2>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Ingredient</th>
                  <th>Amount</th>
                  <th>Unit</th>
                  {scaling && <th>Scaled</th>}
                  <th>Alternative</th>
                  <th>Text in the recipe</th>
                  <th>Check</th>
                </tr>
              </thead>
              <tbody>
                {ingredients.map((ing) => (
                  <Row key={ing.index} ing={ing} scale={scaling ? { from, to } : null} />
                ))}
              </tbody>
            </table>
          </div>
          {notIngredients.length > 0 && (
            <p className={`${styles.small} ${styles.muted}`}>
              Left out: {notIngredients.map((n) => `“${n.text}” (${n.reason})`).join(", ")}
            </p>
          )}
        </section>
      )}

      <Log result={result} />
    </>
  );
}

type ServingsProps = {
  servings: Servings;
  base: string;
  setBase: (v: string) => void;
  target: string;
  setTarget: (v: string) => void;
};

function ServingsCard({ servings, base, setBase, target, setTarget }: ServingsProps) {
  const { value, max, yield: made, approximate } = servings;
  const about = approximate ? "about " : "";
  const things = made?.unit ?? "servings";

  const targetField = (
    <div className={styles.row}>
      <label htmlFor="target">Scale to</label>
      <input
        id="target"
        type="number"
        min="1"
        step="any"
        value={target}
        disabled={!(Number(base) > 0)}
        onChange={(e) => setTarget(e.target.value)}
      />
      <span>{things}</span>
    </div>
  );

  if (value === null && !made) {
    return (
      <section className={`${styles.card} ${styles.ask}`}>
        <h2>How many does this serve?</h2>
        <p>The recipe doesn’t say. Enter the servings for the recipe as written, then scale it.</p>
        <div className={styles.row}>
          <label htmlFor="base">As written it serves</label>
          <input id="base" type="number" min="1" step="any" value={base} onChange={(e) => setBase(e.target.value)} />
          {targetField}
        </div>
      </section>
    );
  }

  if (value !== null && max !== null) {
    const options = Array.from({ length: Math.min(max - value + 1, 12) }, (_, i) => String(value + i));
    return (
      <section className={styles.card}>
        <h2>
          Serves {about}
          {value} to {max}
        </h2>
        <p>Choose how many servings the written amounts make for you.</p>
        <div className={styles.row}>
          {options.map((n) => (
            <button key={n} type="button" className={styles.chip} aria-pressed={base === n} onClick={() => setBase(n)}>
              {n}
            </button>
          ))}
          {targetField}
        </div>
      </section>
    );
  }

  return (
    <section className={styles.card}>
      <h2>{made ? `Makes ${about}${made.amount} ${made.unit}` : `Serves ${about}${value}`}</h2>
      {targetField}
    </section>
  );
}

function Row({ ing, scale }: { ing: CheckedIngredient; scale: { from: number; to: number } | null }) {
  const scaled = scale && scaleIngredient(ing, scale.from, scale.to);
  const amount = formatQuantity(ing.amount, ing.amount_max, null);
  return (
    <tr>
      <td>
        {ing.name}
        {ing.note && <div className={`${styles.small} ${styles.muted}`}>{ing.note}</div>}
      </td>
      <td className={styles.nowrap}>{amount || <span className={styles.muted}>not given</span>}</td>
      <td>{ing.unit}</td>
      {scaled && (
        <td className={styles.nowrap}>
          {scaled.amount === null ? (
            <span className={styles.muted}>not scaled</span>
          ) : (
            <span className={styles.scaled}>{formatQuantity(scaled.amount, scaled.amountMax, ing.unit)}</span>
          )}
        </td>
      )}
      <td>
        {ing.alternative?.text}
        {ing.alternative && scaled && scaled.alternative !== null && (
          <div className={styles.scaled}>
            {formatAmount(scaled.alternative)} {ing.alternative.unit}
          </div>
        )}
      </td>
      <td className={styles.quote}>{ing.source_text}</td>
      <td className={styles.nowrap}>
        {ing.status === "ok" ? "Passed" : <span className={styles.fixed}>Fixed on try {ing.passedOn}</span>}
      </td>
    </tr>
  );
}

const REASONS: Record<NeedsLook["reason"], string> = {
  checker: "Still wrong after every try.",
  refusal: "The AI declined to answer.",
  budget: "Stopped, because another try could pass the spend cap for one recipe.",
  api_error: "Stopped, because the AI service could not be reached.",
};

const targetName = (target: Target) =>
  target === "recipe" ? "The whole recipe" : target === "servings" ? "Servings" : `Ingredient ${target + 1}`;

function NeedsLookCard({ item }: { item: NeedsLook }) {
  const { last } = item;
  const title = last && "name" in last ? last.name : targetName(item.target);
  return (
    <article className={`${styles.card} ${styles.bad}`}>
      <p>
        <strong>{title}</strong>. {REASONS[item.reason]} Tries: {item.attempts}.
      </p>
      <ul>
        {item.failures.map((f, i) => (
          <li key={i}>{f.message}</li>
        ))}
      </ul>
      {last && (
        <details className={styles.small}>
          <summary>Last answer</summary>
          <pre className={styles.pre}>{JSON.stringify(last, null, 2)}</pre>
        </details>
      )}
    </article>
  );
}

function Log({ result: { model, attempts, totalUsd } }: { result: ParseResult }) {
  return (
    <details className={`${styles.card} ${styles.log}`} open={attempts.length > 1}>
      <summary>
        {MODELS[model].name}, {attempts.length} {attempts.length === 1 ? "AI call" : "AI calls"}, {usd(totalUsd)}
      </summary>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Try</th>
              <th>Asked for</th>
              <th>Failed the check</th>
              <th>Tokens in, cached, out</th>
              <th>Time</th>
              <th>Cost</th>
            </tr>
          </thead>
          <tbody>
            {attempts.map((a) => (
              <tr key={a.attempt}>
                <td>{a.attempt}</td>
                <td>{a.kind === "extract" ? "The whole recipe" : a.errorsSent.map((e) => targetName(e.target)).join(", ")}</td>
                <td>
                  {a.faultInjected && <div className={styles.muted}>Error planted for testing: {a.faultInjected}</div>}
                  {a.notes.map((note, i) => (
                    <div key={i}>{note}</div>
                  ))}
                  {a.errorsAfter.length === 0 && "Nothing"}
                  {a.errorsAfter.map((e) => (
                    <div key={e.target}>
                      {targetName(e.target)}: {e.failures.map((f) => f.message).join(" ")}
                    </div>
                  ))}
                </td>
                <td className={styles.nowrap}>
                  {a.usage.input + a.usage.cacheWrite}, {a.usage.cacheRead}, {a.usage.output}
                </td>
                <td className={styles.nowrap}>{(a.ms / 1000).toFixed(1)} s</td>
                <td className={styles.nowrap}>{usd(a.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
