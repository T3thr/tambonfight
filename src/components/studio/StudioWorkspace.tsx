"use client";

import { useEffect, useMemo, useRef, type KeyboardEvent, type ReactNode } from "react";
import { stopScout } from "../../studio/scout-session";
import { useStudio, type StudioTab } from "../../studio/store";
import { ArenaView } from "../arena/ArenaView";
import { buildMatch } from "../arena/match-setup";
import { BUTTON_PLAIN } from "../ui/controls";
import { DirectTab } from "./DirectTab";
import { ExportCard } from "./ExportCard";
import { MatchTab } from "./MatchTab";
import { SaveReplayCard } from "./SaveReplayCard";
import { ScoutCard } from "./ScoutCard";
import { useClipExport } from "./use-clip-export";
import { usePlayback } from "./use-playback";
import { useStudioQuery } from "./use-studio-query";

/** In two parts, because a browser breaks Thai wherever it likes and a phone has room for half. */
const TABS: { id: StudioTab; label: [string, string] }[] = [
  { id: "match", label: ["จัดแมตช์ &", "แมพ"] },
  { id: "direct", label: ["กำกับคลิป &", "อินโทร"] },
  { id: "export", label: ["คัดฉาก &", "ส่งออก"] },
];

/** The studio: the live 9:16 preview beside a deck of three tabs. What they share is in the store. */
export function StudioWorkspace() {
  const setup = useStudio((state) => state.setup);
  const director = useStudio((state) => state.director);
  const playback = usePlayback();
  const query = useStudioQuery();
  const clip = useClipExport(director.sound);
  const exporting = clip.status.step === "running";

  // A new round is a new match from the same setup.
  const { playing, round, speed, steps } = playback;
  const match = useMemo(() => buildMatch(setup), [setup, round]);
  const { intro, sound } = director;
  const controls = useMemo(() => ({ playing, speed, steps, intro, sound }), [playing, speed, steps, intro, sound]);

  useEffect(() => stopScout, []);

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-4 lg:px-6">
      {query.messageTh && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-3 border-ink bg-paper p-4 text-ink shadow-hard">
          <p className="min-w-0 flex-1 basis-60">
            <span className="block font-bold">เปิดแมตช์นี้ไม่ได้</span>
            {query.messageTh}
          </p>
          <button type="button" className={BUTTON_PLAIN} onClick={query.dismiss}>
            ปิดข้อความ
          </button>
        </div>
      )}

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
        {/* As tall as the window allows. On a phone it leaves room to see that the deck is there. */}
        <div className="relative mx-auto w-full max-w-[calc(62dvh*9/16)] shrink-0 lg:sticky lg:top-4 lg:mx-0 lg:w-[calc((100dvh-104px)*9/16)] lg:max-w-[440px]">
          <ArenaView match={match} controls={controls} showSafeZones={director.showSafeZones} director={director} paused={exporting} />
          {exporting && <p className="absolute inset-x-0 bottom-0 bg-ink px-3 py-2 text-center text-sm font-bold text-paper">ตัวอย่างพักไว้ระหว่างส่งออก</p>}
        </div>

        <div className="min-w-0 flex-1 text-ink">
          <TabList />
          <div className="border-3 border-ink bg-paper p-4 shadow-hard sm:p-6">
            <Panel id="match" locked={exporting}>
              <MatchTab match={match} />
            </Panel>
            <Panel id="direct" locked={exporting}>
              <DirectTab playback={playback} />
            </Panel>
            <Panel id="export">
              <div className="flex flex-col gap-6">
                <fieldset disabled={exporting} className="min-w-0">
                  <ScoutCard />
                </fieldset>
                <div className="curb -mx-4 h-3 sm:-mx-6" />
                <ExportCard clip={clip} match={match} />
                <div className="border-t-3 border-ink" />
                <SaveReplayCard match={match} />
              </div>
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Tabs as on a ring binder: the open one is part of the page under it. */
function TabList() {
  const tab = useStudio((state) => state.tab);
  const setTab = useStudio((state) => state.setTab);
  const list = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent) => {
    const now = TABS.findIndex(({ id }) => id === tab);
    const next = { ArrowRight: (now + 1) % TABS.length, ArrowLeft: (now + TABS.length - 1) % TABS.length, Home: 0, End: TABS.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setTab(TABS[next]!.id);
    list.current!.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]!.focus();
  };

  return (
    <div ref={list} role="tablist" tabIndex={-1} aria-label="ขั้นตอนทำคลิป" className="relative -mb-[3px] grid grid-cols-3 gap-1 sm:gap-2" onKeyDown={onKeyDown}>
      {TABS.map(({ id, label }, i) => {
        const open = id === tab;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={open}
            aria-controls={`panel-${id}`}
            tabIndex={open ? 0 : -1}
            onClick={() => setTab(id)}
            className={`flex min-h-14 cursor-pointer flex-col items-start justify-center border-3 border-ink px-2 py-1 text-left text-sm leading-5 font-bold transition-colors focus-ring sm:flex-row sm:items-center sm:justify-start sm:gap-3 sm:px-4 sm:text-base ${open ? "border-b-paper bg-paper text-ink" : "bg-ink text-paper hover:bg-asphalt"}`}
          >
            <span className="font-black tabular-nums sm:text-2xl">{i + 1}</span>
            <span>
              {label[0]} <span className="whitespace-nowrap">{label[1]}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** All three stay mounted, so a search, an export and half-typed text outlive a look at another tab. */
function Panel({ children, id, locked = false }: Readonly<{ id: StudioTab; locked?: boolean; children: ReactNode }>) {
  const open = useStudio((state) => state.tab === id);
  return (
    <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={!open}>
      {locked && <p className="mb-5 border-2 border-ink bg-white p-3 text-sm">กำลังส่งออกคลิป แก้ต่อได้เมื่อเสร็จหรือกดยกเลิกในแท็บคัดฉาก & ส่งออก</p>}
      <fieldset disabled={locked} className="min-w-0">
        {children}
      </fieldset>
    </div>
  );
}
