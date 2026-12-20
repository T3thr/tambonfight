import type { MatchConfig } from "../../core/schema/match";
import { ENGINE_VERSION } from "../../core/sim/constants";
import { checkMatch, decodeChallenge, encodeChallenge, type ChallengeResult } from "../../studio/challenge";
import { DEFAULT_DIRECTOR, type DirectorOptions } from "../../studio/director";
import { getReplay, type ReplayRecord } from "../../studio/storage";
import { configToSetup, type MatchSetup } from "../arena/match-setup";

/** What a studio address asks to open. An id that is no number is a replay nobody has. */
export type StudioQuery = { kind: "challenge"; code: string } | { kind: "replay"; id: number | null };

export function parseStudioQuery(search: string): StudioQuery | null {
  const query = new URLSearchParams(search);
  const code = query.get("c");
  if (code !== null) return { kind: "challenge", code };
  const id = query.get("replay");
  if (id === null) return null;
  return { kind: "replay", id: /^\d{1,15}$/.test(id) ? Number(id) : null };
}

export const challengeUrl = (origin: string, config: MatchConfig) => `${origin}/studio?c=${encodeChallenge(config)}`;
export const replayUrl = (id: number) => `/studio?replay=${id}`;

export type Opened = { ok: true; setup: MatchSetup; director?: DirectorOptions } | { ok: false; messageTh: string };

const refuse = (messageTh: string): Opened => ({ ok: false, messageTh });

/** A match that plays the same here may still be one that the studio's modes cannot show. */
export function openMatch(result: ChallengeResult, director?: DirectorOptions): Opened {
  if (!result.ok) return refuse(result.messageTh);
  const setup = configToSetup(result.config);
  return setup ? { ok: true, setup, director } : refuse("แมตช์นี้จัดทีมหรือเลือกแมพแบบที่สตูดิโอยังเปิดไม่ได้");
}

/** Whether a saved match still plays out here as it did when it was saved, and what it takes to open it. */
export function openReplay(replay: ReplayRecord): Opened {
  const result = checkMatch(replay.config, replay);
  // The challenge's own words ask both sides for a new link, and a replay has no other side.
  if (!result.ok && result.reason === "engine_version") {
    return refuse(`รีเพลย์นี้บันทึกไว้ตอนเกมเป็นเวอร์ชัน ${replay.engineVersion} ตอนนี้เป็น ${ENGINE_VERSION} แล้ว เล่นซ้ำให้เหมือนเดิมไม่ได้`);
  }
  if (!result.ok && result.reason === "checksum") return refuse("ค่าพลังหรือแมพของเกมเปลี่ยนไปหลังบันทึกรีเพลย์นี้ เล่นซ้ำให้เหมือนเดิมไม่ได้");
  // One saved by an earlier build may lack a switch that was added since.
  return openMatch(result, { ...DEFAULT_DIRECTOR, ...replay.directorOptions });
}

/** Everything a studio address can lead to. Never throws. null when it asks for nothing. */
export async function openQuery(search: string): Promise<Opened | null> {
  const query = parseStudioQuery(search);
  if (!query) return null;
  if (query.kind === "challenge") return openMatch(decodeChallenge(query.code));
  try {
    const replay = query.id === null ? undefined : await getReplay(query.id);
    if (!replay) return refuse("ไม่เจอรีเพลย์นี้ รีเพลย์อยู่เฉพาะในเบราว์เซอร์ที่กดบันทึก และอาจถูกลบไปแล้ว");
    return openReplay(replay);
  } catch {
    return refuse("เปิดที่เก็บรีเพลย์ของเบราว์เซอร์ไม่ได้ ลองโหลดหน้านี้ใหม่");
  }
}
