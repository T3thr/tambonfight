import type { ScoutMessage } from "../workers/seed-scout.worker";
import { scoutSeeds, type ScoutHit, type ScoutProgress, type ScoutRequest } from "./seed-scout";

/** The bundler finds the worker by this exact expression. */
const openWorker = () => new Worker(new URL("../workers/seed-scout.worker.ts", import.meta.url), { type: "module" });

/**
 * Scout in a worker, or on this thread where a worker cannot be had: the answer is the same. Aborting stops it at
 * once and rejects with the signal's reason. The hits found until then came with the last progress.
 */
export function runScout(request: ScoutRequest, onProgress?: (progress: ScoutProgress) => void, signal?: AbortSignal): Promise<ScoutHit[]> {
  const here = () => scoutSeeds(request, onProgress, signal);
  if (typeof Worker === "undefined" || signal?.aborted) return here();
  let worker: Worker;
  try {
    worker = openWorker();
  } catch {
    return here();
  }
  let abort = () => {};
  return new Promise<ScoutHit[]>((resolve, reject) => {
    abort = () => reject(signal!.reason);
    signal?.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<ScoutMessage>) => {
      if (data.type === "progress") onProgress?.(data.progress);
      else if (data.type === "done") resolve(data.hits);
      else reject(new Error(data.message));
    };
    // The script did not load or did not start. What goes wrong in a search arrives as a message instead.
    worker.onerror = () => {
      worker.terminate();
      here().then(resolve, reject);
    };
    worker.postMessage(request);
  }).finally(() => {
    signal?.removeEventListener("abort", abort);
    worker.terminate();
  });
}
