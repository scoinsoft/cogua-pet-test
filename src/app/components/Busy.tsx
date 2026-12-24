import { useEffect, useState } from "react";
import styles from "./Busy.module.css";
import ui from "./ui.module.css";

export const BUSY_TEXT = "Reading the recipe, then checking every line against it. Usually 5 to 20 seconds.";
const SLOW_TEXT = "Still working. This is taking longer than usual.";
const SLOW_AFTER_S = 20;

/** The server sends no progress, so this shows the time and does not invent steps. */
export function Busy({ announce }: { announce: (text: string) => void }) {
  const [seconds, setSeconds] = useState(0);
  const slow = seconds >= SLOW_AFTER_S;

  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    announce(slow ? SLOW_TEXT : BUSY_TEXT);
  }, [slow, announce]);

  return (
    <div className={styles.busy}>
      <p>{slow ? SLOW_TEXT : BUSY_TEXT}</p>
      <div className={styles.track} aria-hidden="true">
        <div className={styles.bar} />
      </div>
      <p className={`${ui.small} ${ui.muted}`} aria-hidden="true">
        {seconds} s
      </p>
    </div>
  );
}
