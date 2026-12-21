"use client";

import { useMemo, useState } from "react";
import { shortName } from "../../render/lineup";
import { BUTTON_MAIN, BUTTON_PLAIN, Choice, FIELD, LABEL, Toggle } from "../ui/controls";
import { ArenaView } from "./ArenaView";
import { buildMatch, changeSetup, DEFAULT_SETUP, game, modeOf, MODES, type MatchSetup } from "./match-setup";

const SPEEDS = [0.5, 1, 2];
/** Every pick slot the largest mode has, so a select keeps its key whatever fighter is in it. */
const SLOTS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

/** A test bench for the arena: pick a seeded match, run it and look closely. Clips are made in /studio. */
export function ArenaHarness() {
  const [setup, setSetup] = useState(DEFAULT_SETUP);
  const [round, setRound] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [steps, setSteps] = useState(0);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [intro, setIntro] = useState(true);
  const [sound, setSound] = useState(true);

  // A new round is a new match from the same setup.
  const match = useMemo(() => buildMatch(setup), [setup, round]);
  const controls = useMemo(() => ({ playing, speed, steps, intro, sound }), [playing, speed, steps, intro, sound]);

  const change = (part: Partial<MatchSetup>) => setSetup((now) => changeSetup(now, part));
  const mode = modeOf(setup.mode);
  const pick = (slot: number, fighterId: string) => change({ picks: setup.picks.map((id, i) => (i === slot ? fighterId : id)) });

  return (
    <div className="mx-auto grid max-w-[1080px] grid-cols-[minmax(0,1fr)] gap-6 p-4 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-8 lg:p-6">
      {/* Wide screens fit the whole 9:16 stage in the window. Phones give it their full width. */}
      <div className="mx-auto w-full lg:max-w-[calc((100dvh-48px)*9/16)]">
        <ArenaView match={match} controls={controls} showSafeZones={showSafeZones} />
      </div>

      <div className="flex flex-col gap-6 border-3 border-ink bg-paper p-5 text-ink shadow-hard">
        <section aria-label="ควบคุมการเล่น" className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-2">
            <button type="button" className={BUTTON_MAIN} onClick={() => setPlaying((now) => !now)}>
              {playing ? "หยุด" : "เล่น"}
            </button>
            <button type="button" className={BUTTON_PLAIN} disabled={playing} onClick={() => setSteps((count) => count + 1)}>
              ทีละเฟรม
            </button>
            <button type="button" className={BUTTON_PLAIN} onClick={() => setRound((count) => count + 1)}>
              เริ่มใหม่
            </button>
          </div>
          <Choice label="ความเร็ว" value={speed} options={SPEEDS.map((value) => ({ value, label: `${value}×` }))} onChange={setSpeed} />
          <div className="flex flex-col">
            <Toggle
              label="อินโทรอาเขต (1.8วิ)"
              checked={intro}
              onChange={(on) => {
                setIntro(on);
                // Switched on, the match starts over so that the intro can be seen at once.
                if (on) setRound((count) => count + 1);
              }}
            />
            <Toggle label="เสียง SFX" checked={sound} onChange={setSound} />
            <Toggle label="แสดงเส้นเซฟโซน TikTok" checked={showSafeZones} onChange={setShowSafeZones} />
          </div>
        </section>

        <div className="curb -mx-5 h-3" />

        <section aria-label="จัดแมตช์" className="flex flex-col gap-4">
          <Choice label="โหมด" value={setup.mode} options={MODES.map(({ id, label }) => ({ value: id, label }))} onChange={(id) => change({ mode: id })} columns={2} />
          <Choice
            label="แมพ"
            value={setup.mapId}
            options={mode.maps.map((id) => ({ value: id, label: game.maps.find((map) => map.id === id)!.nameTh }))}
            onChange={(mapId) => change({ mapId })}
            columns={1}
          />
          <Choice label="กติกา" value={setup.rulesetId} options={game.rulesets.map(({ id, nameTh }) => ({ value: id, label: nameTh }))} onChange={(rulesetId) => change({ rulesetId })} columns={2} />

          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const raw = new FormData(event.currentTarget).get("seed");
              const seed = typeof raw === "string" ? raw.trim() : "";
              if (seed) change({ seed });
            }}
          >
            <label htmlFor="seed" className={LABEL}>
              ซีด
            </label>
            <div className="flex gap-2">
              {/* Uncontrolled: the match restarts when the seed is submitted, not on every letter. */}
              <input key={setup.seed} id="seed" name="seed" defaultValue={setup.seed} maxLength={64} required autoComplete="off" className={`${FIELD} flex-1 tabular-nums`} />
              <button type="submit" className={BUTTON_PLAIN}>
                ใช้ซีดนี้
              </button>
              <button type="button" className={BUTTON_PLAIN} onClick={() => change({ seed: Math.random().toString(36).slice(2, 8) })}>
                สุ่ม
              </button>
            </div>
          </form>

          <fieldset className="min-w-0">
            <legend className={LABEL}>ตัวละคร</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {SLOTS.slice(0, mode.fighters).map((slot) => (
                <select
                  key={slot}
                  id={`fighter-slot-${slot + 1}`}
                  name={`fighter-slot-${slot + 1}`}
                  aria-label={`ตัวละครช่อง ${slot + 1}`}
                  value={setup.picks[slot]!}
                  onChange={(event) => pick(slot, event.target.value)}
                  className="min-h-11 min-w-0 border-2 border-ink bg-white px-2 focus-ring"
                >
                  {game.roster.map(({ id, nameTh }) => (
                    <option key={id} value={id}>
                      {shortName(nameTh)}
                    </option>
                  ))}
                </select>
              ))}
            </div>
          </fieldset>
        </section>
      </div>
    </div>
  );
}
