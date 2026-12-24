import { useEffect, useRef, useState, type RefObject } from "react";
import { MODELS } from "@/core/models";
import { parseCount, plantedText, SERVINGS_KEY, servingsMode, usd, type Reading, type Row } from "../view";
import { AttemptLog } from "./AttemptLog";
import { IngredientList } from "./IngredientList";
import { NeedsLookList } from "./NeedsLookList";
import styles from "./Result.module.css";
import { ServingsBox } from "./ServingsBox";
import { jump, Quote, type Links } from "./ui";
import ui from "./ui.module.css";

type Props = {
  reading: Reading;
  rows: Row[];
  outcome: string;
  links: Links;
  headingRef: RefObject<HTMLHeadingElement | null>;
  announce: (text: string) => void;
};

/** Render with key={reading.id}, so the servings of one recipe never carry over to the next. */
export function Result({ reading: { data, sourceText }, rows, outcome, links, headingRef, announce }: Props) {
  const mode = servingsMode(data);
  const [base, setBase] = useState("");
  const [target, setTarget] = useState("");

  const from = mode.base ?? parseCount(base, mode.range?.min, mode.range?.max).value;
  const to = parseCount(target).value;
  const scale = from !== null && to !== null && from !== to ? { from, to } : null;

  const said = scale && `Scaled to ${scale.to} ${mode.noun}.`;
  const wasScaled = useRef(false);
  useEffect(() => {
    if (!said) {
      if (wasScaled.current) announce("Back to the original amounts.");
      wasScaled.current = false;
      return;
    }
    wasScaled.current = true;
    // Wait for a pause in the typing.
    const timer = setTimeout(() => announce(said), 800);
    return () => clearTimeout(timer);
  }, [said, announce]);

  const calls = data.attempts.length;
  const seconds = data.attempts.reduce((sum, a) => sum + a.ms, 0) / 1000;
  const planted = plantedText(data);

  return (
    <div className={styles.result}>
      <div className={styles.outcome}>
        <h2 ref={headingRef} tabIndex={-1}>
          {outcome}
        </h2>
        <p className={`${ui.small} ${ui.muted}`}>
          {MODELS[data.model].name}, {calls} {calls === 1 ? "AI call" : "AI calls"}, {seconds.toFixed(1)} s, {usd(data.totalUsd)}
        </p>
        {planted && <p className={ui.small}>{planted}</p>}
      </div>

      {rows.length > 0 && (
        <ServingsBox
          mode={mode}
          quote={data.servings.source_text}
          sourceText={sourceText}
          placed={links.placed.has(SERVINGS_KEY)}
          active={links.active === SERVINGS_KEY}
          base={base}
          setBase={setBase}
          ready={from !== null}
          target={target}
          setTarget={setTarget}
        />
      )}

      {data.needsLook.length > 0 && <NeedsLookList needsLook={data.needsLook} rows={rows} sourceText={sourceText} links={links} />}

      {rows.length > 0 && (
        <IngredientList result={data} rows={rows} sourceText={sourceText} scale={scale} noun={mode.noun} onReset={() => {
            setTarget("");
            // The button goes away, so keep the reader at the list.
            jump("ingredients-title");
          }} links={links} />
      )}

      {data.notIngredients.length > 0 && (
        <section className={styles.leftOut} aria-labelledby="left-out-title">
          <h3 id="left-out-title">Left out</h3>
          <ul role="list" className={ui.muted}>
            {data.notIngredients.map((n, i) => (
              <li key={i}>
                {/* The checker does not look at these, so the page does. */}
                <Quote text={n.text} recipe={sourceText} placed={false} /> ({n.reason})
              </li>
            ))}
          </ul>
        </section>
      )}

      {calls > 0 && <AttemptLog result={data} rows={rows} />}
    </div>
  );
}
