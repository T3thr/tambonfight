import type { CSSProperties } from "react";
import { teamColor } from "../../render/theme";
import type { FighterStatus, HudState } from "./hud-snapshot";

/** Sizes in logical stage pixels. The cards get 268 of them in height, however many rows there are. */
const DENSITIES = [
  { card: 186, gap: 0, portrait: 150, art: 1.28, name: 34, hp: 36, hpText: 28, charge: 14, chip: 19, chipRows: 2, below: true },
  { card: 129, gap: 10, portrait: 108, art: 1.28, name: 28, hp: 26, hpText: 22, charge: 11, chip: 18, chipRows: 1, below: true },
  { card: 84, gap: 8, portrait: 78, art: 1.1, name: 24, hp: 22, hpText: 19, charge: 9, chip: 16, chipRows: 1, below: false },
  { card: 61, gap: 8, portrait: 58, art: 1.1, name: 19, hp: 18, hpText: 16, charge: 8, chip: 14, chipRows: 1, below: false },
] as const;
type Density = (typeof DENSITIES)[number];

const sprite = (fighterId: string, state: string) => `/sprites/fighters/${fighterId}/${state}.png`;

/** Everything above the arena, inside the area TikTok leaves free. */
export function Hud({ hud }: { hud: HudState }) {
  const { fighters, result, ringIn, secondsLeft } = hud;
  const side = (parity: number) => fighters.filter((_, i) => i % 2 === parity);
  const density = DENSITIES[Math.ceil(fighters.length / 2) - 1]!;
  const column = (list: FighterStatus[], flipped: boolean) => (
    <div className="flex w-[418px] flex-col" style={{ gap: density.gap }}>
      {list.map((fighter) => (
        <FighterCard key={fighter.entityId} fighter={fighter} density={density} flipped={flipped} won={result?.winnerTeamId === fighter.teamId} />
      ))}
    </div>
  );
  return (
    <>
      <div className="absolute top-[132px] left-[40px] flex w-[1000px] items-start justify-between">
        {column(side(0), false)}
        <Clock secondsLeft={secondsLeft} ringIn={ringIn} />
        {column(side(1), true)}
      </div>
      {result && <Banner hud={hud} />}
    </>
  );
}

function Clock({ ringIn, secondsLeft }: Pick<HudState, "ringIn" | "secondsLeft">) {
  const closing = ringIn === 0;
  return (
    <div className="w-[132px] border-3 border-ink bg-ink text-center text-paper shadow-hard" role="timer" aria-label={`เหลือเวลา ${secondsLeft} วินาที`}>
      <p className="text-[64px] leading-[84px] font-black tabular-nums">{secondsLeft}</p>
      <p className={`py-[3px] text-[19px] leading-[28px] font-bold tabular-nums ${closing ? "bg-vermilion text-white" : "bg-paper text-ink"}`}>
        {closing ? "วงบีบแล้ว" : `วงบีบใน ${ringIn}`}
      </p>
    </div>
  );
}

interface CardProps {
  fighter: FighterStatus;
  density: Density;
  flipped: boolean;
  won: boolean;
}

function FighterCard({ density, fighter, flipped, won }: CardProps) {
  const { charge, chips, fighterId, hp, maxHp, name, stacks, teamId } = fighter;
  const fallen = hp <= 0;
  const color = teamColor(teamId);
  const row = flipped ? "flex-row-reverse" : "";
  // What does not fit wraps into the part that is cut off, so a label shows whole or not at all.
  const chipRow = Math.ceil(density.chip * 1.45) + 4;
  const effects = (
    <div className={`flex min-w-0 flex-wrap content-start gap-x-[6px] overflow-hidden ${row}`} style={{ height: chipRow * density.chipRows }}>
      {(fallen ? [] : stacks).map(({ count, id, max, name: label }) => (
        <Pips key={id} label={label} count={count} max={max} size={density.chip} height={chipRow} />
      ))}
      {(fallen ? [] : chips).map(({ good, id, name: label }) => (
        <span
          key={id}
          className={`mb-[4px] shrink-0 border-2 border-ink px-[6px] font-bold whitespace-nowrap ${good ? "bg-marigold text-ink" : "bg-ink text-paper"}`}
          style={{ fontSize: density.chip, lineHeight: `${chipRow - 8}px` }}
        >
          {label}
        </span>
      ))}
    </div>
  );
  return (
    <article
      className={`flex items-stretch border-3 border-ink bg-paper text-ink shadow-hard ${row} ${fallen ? "opacity-55 grayscale" : ""}`}
      style={{ height: density.card }}
    >
      <div className={`relative shrink-0 border-ink ${flipped ? "border-l-3" : "border-r-3"}`} style={{ width: density.portrait, background: color }}>
        <img
          src={sprite(fighterId, fallen ? "ko" : won ? "win" : "idle")}
          alt=""
          className={`absolute bottom-[-4%] left-1/2 max-w-none -translate-x-1/2 ${flipped ? "-scale-x-100" : ""}`}
          style={{ width: density.portrait * density.art }}
        />
      </div>
      <div className={`flex min-w-0 flex-1 flex-col justify-center px-[12px] ${density.below ? "gap-[5px]" : "gap-[2px]"}`}>
        <div className={`flex items-center justify-between gap-[8px] ${row}`}>
          <h2 className="shrink-0 font-bold whitespace-nowrap" style={{ fontSize: density.name, lineHeight: density.below ? 1.3 : 1.25 }}>
            {name}
          </h2>
          {!density.below && effects}
        </div>
        <HpBar hp={hp} maxHp={maxHp} color={color} density={density} flipped={flipped} label={name} />
        {charge !== null && <ChargeBar charge={fallen ? 0 : charge} height={density.charge} flipped={flipped} label={name} />}
        {density.below && effects}
      </div>
    </article>
  );
}

