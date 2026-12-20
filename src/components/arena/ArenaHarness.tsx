"use client";

import { useMemo, useState, type ReactNode } from "react";
import { shortName } from "../../render/lineup";
import { ArenaView } from "./ArenaView";
import { buildMatch, changeSetup, DEFAULT_SETUP, game, modeOf, MODES, type MatchSetup } from "./match-setup";

const SPEEDS = [0.5, 1, 2];

/** A test bench for the arena: pick a seeded match, run it and look closely. The real studio comes in M4. */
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
            <button type="button" className={`${BUTTON} bg-marigold hover:bg-[#ffc04d]`} onClick={() => setPlaying((now) => !now)}>
              {playing ? "หยุด" : "เล่น"}
            </button>
            <button type="button" className={`${BUTTON} bg-white hover:bg-putty disabled:text-pencil disabled:hover:bg-white`} disabled={playing} onClick={() => setSteps((count) => count + 1)}>
              ทีละเฟรม
            </button>
            <button type="button" className={`${BUTTON} bg-white hover:bg-putty`} onClick={() => setRound((count) => count + 1)}>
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
              const seed = String(new FormData(event.currentTarget).get("seed")).trim();
              if (seed) change({ seed });
            }}
          >
            <label htmlFor="seed" className={LABEL}>
              ซีด
            </label>
            <div className="flex gap-2">
              {/* Uncontrolled: the match restarts when the seed is submitted, not on every letter. */}
              <input key={setup.seed} id="seed" name="seed" defaultValue={setup.seed} maxLength={64} required autoComplete="off" className="min-h-11 min-w-0 flex-1 border-2 border-ink bg-white px-3 tabular-nums focus-ring" />
              <button type="submit" className={`${BUTTON} bg-white hover:bg-putty`}>
                ใช้ซีดนี้
              </button>
              <button type="button" className={`${BUTTON} bg-white hover:bg-putty`} onClick={() => change({ seed: Math.random().toString(36).slice(2, 8) })}>
                สุ่ม
              </button>
            </div>
          </form>

          <fieldset className="min-w-0">
            <legend className={LABEL}>ตัวละคร</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {setup.picks.slice(0, mode.fighters).map((fighterId, slot) => (
                <select
                  key={slot}
                  aria-label={`ตัวละครช่อง ${slot + 1}`}
                  value={fighterId}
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

const BUTTON = "min-h-11 cursor-pointer border-2 border-ink px-3 font-bold whitespace-nowrap text-ink transition-colors focus-ring disabled:cursor-not-allowed";
const LABEL = "text-sm font-bold text-pencil";

function Toggle({ checked, label, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 font-bold">
      <input type="checkbox" className="size-5 accent-ink focus-ring" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

interface ChoiceProps<T extends string | number> {
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  columns?: 1 | 2 | 3;
}

/** Radio buttons that look like one segmented control. */
function Choice<T extends string | number>({ columns = 3, label, onChange, options, value }: ChoiceProps<T>) {
  return (
    <fieldset className="min-w-0">
      <legend className={LABEL}>{label}</legend>
      <div className={`mt-2 grid gap-2 ${{ 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3" }[columns]}`}>
        {options.map((option) => (
          <label
            key={option.value}
            className={`flex min-h-11 cursor-pointer items-center justify-center border-2 border-ink px-3 py-1 text-center font-bold transition-colors focus-ring ${option.value === value ? "bg-ink text-paper" : "bg-white hover:bg-putty"}`}
          >
            <input type="radio" name={label} className="sr-only" checked={option.value === value} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
