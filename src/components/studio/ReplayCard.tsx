import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { teamColor } from "../../render/theme";
import type { ReplayRecord } from "../../studio/storage";
import { game, MODES } from "../arena/match-setup";
import { BUTTON_FINAL, BUTTON_MAIN, BUTTON_PLAIN } from "../ui/controls";
import { CopyLinkButton } from "./CopyLinkButton";
import { HighlightTags } from "./HighlightTags";
import { stickerSrc } from "./labels";
import { replayUrl, type Opened } from "./link";

export type ShelvedReplay = ReplayRecord & { opened: Opened };

/** Only ever rendered in a browser, after the replays have loaded, so the reader's own time zone is safe here. */
const savedAt = (time: number) => new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" }).format(time);

export function ReplayCard({ onDelete, replay }: Readonly<{ replay: ShelvedReplay; onDelete: () => void }>) {
  const { config, createdAt, id, opened, summary, title } = replay;
  const [asking, setAsking] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  // The button that had the focus is gone, so it goes to the answer that deletes nothing.
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);
  const map = game.maps.find((candidate) => candidate.id === config.mapId)?.nameTh ?? config.mapId;
  const mode = opened.ok ? MODES.find((candidate) => candidate.id === opened.setup.mode)!.label : `${config.fighters.length} ตัว`;
  // One saved by another build may name a fighter that is gone, and so is its sticker.
  const fighters = config.fighters.filter(({ fighterId }) => game.roster.some((fighter) => fighter.id === fighterId)).sort((a, b) => a.teamId - b.teamId);

  return (
    <li className="flex min-w-0 flex-col border-3 border-ink bg-paper text-ink shadow-hard">
      <div className={`flex h-24 border-b-3 border-ink ${opened.ok ? "" : "grayscale"}`}>
        {fighters.map(({ fighterId, spawnSlot, teamId }) => (
          <span key={spawnSlot} className="flex min-w-0 flex-1 items-end justify-center overflow-hidden border-ink not-first:border-l-2" style={{ background: teamColor(teamId) }}>
            <img src={stickerSrc(fighterId)} alt="" width={96} height={96} loading="lazy" className="size-24 max-w-none object-contain" />
          </span>
        ))}
      </div>

      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg leading-7 font-black">{title}</h2>
            <p className="text-sm">
              {mode} · {map}
            </p>
            <p className="truncate text-sm text-pencil tabular-nums">ซีด {config.seed}</p>
          </div>
          <p className="shrink-0 text-center">
            <span className="block text-3xl leading-9 font-black tabular-nums">{summary.highlightScore.toFixed(1)}</span>
            <span className="block text-xs leading-4 text-pencil">คะแนนฉากเด็ด</span>
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <HighlightTags analysis={summary} />
          <p className="text-sm text-pencil tabular-nums">บันทึกเมื่อ {savedAt(createdAt)}</p>
        </div>

        {opened.ok ? (
          <p className="self-start border-2 border-ink bg-marigold px-2 text-sm leading-6 font-bold">เล่นซ้ำได้ตรงทุกหมัด</p>
        ) : (
          <p className="text-sm">
            <span className="mb-1 inline-block border-2 border-ink bg-ink px-2 leading-6 font-bold text-paper">เล่นในเวอร์ชันนี้ไม่ได้</span>
            <span className="block">{opened.messageTh}</span>
          </p>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-2">
          {opened.ok && (
            <>
              <Link href={replayUrl(id)} className={`${BUTTON_MAIN} flex items-center`}>
                เปิดในสตูดิโอ
              </Link>
              <CopyLinkButton config={config} />
            </>
          )}
          {asking ? (
            <fieldset aria-label={`ลบ ${title}`} className="min-w-0">
              <div className="flex gap-2">
                <button type="button" className={BUTTON_FINAL} onClick={onDelete}>
                  ลบถาวร
                </button>
                <button ref={keep} type="button" className={BUTTON_PLAIN} onClick={() => setAsking(false)}>
                  ไม่ลบ
                </button>
              </div>
            </fieldset>
          ) : (
            <button type="button" aria-label={`ลบ ${title}`} className={BUTTON_PLAIN} onClick={() => setAsking(true)}>
              ลบ
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
