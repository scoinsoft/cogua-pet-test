import type { MouseEvent, ReactNode } from "react";
import { isInRecipe } from "../view";
import ui from "./ui.module.css";

const PATHS = {
  check: "M3 8.5l3.5 3.5L13 4.5",
  warning: "M8 2L15 14H1L8 2ZM8 6.5v3.5M8 11.9v.1",
};

/** Always next to a word, so it is hidden from screen readers. */
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className={ui.icon} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Moves focus and view to an element, without filling the browser history. */
export function jump(id: string) {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "nearest" });
}

export const onJump = (id: string, then?: () => void) => (event: MouseEvent) => {
  event.preventDefault();
  then?.();
  jump(id);
};

/** How the marked recipe and the rows refer to each other. */
export type Links = {
  /** Letters that have a mark on the page right now. */
  marked: ReadonlySet<string>;
  /** Letters whose words were found in the recipe that was read. */
  placed: ReadonlySet<string>;
  active: string | null;
  setActive: (key: string) => void;
};

export function RowLetter({ letter, name, links, id }: { letter: string; name: string; links: Links; id: string }) {
  if (!links.marked.has(letter)) {
    const plain = links.placed.has(letter) ? ui.letter : `${ui.letter} ${ui.plainLetter}`;
    return (
      <span id={id} tabIndex={-1} className={plain}>
        {letter}
      </span>
    );
  }
  return (
    <a id={id} href={`#mark-${letter}`} className={ui.letter} data-active={links.active === letter} onClick={onJump(`mark-${letter}`, () => links.setActive(letter))}>
      {letter}
      <span className={ui.hidden}>, {name}: show in the recipe</span>
    </a>
  );
}

/**
 * Words the AI quoted. Yellow means that they are marked in the recipe, the
 * recipe typeface that they are in it. Anything else is only a claim.
 */
export function Quote({ text, recipe, placed, active = false }: { text: string; recipe: string; placed: boolean; active?: boolean }) {
  if (!placed && !isInRecipe(text, recipe)) return <span>The AI quoted: “{text}”</span>;
  return (
    <q className={ui.quote}>
      <span className={ui.hidden}>From the recipe: </span>
      {placed ? <mark className={ui.mark} data-active={active}>{text}</mark> : text}
    </q>
  );
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className={`${ui.small} ${ui.error}`}>
      <Icon name="warning" /> {children}
    </p>
  );
}
