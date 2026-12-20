import { z } from "zod";
import { matchOf } from "../components/arena/match-setup";
import { matchConfigSchema, type MatchConfig } from "../core/schema/match";
import { ENGINE_VERSION } from "../core/sim/constants";
import { createMatch } from "../core/sim/match";

/**
 * A challenge link carries a whole match, and what it takes to know that it will play out the same here: the engine's
 * version and the checksum of tick 0, which covers the seed, the rules, the map and every number of the fighters
 * (docs/03 §1).
 */
const payloadSchema = z.strictObject({
  v: z.literal(1),
  engineVersion: z.string().min(1).max(32),
  h0: z.string().regex(/^[0-9a-f]{8}$/),
  /** Checked on its own, after the version: a link from another build may name things this one has never heard of. */
  config: z.unknown(),
});

/** What a config was made with. A saved replay keeps the same two, and passes the same check before it plays. */
export interface Fingerprint {
  engineVersion: string;
  h0: string;
}

export type ChallengeResult =
  | { ok: true; config: MatchConfig }
  | { ok: false; reason: "corrupt" | "engine_version" | "invalid_config" | "unknown_content" | "checksum"; messageTh: string };

const MESSAGES = {
  corrupt: "ลิงก์ท้านี้ไม่ครบหรือเสียหาย ลองขอลิงก์ใหม่จากเพื่อน",
  invalid_config: "ข้อมูลแมตช์ในลิงก์นี้ไม่ถูกต้อง เล่นไม่ได้",
  unknown_content: "ลิงก์นี้ใช้ตัวละคร แมพ หรือกติกาที่เกมนี้ไม่มี",
  checksum: "ค่าพลังหรือแมพของเกมสองฝั่งไม่ตรงกัน ผลแมตช์จะไม่เหมือนกัน ให้ทั้งสองฝั่งโหลดหน้าเว็บใหม่แล้วสร้างลิงก์อีกครั้ง",
};

const fail = (reason: keyof typeof MESSAGES): ChallengeResult => ({ ok: false, reason, messageTh: MESSAGES[reason] });

/** Throws on a config that cannot be played. */
export function fingerprintOf(config: MatchConfig): Fingerprint {
  const { checksums } = createMatch(config, matchOf(config).content);
  return { engineVersion: ENGINE_VERSION, h0: checksums[0]!.hash.toString(16).padStart(8, "0") };
}

/** Whether a match made elsewhere, or long ago, plays out here as it did there. Never throws, whatever `config` is. */
export function checkMatch(config: unknown, { engineVersion, h0 }: Fingerprint): ChallengeResult {
  if (engineVersion !== ENGINE_VERSION) {
    const messageTh = `เวอร์ชันเกมไม่ตรงกัน แมตช์นี้ใช้ ${engineVersion} แต่เครื่องนี้ใช้ ${ENGINE_VERSION} ผลแมตช์จะไม่เหมือนกัน ให้ทั้งสองฝั่งโหลดหน้าเว็บใหม่แล้วสร้างลิงก์อีกครั้ง`;
    return { ok: false, reason: "engine_version", messageTh };
  }
  const parsed = matchConfigSchema.safeParse(config);
  if (!parsed.success) return fail("invalid_config");
  try {
    matchOf(parsed.data);
  } catch {
    return fail("unknown_content");
  }
  try {
    return fingerprintOf(parsed.data).h0 === h0 ? { ok: true, config: parsed.data } : fail("checksum");
  } catch {
    // A spawn slot that the map does not have.
    return fail("invalid_config");
  }
}

/* ─── The link ─────────────────────────────────────────────── */

/** Eight fighters with aims and a seed of 64 Thai letters come to less than 2,500. */
const LONGEST_LINK = 4096;

/** The payload as base64url: letters, digits, - and _, so it goes into a URL as it is. */
export function encodeChallenge(config: MatchConfig): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, ...fingerprintOf(config), config }));
  return btoa(String.fromCodePoint(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function decodeChallenge(text: string): ChallengeResult {
  if (text.length > LONGEST_LINK || !/^[\w-]+$/.test(text)) return fail("corrupt");
  let payload: z.infer<typeof payloadSchema>;
  try {
    const bytes = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.codePointAt(0)!);
    payload = payloadSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    return fail("corrupt");
  }
  return checkMatch(payload.config, payload);
}
