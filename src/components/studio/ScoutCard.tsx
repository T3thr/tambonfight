import { useState } from "react";
import { startScout, stopScout } from "../../studio/scout-session";
import type { HighlightFlag, ScoutHit } from "../../studio/seed-scout";
import { useStudio } from "../../studio/store";
import { BUTTON_MAIN, BUTTON_PLAIN, Choice, LABEL, ProgressBar, segment } from "../ui/controls";
import { HighlightTags } from "./HighlightTags";
import { HIGHLIGHTS } from "./labels";

const BATCHES = [24, 60, 120];

/** Plays seeds in the background and lists the matches worth a clip. */
export function ScoutCard() {
  const scout = useStudio((state) => state.scout);
  const seed = useStudio((state) => state.setup.seed);
  const change = useStudio((state) => state.changeSetup);
  const [filters, setFilters] = useState<HighlightFlag[]>([]);
  const [count, setCount] = useState(BATCHES[1]!);
  const running = scout.status === "running";
  const flip = (flag: HighlightFlag) => setFilters((now) => (now.includes(flag) ? now.filter((other) => other !== flag) : [...now, flag]));

  return (
    <section aria-labelledby="scout" className="flex flex-col gap-4">
      <div>
        <h2 id="scout" className="text-xl leading-8 font-black">
          คัดฉากเด็ด
        </h2>
        <p className="text-sm text-pencil">ลองสู้ล่วงหน้าหลายซีดด้วยทีมและแมพชุดนี้ แล้วเรียงแมตช์ที่น่าตัดคลิปให้</p>
      </div>

      <fieldset className="min-w-0" disabled={running}>
        <legend className={LABEL}>ต้องมีครบทุกอย่างที่เลือก</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {HIGHLIGHTS.map(({ flag, label }) => (
            <label key={flag} className={segment(filters.includes(flag))}>
              <input type="checkbox" className="sr-only" checked={filters.includes(flag)} onChange={() => flip(flag)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="min-w-0" disabled={running}>
        <Choice label="จำนวนซีดที่ลอง" value={count} options={BATCHES.map((value) => ({ value, label: `${value}` }))} onChange={setCount} />
      </fieldset>

      <button type="button" className={running ? BUTTON_PLAIN : BUTTON_MAIN} onClick={() => (running ? stopScout() : void startScout({ count, filters }))}>
        {running ? "ยกเลิก" : "เริ่มคัดฉาก"}
      </button>

      {running && <ProgressBar label="ความคืบหน้าการคัดฉาก" percent={Math.round((scout.done / scout.total) * 100)} />}
      {scout.status !== "idle" && (
        <output className="block text-sm tabular-nums">
          {scout.status === "failed" ? "คัดฉากไม่สำเร็จ ลองเริ่มใหม่อีกครั้ง" : summary(scout.done, scout.total, scout.hits.length, running)}
        </output>
      )}
      {scout.hits.length > 0 && (
        <ol className="border-2 border-ink bg-white">
          {scout.hits.map((hit, i) => (
            <Hit key={hit.seed} hit={hit} rank={i + 1} used={hit.seed === seed} onUse={() => change({ seed: hit.seed })} />
          ))}
        </ol>
      )}
    </section>
  );
}

function summary(done: number, total: number, hits: number, running: boolean): string {
  if (running) return `ลองแล้ว ${done}/${total} ซีด`;
  const tried = done < total ? `หยุดที่ ${done}/${total} ซีด` : `ลองครบ ${total} ซีด`;
  return hits > 0 ? `${tried} คัดมาให้ ${hits} แมตช์` : `${tried} ยังไม่เจอแมตช์ที่ตรง ลองเลือกเงื่อนไขน้อยลงหรือเพิ่มจำนวนซีด`;
}

function Hit({ hit: { analysis, seed }, onUse, rank, used }: Readonly<{ hit: ScoutHit; rank: number; used: boolean; onUse: () => void }>) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-ink p-3 not-first:border-t-2">
      <span className="w-14 shrink-0 text-center">
        <span className="sr-only">อันดับ {rank} คะแนน </span>
        <span className="block text-2xl leading-8 font-black tabular-nums">{analysis.highlightScore.toFixed(1)}</span>
        <span aria-hidden className="block text-xs leading-4 text-pencil">
          เต็ม 100
        </span>
      </span>
      <div className="min-w-0 flex-1 basis-44">
        <p className="truncate font-bold tabular-nums">{seed}</p>
        <HighlightTags analysis={analysis} />
      </div>
      <button type="button" className={BUTTON_PLAIN} disabled={used} onClick={onUse}>
        {used ? "ใช้อยู่" : "ใช้ซีดนี้"}
      </button>
    </li>
  );
}
