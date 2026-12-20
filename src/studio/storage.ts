import { Dexie, type EntityTable } from "dexie";
import type { MatchConfig } from "../core/schema/match";
import { fingerprintOf, type Fingerprint } from "./challenge";
import type { DirectorOptions } from "./director";
import type { MatchAnalysis } from "./seed-scout";

/** A saved match. It is played again from its config, so check it with `checkMatch` first: the game may have changed since. */
export interface ReplayRecord extends Fingerprint {
  id: number;
  schemaVersion: 1;
  /** Milliseconds since the Unix epoch. */
  createdAt: number;
  title: string;
  config: MatchConfig;
  directorOptions: DirectorOptions;
  summary: MatchAnalysis;
}

type ReplayDb = Dexie & { replays: EntityTable<ReplayRecord, "id"> };
let db: ReplayDb | null = null;

/** Opened at the first use and never on import. null on a server, or where the browser has no IndexedDB. */
function open(): ReplayDb | null {
  if (!globalThis.indexedDB) return null;
  if (!db) {
    db = new Dexie("TambonFightDB") as ReplayDb;
    db.version(1).stores({ replays: "++id, createdAt" });
  }
  return db;
}

/** Returns the new record's id, or null where nothing can be saved. A full disk still rejects. */
export async function saveReplay(replay: Pick<ReplayRecord, "config" | "directorOptions" | "summary" | "title">): Promise<number | null> {
  const replays = open()?.replays;
  if (!replays) return null;
  return await replays.add({ ...replay, ...fingerprintOf(replay.config), schemaVersion: 1, createdAt: Date.now() });
}

/** Newest first. */
export async function listReplays(): Promise<ReplayRecord[]> {
  return (await open()?.replays.orderBy("createdAt").reverse().toArray()) ?? [];
}

export async function getReplay(id: number): Promise<ReplayRecord | undefined> {
  return await open()?.replays.get(id);
}

export async function deleteReplay(id: number): Promise<void> {
  await open()?.replays.delete(id);
}
