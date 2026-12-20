import { useEffect, useState } from "react";
import { centralNow, type CentralNow } from "../../shared/schedule";

/** Central Time "now", refreshed every minute so Tonight rolls over correctly. */
export function useCentralNow(): CentralNow {
  const [now, setNow] = useState(() => centralNow());
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow((prev) => {
        const next = centralNow();
        return next.date === prev.date && next.minutes === prev.minutes ? prev : next;
      });
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}
