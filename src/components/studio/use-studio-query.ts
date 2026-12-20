import { useEffect, useState } from "react";
import { useStudio } from "../../studio/store";
import { openQuery } from "./link";

/**
 * Opens what the address asks for, a challenge link or a saved replay, once the page is in a browser. Returns what to
 * tell the user when that cannot be played. The address goes back to plain /studio with the first change after that:
 * a reload or the back button must not throw newer work away.
 */
export function useStudioQuery(): { messageTh: string | null; dismiss: () => void } {
  const [messageTh, setMessageTh] = useState<string | null>(null);

  useEffect(() => {
    let left = false;
    let forget = () => {};
    const open = async () => {
      const opened = await openQuery(window.location.search);
      if (left || !opened) return;
      if (opened.ok) {
        const { changeDirector, changeSetup } = useStudio.getState();
        changeSetup(opened.setup);
        if (opened.director) changeDirector(opened.director);
      } else setMessageTh(opened.messageTh);
      forget = useStudio.subscribe((now, before) => {
        if (now.setup === before.setup && now.director === before.director) return;
        clearQuery();
        forget();
      });
    };
    void open();
    return () => {
      left = true;
      forget();
    };
  }, []);

  return {
    messageTh,
    dismiss: () => {
      setMessageTh(null);
      clearQuery();
    },
  };
}

const clearQuery = () => window.history.replaceState(null, "", window.location.pathname);