const fill = (share: number, flipped: boolean): CSSProperties => ({
  transform: `scaleX(${Math.max(0, Math.min(1, share))})`,
  transformOrigin: flipped ? "right" : "left",
});

function HpBar({ color, density, flipped, hp, label, maxHp }: { hp: number; maxHp: number; color: string; density: Density; flipped: boolean; label: string }) {
  const share = hp / maxHp;
  return (
    <div
      className="relative border-3 border-ink bg-putty"
      style={{ height: density.hp }}
      role="meter"
      aria-label={`พลังชีวิต ${label}`}
      aria-valuemin={0}
      aria-valuemax={maxHp}
      aria-valuenow={Math.max(0, hp)}
    >
      {/* What was just lost drains a moment later. */}
      <div className="absolute inset-0 bg-ink/45 transition-transform delay-200 duration-500 ease-snap" style={fill(share, flipped)} />
      <div className="absolute inset-0 transition-transform duration-100 ease-snap" style={{ ...fill(share, flipped), background: color }} />
      <span
        className={`absolute inset-y-0 flex items-center font-black text-white tabular-nums [paint-order:stroke] [-webkit-text-stroke:5px_var(--color-ink)] ${flipped ? "left-[8px]" : "right-[8px]"}`}
        style={{ fontSize: density.hpText }}
      >
        {Math.max(0, hp)}
      </span>
    </div>
  );
}

function ChargeBar({ charge, flipped, height, label }: { charge: number; height: number; flipped: boolean; label: string }) {
  return (
    <div
      className="relative border-2 border-ink bg-putty"
      style={{ height }}
      role="meter"
      aria-label={`เกจสกิล ${label}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(charge * 100)}
    >
      <div className={`absolute inset-0 transition-transform duration-100 ease-linear ${charge >= 1 ? "bg-marigold" : "bg-marigold/75"}`} style={fill(charge, flipped)} />
    </div>
  );
}

function Pips({ count, height, label, max, size }: { label: string; count: number; max: number; size: number; height: number }) {
  return (
    <span className="flex shrink-0 items-center gap-[3px] font-bold whitespace-nowrap" style={{ fontSize: size, height }} aria-label={`${label} ${count} จาก ${max}`}>
      <span className="mr-[3px]">{label}</span>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`rotate-45 border-2 border-ink ${i < count ? "bg-marigold" : "bg-putty"}`} style={{ width: size * 0.62, height: size * 0.62, marginInline: size * 0.1 }} />
      ))}
    </span>
  );
}

const TEAM_NAMES = ["ทีมแดง", "ทีมน้ำเงิน"];

/** Above the like button, over the far end of the arena. It waits for the last hit to land before it comes in. */
function Banner({ hud: { fighters, result, solo } }: { hud: HudState }) {
  if (!result) return null;
  const winners = fighters.filter(({ teamId }) => teamId === result.winnerTeamId);
  const winner = winners.length === 0 ? "เสมอ" : `${solo ? winners[0]!.name : TEAM_NAMES[result.winnerTeamId!]}ชนะ`;
  const color = winners.length === 0 ? "var(--color-paper)" : teamColor(result.winnerTeamId!);
  return (
    <div className="absolute top-[560px] left-[40px] w-[1000px] -rotate-3 animate-banner" role="status">
      <div className="relative flex h-[232px] items-center border-5 border-ink shadow-hard halftone" style={{ backgroundColor: color }}>
        <div className="flex shrink-0 pl-[20px]">
          {winners.map(({ entityId, fighterId }) => (
            <img key={entityId} src={sprite(fighterId, "win")} alt="" className="mt-[-70px] w-[250px] not-first:ml-[-130px]" />
          ))}
        </div>
        <div className="min-w-0 flex-1 px-[28px]">
          <p className="inline-block border-3 border-ink bg-ink px-[16px] text-[34px] leading-[50px] font-bold text-paper">
            {result.reason === "time_limit" ? "หมดเวลา" : "น็อก!"}
          </p>
          <p className={`${solo ? "text-[84px]" : "text-[66px]"} leading-[120px] font-black whitespace-nowrap text-white [paint-order:stroke] [-webkit-text-stroke:14px_var(--color-ink)]`}>{winner}</p>
        </div>
      </div>
    </div>
  );
}
