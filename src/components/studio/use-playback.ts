import { useState } from "react";

/** How the preview runs. It is no part of a clip, so it stays out of the store. */
export function usePlayback() {
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [steps, setSteps] = useState(0);
  /** Goes up by one to start the same match over. */
  const [round, setRound] = useState(0);
  return {
    playing,
    speed,
    steps,
    round,
    setSpeed,
    toggle: () => setPlaying((now) => !now),
    step: () => setSteps((count) => count + 1),
    restart: () => {
      setRound((count) => count + 1);
      setPlaying(true);
    },
  };
}
export type PlaybackState = ReturnType<typeof usePlayback>;
