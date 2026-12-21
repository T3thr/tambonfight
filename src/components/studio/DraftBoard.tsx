import { shortName } from "../../render/lineup";
import { teamColor } from "../../render/theme";
import { badgesOf } from "../../studio/badges";
import { teamName } from "../arena/hud-snapshot";
import { game, modeOf, teamOf, type MatchSetup } from "../arena/match-setup";
import { LABEL } from "../ui/controls";
import { AimArrow } from "./AimPad";
import { stickerSrc } from "./labels";

interface DraftProps {
  setup: MatchSetup;
  /** The slot that the next pick goes into. */
  slot: number;
  onSlot: (slot: number) => void;
  onPick: (fighterId: string) => void;
}

const ROSTER = game.roster.map((fighter) => {
  const { home, species } = badgesOf(fighter, game);
  return { id: fighter.id, name: shortName(fighter.nameTh), tags: [species.label, home].filter(Boolean).join(" · ") };
});
const nickname = (fighterId: string) => ROSTER.find(({ id }) => id === fighterId)!.name;

/** Choose a slot above, then a sticker below. */
export function DraftBoard({ onPick, onSlot, setup, slot }: Readonly<DraftProps>) {
  const { fighters, id: mode } = modeOf(setup.mode);
  const picks = setup.picks.slice(0, fighters);
  const seats = picks.map((fighterId, i) => ({ fighterId, i, teamId: teamOf(mode, i) }));
  const solo = mode === "royale";
  const teams = solo ? [seats] : [0, 1].map((teamId) => seats.filter((seat) => seat.teamId === teamId));

  return (
    <section aria-labelledby="draft" className="flex flex-col gap-3">
      <h2 id="draft" className={LABEL}>
        ตัวละคร
      </h2>
      <div className={solo ? "" : "grid grid-cols-2 gap-3"}>
        {teams.map((team) => (
          <div key={team[0]!.teamId} className="min-w-0">
            {!solo && (
              <p className="mb-2 flex items-center gap-2 font-bold">
                <span className="size-4 border-2 border-ink" style={{ background: teamColor(team[0]!.teamId) }} />
                {teamName(team[0]!.teamId)}
              </p>
            )}
            <div className={`grid gap-2 ${solo ? "grid-cols-4" : SEATS[team.length]}`}>
              {team.map(({ fighterId, i, teamId }) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={i === slot}
                  aria-label={`ช่อง ${i + 1} ${teamName(teamId).trim()} ${nickname(fighterId)}`}
                  onClick={() => onSlot(i)}
                  className={`min-w-0 cursor-pointer border-2 border-ink text-ink focus-ring ${i === slot ? "shadow-hard" : ""}`}
                >
                  <span className="relative flex h-24 items-end justify-center overflow-hidden" style={{ background: teamColor(teamId) }}>
                    <img src={stickerSrc(fighterId)} alt="" width={96} height={96} className={`h-24 w-full max-w-24 object-contain object-bottom ${!solo && teamId === 1 ? "-scale-x-100" : ""}`} />
                    <span className="absolute top-0 left-0 bg-ink px-1.5 text-xs leading-5 font-bold text-paper tabular-nums">{i + 1}</span>
                    {setup.launches?.[i] && (
                      <span className="absolute top-0 right-0 bg-ink p-0.5 text-paper">
                        <AimArrow aim={setup.launches[i]} className="size-4" />
                      </span>
                    )}
                  </span>
                  <span className={`block truncate px-1 leading-7 font-bold ${fighters > 4 ? "text-xs" : "text-sm"} ${i === slot ? "bg-ink text-paper" : "bg-white"}`}>{nickname(fighterId)}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <p id="draft-hint" className="text-sm text-pencil">
        กดสติกเกอร์เพื่อเปลี่ยนตัวในช่อง {slot + 1}
      </p>
      <fieldset aria-labelledby="draft-hint" className="min-w-0">
        <div className="grid grid-cols-2 gap-2 min-[420px]:grid-cols-4">
          {ROSTER.map(({ id, name, tags }) => {
            const chosen = picks[slot] === id;
            const taken = seats.filter(({ fighterId }) => fighterId === id);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={chosen}
                onClick={() => onPick(id)}
                className={`relative flex min-w-0 cursor-pointer flex-col items-center border-2 border-ink pb-2 transition-colors focus-ring ${chosen ? "bg-ink text-paper" : "bg-white text-ink hover:bg-putty"}`}
              >
                <img src={stickerSrc(id)} alt="" width={112} height={112} className="h-24 w-28 max-w-full object-contain" />
                <span className="w-full truncate px-1 text-sm leading-6 font-bold">{name}</span>
                <span className={`text-xs leading-5 ${chosen ? "text-paper/80" : "text-pencil"}`}>{tags}</span>
                <span className="absolute top-1 left-1 flex flex-col gap-1">
                  {taken.map(({ i, teamId }) => (
                    <span key={i} className="flex border-2 border-ink bg-ink text-xs leading-4 font-bold text-paper tabular-nums">
                      <span className="w-2.5" style={{ background: teamColor(teamId) }} />
                      <span className="px-1">
                        <span className="sr-only">อยู่ช่อง </span>
                        {i + 1}
                      </span>
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>
    </section>
  );
}

/** One column for each member of a team. */
const SEATS: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3" };
