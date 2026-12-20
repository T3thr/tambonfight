import { scoutSeeds, type ScoutHit, type ScoutProgress, type ScoutRequest } from "../studio/seed-scout";

/** One worker runs one search. Whoever started it ends it, so there is no message for cancelling. */
export type ScoutMessage = { type: "progress"; progress: ScoutProgress } | { type: "done"; hits: ScoutHit[] } | { type: "error"; message: string };

const post = (message: ScoutMessage) => self.postMessage(message);

self.onmessage = ({ data }: MessageEvent<ScoutRequest>) => {
  scoutSeeds(data, (progress) => post({ type: "progress", progress })).then(
    (hits) => post({ type: "done", hits }),
    (error: unknown) => post({ type: "error", message: String(error) }),
  );
};
