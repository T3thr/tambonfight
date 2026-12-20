import { create } from "zustand";
import { changeSetup, DEFAULT_SETUP, type MatchSetup } from "../components/arena/match-setup";
import { DEFAULT_DIRECTOR, type DirectorOptions } from "./director";
import type { ScoutHit } from "./seed-scout";

export type StudioTab = "match" | "direct" | "export";

export interface ScoutState {
  status: "idle" | "running" | "done" | "failed";
  done: number;
  total: number;
  /** Best first. They fill in while it runs. */
  hits: ScoutHit[];
}

const NO_SCOUT: ScoutState = { status: "idle", done: 0, total: 0, hits: [] };

interface StudioState {
  tab: StudioTab;
  setup: MatchSetup;
  director: DirectorOptions;
  scout: ScoutState;
  setTab: (tab: StudioTab) => void;
  /** Moves to a map that fits when the mode changes. Scouted seeds are for one matchup, so anything but a new seed drops them. */
  changeSetup: (change: Partial<MatchSetup>) => void;
  changeDirector: (change: Partial<DirectorOptions>) => void;
  setScout: (change: Partial<ScoutState>) => void;
}

/** Everything the three studio tabs share. It touches no browser API, so a server render starts from the same state. */
export const useStudio = create<StudioState>()((set) => ({
  tab: "match",
  setup: DEFAULT_SETUP,
  director: DEFAULT_DIRECTOR,
  scout: NO_SCOUT,
  setTab: (tab) => set({ tab }),
  changeSetup: (change) =>
    set(({ scout, setup }) => ({
      setup: changeSetup(setup, change),
      scout: Object.keys(change).every((key) => key === "seed") ? scout : NO_SCOUT,
    })),
  changeDirector: (change) => set(({ director }) => ({ director: { ...director, ...change } })),
  setScout: (change) => set(({ scout }) => ({ scout: { ...scout, ...change } })),
}));
