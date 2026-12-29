import { useEffect } from "react";

/** The browser asks before a reload or a closed tab, for as long as the caller is mounted. */
export function useWarnBeforeLeaving(): void {
  useEffect(() => {
    const askFirst = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", askFirst);
    return () => {
      window.removeEventListener("beforeunload", askFirst);
    };
  }, []);
}
