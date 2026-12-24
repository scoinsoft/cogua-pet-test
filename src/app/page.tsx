"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import type { Fault } from "@/core/faults";
import { MAX_RECIPE_CHARS } from "@/core/limits";
import { DEFAULT_MODEL, type ModelId } from "@/core/models";
import { Busy } from "./components/Busy";
import { RecipePanel } from "./components/RecipePanel";
import { Result } from "./components/Result";
import type { Links } from "./components/ui";
import ui from "./components/ui.module.css";
import styles from "./page.module.css";
import { outcomeText, rowsOf, segmentsOf, type Reading } from "./view";

const NONE: ReadonlySet<string> = new Set();

export default function Home() {
  const [recipe, setRecipe] = useState("");
  const [model, setModel] = useState<ModelId>(DEFAULT_MODEL);
  const [fault, setFault] = useState<Fault | "">("");
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  /** The box is open, even when its text is the text that was read. */
  const [editing, setEditing] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  const boxRef = useRef<HTMLTextAreaElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** What to focus once the box and the marked copy have changed places. */
  const wantsFocus = useRef<RefObject<HTMLElement | null> | null>(null);
  const editRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    wantsFocus.current?.current?.focus();
    wantsFocus.current = null;
  }, [editing]);

  const view = useMemo(() => {
    if (!reading) return null;
    const rows = rowsOf(reading.data);
    const segments = segmentsOf(reading.sourceText, rows, reading.data.servings);
    return { rows, segments, placed: new Set(segments.flatMap((s) => s.keys)), outcome: outcomeText(reading.data, rows) };
  }, [reading]);

  const current = reading !== null && recipe === reading.sourceText;
  const showMarks = current && !editing;
  const links: Links = { placed: view?.placed ?? NONE, marked: showMarks && view ? view.placed : NONE, active, setActive };

  // Take the reader to the result, unless they went on to do something else.
  const outcome = view?.outcome;
  useEffect(() => {
    if (!reading || !outcome) return;
    const at = document.activeElement;
    if (at === null || at === document.body || at === submitRef.current) {
      setStatus("");
      const heading = headingRef.current;
      heading?.focus({ preventScroll: true });
      // Beside the recipe it is already in view. Below it, on a phone, it is not.
      const top = heading?.getBoundingClientRect().top ?? 0;
      if (top < 0 || top > window.innerHeight / 2) heading?.scrollIntoView({ block: "start" });
    } else {
      setStatus(outcome);
    }
  }, [reading, outcome]);

  function openBox(text: string) {
    setRecipe(text);
    setEditing(true);
    setMissing(false);
    // The box is not on the page until the next render.
    wantsFocus.current = boxRef;
  }

  function fail(message: string) {
    setError(message);
    // The wait is over, and the next one must be a change to be announced.
    setStatus("");
  }

  async function read(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!recipe.trim() || recipe.length > MAX_RECIPE_CHARS) {
      setMissing(true);
      boxRef.current?.focus();
      return;
    }
    // "Try again" goes away when it is pressed.
    submitRef.current?.focus({ preventScroll: true });
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipe, model, fault: fault || null }),
      });
      const body = await response.json().catch(() => null);
      if (response.ok && body) {
        setReading((last) => ({ id: (last?.id ?? 0) + 1, sourceText: recipe, data: body }));
        setEditing(false);
        setActive(null);
      } else {
        fail(body?.error ?? "Something went wrong on the server. Its log has the details.");
      }
    } catch {
      fail("The server did not answer. Is it still running?");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1>Recipe reader</h1>
        <p>Paste a messy recipe. AI reads it, then plain rules check every ingredient against your text.</p>
      </header>

      <RecipePanel
        recipe={recipe}
        onType={(text) => {
          setRecipe(text);
          setEditing(true);
          setMissing(false);
        }}
        onSample={(text) => {
          setRecipe(text);
          setEditing(text !== reading?.sourceText);
          setMissing(false);
        }}
        model={model}
        setModel={setModel}
        fault={fault}
        setFault={setFault}
        busy={busy}
        missing={missing}
        error={error}
        onSubmit={read}
        copy={showMarks && view ? { segments: view.segments, rows: view.rows, isYield: reading.data.servings.value === null, links } : null}
        canShowMarks={current && editing}
        onShowMarks={() => {
          wantsFocus.current = editRef;
          setEditing(false);
        }}
        onEdit={() => openBox(recipe)}
        onPasteAnother={() => openBox("")}
        boxRef={boxRef}
        submitRef={submitRef}
        editRef={editRef}
      />

      <div className={styles.output}>
        <div role="status" className={ui.hidden}>
          {status}
        </div>
        {busy && <Busy announce={setStatus} />}
        {reading && view ? (
          <>
            {busy ? (
              <p className={ui.muted}>Below is the earlier result, until the new one is ready.</p>
            ) : (
              !current && <p className={ui.muted}>You changed the recipe. This result is for the earlier text.</p>
            )}
            <Result key={reading.id} reading={reading} rows={view.rows} outcome={view.outcome} links={links} headingRef={headingRef} announce={setStatus} />
          </>
        ) : (
          !busy && (
            <p className={styles.empty}>
              You get each ingredient with its amount, its unit and the exact words it came from. Rules check every entry against your recipe. Anything
              still wrong after the retries is listed under “Needs a look”.
            </p>
          )
        )}
      </div>
    </main>
  );
}
