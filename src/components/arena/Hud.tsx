import type { CSSProperties } from "react";
import { teamColor } from "../../render/theme";
import { densityOf, verdictOf, type Density, type FighterStatus, type HudState } from "./hud-snapshot";

const sprite = (fighterId: string, state: string) => `/sprites/fighters/${fighterId}/${state}.png`;

const poseOf = (fallen: boolean, won: boolean) => {
  if (fallen) return "ko";
  return won ? "win" : "idle";
};

/** Everything above the arena, inside the area TikTok leaves free. */
export function Hud({ hud }: Readonly<{ hud: HudState }>) {
  const { fighters, result, ringIn, secondsLeft } = hud;
  const side = (parity: number) => fighters.filter((_, i) => i % 2 === parity);
  const density = densityOf(fighters.length);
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

function Clock({ ringIn, secondsLeft }: Readonly<Pick<HudState, "ringIn" | "secondsLeft">>) {
  const closing = ringIn === 0;
  return (
    <div className="w-[132px] border-3 border-ink bg-ink text-center text-paper shadow-hard" role="timer" aria-label={`เหลือเวลา ${secondsLeft} วินาที`}>
      <p className="text-[64px] leading-[84px] font-black tabular-nums">{secondsLeft}</p>
      <p className={`py-[3px] text-[19px] leading-[28px] font-bold tabular-nums text-ink ${closing ? "bg-warning" : "bg-paper"}`}>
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

function FighterCard({ density, fighter, flipped, won }: Readonly<CardProps>) {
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
          src={sprite(fighterId, poseOf(fallen, won))}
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

function HpBar({ color, density, flipped, hp, label, maxHp }: Readonly<{ hp: number; maxHp: number; color: string; density: Density; flipped: boolean; label: string }>) {
  const share = hp / maxHp;
  return (
    <div className="relative border-3 border-ink bg-ink" style={{ height: density.hp }}>
      <meter className="sr-only" min={0} max={maxHp} value={Math.max(0, hp)} aria-label={`พลังชีวิต ${label}`} />
      {/* What was just lost drains a moment later. */}
      <div aria-hidden="true" className="absolute inset-0 bg-paper/45 transition-transform delay-200 duration-500 ease-snap" style={fill(share, flipped)} />
      <div aria-hidden="true" className="absolute inset-0 transition-transform duration-100 ease-snap" style={{ ...fill(share, flipped), background: color }} />
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 flex items-center font-black text-white tabular-nums [paint-order:stroke] [-webkit-text-stroke:5px_var(--color-ink)] ${flipped ? "left-[8px]" : "right-[8px]"}`}
        style={{ fontSize: density.hpText }}
      >
        {Math.max(0, hp)}
      </span>
    </div>
  );
}

function ChargeBar({ charge, flipped, height, label }: Readonly<{ charge: number; height: number; flipped: boolean; label: string }>) {
  return (
    <div className="relative border-2 border-ink bg-ink" style={{ height }}>
      <meter className="sr-only" min={0} max={100} value={Math.round(charge * 100)} aria-label={`เกจสกิล ${label}`} />
      <div aria-hidden="true" className={`absolute inset-0 transition-transform duration-100 ease-linear ${charge >= 1 ? "bg-marigold" : "bg-marigold/75"}`} style={fill(charge, flipped)} />
    </div>
  );
}

function Pips({ count, height, label, max, size }: Readonly<{ label: string; count: number; max: number; size: number; height: number }>) {
  return (
    <span className="flex shrink-0 items-center gap-[3px] font-bold whitespace-nowrap" style={{ fontSize: size, height }} aria-label={`${label} ${count} จาก ${max}`}>
      <span className="mr-[3px]">{label}</span>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`rotate-45 border-2 border-ink ${i < count ? "bg-marigold" : "bg-ink"}`} style={{ width: size * 0.62, height: size * 0.62, marginInline: size * 0.1 }} />
      ))}
    </span>
  );
}

/** Above the like button, over the far end of the arena. It waits for the last hit to land before it comes in. */
function Banner({ hud }: Readonly<{ hud: HudState }>) {
  const verdict = verdictOf(hud);
  if (!verdict) return null;
  const { reason, title, winners } = verdict;
  const color = winners.length === 0 ? "var(--color-paper)" : teamColor(winners[0]!.teamId);
  return (
    <output className="block absolute top-[560px] left-[40px] w-[1000px] -rotate-3 animate-banner">
      <span className="relative flex h-[232px] items-center border-5 border-ink shadow-hard halftone" style={{ backgroundColor: color }}>
        <span className="flex shrink-0 pl-[20px]">
          {winners.map(({ entityId, fighterId }) => (
            <img key={entityId} src={sprite(fighterId, "win")} alt="" className="mt-[-70px] w-[250px] not-first:ml-[-130px]" />
          ))}
        </span>
        <span className="block min-w-0 flex-1 px-[28px]">
          <span className="inline-block border-3 border-ink bg-ink px-[16px] text-[34px] leading-[50px] font-bold text-paper">
            {reason}
          </span>
          <span className={`block ${hud.solo ? "text-[84px]" : "text-[66px]"} leading-[120px] font-black whitespace-nowrap text-white [paint-order:stroke] [-webkit-text-stroke:14px_var(--color-ink)]`}>{title}</span>
        </span>
      </span>
    </output>
  );
}
