import { useState } from "react";
import { useStudio } from "../../studio/store";
import { game, modeOf, MODES, type ArenaMatch } from "../arena/match-setup";
import { Choice } from "../ui/controls";
import { AimPad } from "./AimPad";
import { CopyLinkButton } from "./CopyLinkButton";
import { DraftBoard } from "./DraftBoard";
import { SeedField } from "./SeedField";
import { SynergyPanel } from "./SynergyPanel";

const nameOf = (mapId: string) => game.maps.find(({ id }) => id === mapId)!.nameTh;

/** Tab 1: who fights whom, where, by which rules and from which seed. */
export function MatchTab({ match }: Readonly<{ match: ArenaMatch }>) {
  const setup = useStudio((state) => state.setup);
  const change = useStudio((state) => state.changeSetup);
  const [chosen, setChosen] = useState(0);
  const mode = modeOf(setup.mode);
  // A smaller mode may have taken the chosen slot away.
  const slot = Math.min(chosen, mode.fighters - 1);

  return (
    <div className="flex flex-col gap-6">
      <Choice label="โหมด" columns={4} value={setup.mode} options={MODES.map(({ id, label }) => ({ value: id, label }))} onChange={(id) => change({ mode: id })} />
      <DraftBoard setup={setup} slot={slot} onSlot={setChosen} onPick={(fighterId) => change({ picks: setup.picks.map((id, i) => (i === slot ? fighterId : id)) })} />
      <div className="grid gap-6 sm:grid-cols-2">
        <SynergyPanel match={match} />
        <AimPad entry={match.lineup[slot]!} slot={slot} launches={setup.launches} onChange={(launches) => change({ launches })} />
      </div>
      <Choice label="แมพ" columns={1} value={setup.mapId} options={mode.maps.map((id) => ({ value: id, label: nameOf(id) }))} onChange={(mapId) => change({ mapId })} />
      <Choice label="กติกา" columns={2} value={setup.rulesetId} options={game.rulesets.map(({ id, nameTh }) => ({ value: id, label: nameTh }))} onChange={(rulesetId) => change({ rulesetId })} />
      <SeedField seed={setup.seed} onChange={(seed) => change({ seed })} />
      <div className="flex flex-col gap-2 border-t-3 border-ink pt-5">
        <CopyLinkButton config={match.config} />
        <p className="text-sm text-pencil">เพื่อนเปิดลิงก์แล้วจะได้แมตช์เดียวกันทุกหมัด ทั้งตัวละคร มุมเปิด แมพ และซีด</p>
      </div>
    </div>
  );
}
