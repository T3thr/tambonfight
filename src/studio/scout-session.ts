import { configOf } from "../components/arena/match-setup";
import type { HighlightFlag } from "./seed-scout";
import { runScout } from "./seed-scout-client";
import { useStudio } from "./store";

const TOP_HITS = 5;

/**
 * Search seeds for the matchup in the store, and put what turns up there. A search lives exactly as long as the store
 * calls it running: `changeSetup` resets that when the matchup changes, and `stopScout` when the user has had enough
 * or leaves. The subscription hears either in the same call, so no late hit can land in another matchup's list.
 */
export async function startScout({ count, filters }: { count: number; filters: HighlightFlag[] }): Promise<void> {
  stopScout();
  const { setScout, setup } = useStudio.getState();
  const run = new AbortController();
  setScout({ status: "running", done: 0, total: count, hits: [] });
  const forget = useStudio.subscribe(({ scout }) => {
    if (scout.status !== "running") run.abort();
  });
  try {
    const hits = await runScout({ config: configOf(setup), count, filters, top: TOP_HITS }, (progress) => !run.signal.aborted && setScout(progress), run.signal);
    if (!run.signal.aborted) setScout({ status: "done", done: count, hits });
  } catch {
    if (!run.signal.aborted) setScout({ status: "failed" });
  } finally {
    forget();
  }
}

/** Ends a search and keeps what it has found. Does nothing when none is running. */
export function stopScout(): void {
  const { scout, setScout } = useStudio.getState();
  if (scout.status === "running") setScout({ status: "done" });
}
