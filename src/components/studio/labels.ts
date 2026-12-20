import { shortName } from "../../render/lineup";
import type { HighlightFlag } from "../../studio/seed-scout";
import type { ArenaMatch } from "../arena/match-setup";

/** The five highlights, in the order the studio offers them. */
export const HIGHLIGHTS: { flag: HighlightFlag; label: string }[] = [
  { flag: "hasCinematicUlt", label: "ไม้ตายใหญ่" },
  { flag: "hasBuffPurge", label: "ล้างบัฟ" },
  { flag: "hasWallSlamKo", label: "ชนกำแพงน็อก" },
  { flag: "hasCloseComeback", label: "พลิกนรก" },
  { flag: "isIdealLength", label: "18–42 วิ" },
];

/** What a saved match is called: who met whom, or how many when everyone fought everyone. */
export function matchTitle({ lineup }: Pick<ArenaMatch, "lineup">): string {
  const teams = new Map<number, string[]>();
  for (const { fighter, teamId } of lineup) teams.set(teamId, [...(teams.get(teamId) ?? []), shortName(fighter.nameTh)]);
  return teams.size > 2 ? `ตะลุมบอน ${lineup.length} ตัว` : [...teams.values()].map((names) => names.join(" + ")).join(" เจอ ");
}

export const seconds = (value: number) => `${value.toFixed(1)} วิ`;
export const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

export const stickerSrc = (fighterId: string, state = "idle") => `/sprites/fighters/${fighterId}/${state}.png`;
