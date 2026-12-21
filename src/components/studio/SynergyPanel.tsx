import { teamColor } from "../../render/theme";
import { teamName } from "../arena/hud-snapshot";
import { game, type ArenaMatch } from "../arena/match-setup";
import { LABEL } from "../ui/controls";
import { teamSynergies, type SynergyStatus } from "./synergy";

const FIRST_STEP = Math.min(...game.synergies.flatMap(({ breakpoints }) => breakpoints.map(({ count }) => count)));

/** What each team's draft earns, and how far it is from the next step. */
export function SynergyPanel({ match: { lineup } }: Readonly<{ match: ArenaMatch }>) {
  const teams = [...new Set(lineup.map(({ teamId }) => teamId))].map((teamId) => ({
    teamId,
    members: lineup.filter((entry) => entry.teamId === teamId).map(({ fighter }) => fighter),
  }));
  // Nobody can earn anything alone, so a duel or a royale gets one line and not a row for every fighter.
  const possible = teams.some(({ members }) => members.length >= FIRST_STEP);
  return (
    <section aria-labelledby="synergy" className="min-w-0">
      <h2 id="synergy" className={LABEL}>
        โบนัสทีม
      </h2>
      {possible ? (
        <div className="mt-2 flex flex-col gap-3">
          {teams.map(({ members, teamId }) => (
            <div key={teamId} className="flex gap-2">
              <span className="w-2 shrink-0 border-2 border-ink" style={{ background: teamColor(teamId) }} />
              <ul aria-label={teamName(teamId)} className="flex min-w-0 flex-wrap gap-2">
                {teamSynergies(members, game.synergies).map((synergy) => (
                  <SynergyChip key={synergy.id} synergy={synergy} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-sm text-pencil">เริ่มได้เมื่อทีมมีพวกเดียวกัน {FIRST_STEP} ตัวขึ้นไป เลือกโหมดทีมเพื่อจัดชุด</p>
      )}
    </section>
  );
}

/** Filled once reached, bold when it is the one to go for. */
function stepClass(step: number, count: number, next: number | null): string {
  if (step <= count) return "bg-ink font-bold text-paper";
  return step === next ? "bg-white font-bold" : "border-dashed bg-white text-pencil";
}

function SynergyChip({ synergy: { active, count, name, next, steps } }: Readonly<{ synergy: SynergyStatus }>) {
  const progress = [active === null ? "ยังไม่ได้โบนัส" : `ได้โบนัสขั้น ${active} ตัว`, next === null ? "ครบทุกขั้นแล้ว" : `ขั้นต่อไป ${next} ตัว`].join(" ");
  return (
    <li className={`border-2 border-ink px-2 py-1 text-sm text-ink ${active === null ? "bg-white" : "bg-marigold"}`}>
      <span className="font-bold">{name}</span> <span className="tabular-nums">{count} ตัว</span>
      <span className="sr-only"> {progress}</span>
      {/* Every step in the data: filled once reached, bold when it is the one to go for. */}
      <span aria-hidden className="mt-1 flex gap-1 text-xs leading-4 tabular-nums">
        {steps.map((step) => (
          <span key={step} className={`min-w-5 border-2 border-ink px-1 text-center ${stepClass(step, count, next)}`}>
            {step}
          </span>
        ))}
      </span>
    </li>
  );
}
