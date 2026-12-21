import type { ExportProgress, ExportSupport } from "../../studio/exporter";
import { useStudio } from "../../studio/store";
import type { ArenaMatch } from "../arena/match-setup";
import { BUTTON_MAIN, BUTTON_PLAIN, ProgressBar, TEXT_LINK } from "../ui/controls";
import { megabytes } from "./labels";
import type { ClipExport } from "./use-clip-export";

const PHASES: Record<ExportProgress["phase"], string> = { audio: "เตรียมเสียง", video: "เรนเดอร์ภาพ", finalize: "รวมไฟล์" };

const MODES: Record<ExportSupport["mode"], { badge: string; style: string; note: string }> = {
  webcodecs: { badge: "WebCodecs MP4 · เฟรมเป๊ะ 60fps", style: "bg-marigold text-ink", note: "เรนเดอร์ทีละเฟรม ภาพไม่ตกแม้เครื่องช้า" },
  mediarecorder: { badge: "MediaRecorder Fallback · อัดสด อย่าสลับแท็บ", style: "bg-white text-ink", note: "ใช้เวลาเท่าความยาวคลิป เปิดแท็บนี้ค้างไว้จนอัดจบ" },
  unsupported: { badge: "เบราว์เซอร์ไม่รองรับ", style: "bg-ink text-paper", note: "ลองเปิดสตูดิโอใน Chrome หรือ Edge เวอร์ชันล่าสุด" },
};

/** Turns the match on the stage into a file. */
export function ExportCard({ clip, match }: Readonly<{ clip: ClipExport; match: ArenaMatch }>) {
  const director = useStudio((state) => state.director);
  const { cancel, start, status, support } = clip;
  const mode = support && MODES[support.mode];
  const running = status.step === "running";

  return (
    <section aria-labelledby="export" className="flex flex-col gap-4">
      <div>
        <h2 id="export" className="text-xl leading-8 font-black">
          ส่งออก 1080×1920
        </h2>
        {mode ? (
          <>
            <p className={`mt-1 inline-block border-2 border-ink px-2 py-0.5 text-sm font-bold ${mode.style}`}>{mode.badge}</p>
            <p className="mt-1 text-sm text-pencil">{mode.note}</p>
          </>
        ) : (
          <p className="mt-1 text-sm text-pencil">กำลังเช็กว่าเบราว์เซอร์นี้ส่งออกแบบไหนได้</p>
        )}
      </div>

      {running ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3 font-bold">
            <output className="block">{PHASES[status.phase]}</output>
            <span className="tabular-nums">{status.percent}%</span>
          </div>
          <ProgressBar label={PHASES[status.phase]} percent={status.percent} />
          <button type="button" className={BUTTON_PLAIN} onClick={cancel}>
            ยกเลิก
          </button>
        </div>
      ) : (
        <button type="button" className={BUTTON_MAIN} disabled={!support || support.mode === "unsupported"} onClick={() => void start(match, director)}>
          ส่งออกคลิป
        </button>
      )}

      {status.step === "done" && (
        <output className="block text-sm">
          <span className="font-bold">ได้ไฟล์แล้ว</span> <span className="break-all">{status.name}</span> <span className="tabular-nums">({megabytes(status.bytes)})</span>{" "}
          <a href={status.url} download={status.name} className={TEXT_LINK}>
            ดาวน์โหลดอีกครั้ง
          </a>
        </output>
      )}
      {status.step === "failed" && (
        <p role="alert" className="border-2 border-ink bg-white p-3 text-sm">
          {status.messageTh}
        </p>
      )}
    </section>
  );
}
