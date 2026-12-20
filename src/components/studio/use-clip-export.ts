import { useEffect, useRef, useState } from "react";
import type { DirectorOptions } from "../../studio/director";
import { exportClip, ExportError, probeExportSupport, type ExportProgress, type ExportSupport } from "../../studio/exporter";
import { exportFileName } from "../../studio/filename";
import { stopScout } from "../../studio/scout-session";
import type { ArenaMatch } from "../arena/match-setup";

export type ExportStatus =
  | { step: "idle" }
  | { step: "running"; phase: ExportProgress["phase"]; percent: number }
  | { step: "done"; name: string; bytes: number; url: string }
  | { step: "failed"; messageTh: string };

const REASONS: Record<ExportError["reason"], string> = {
  unsupported: "เบราว์เซอร์นี้สร้างวิดีโอไม่ได้ ลองเปิดสตูดิโอใน Chrome หรือ Edge เวอร์ชันล่าสุด",
  hidden: "การอัดหยุดกลางคันเพราะสลับแท็บหรือย่อหน้าต่าง ส่งออกใหม่แล้วเปิดแท็บนี้ค้างไว้จนจบ",
  audio_blocked: "เบราว์เซอร์ไม่ยอมเปิดเสียง กดส่งออกอีกครั้ง หรือปิดเสียง SFX ในแท็บกำกับคลิปก่อน",
};
export const exportMessage = (error: unknown) => (error instanceof ExportError ? REASONS[error.reason] : "ส่งออกไม่สำเร็จ ลองอีกครั้ง ถ้ายังไม่ได้ให้โหลดหน้านี้ใหม่");

/** One export at a time. It belongs to the workspace and not to its tab, so looking at another tab does not end it. */
export function useClipExport(sound: boolean) {
  const [probed, setProbed] = useState<{ sound: boolean; how: ExportSupport } | null>(null);
  const [status, setStatus] = useState<ExportStatus>({ step: "idle" });
  const run = useRef<AbortController | null>(null);
  const file = useRef<string | null>(null);

  useEffect(() => {
    let current = true;
    void probeExportSupport(sound)
      .catch((): ExportSupport => ({ mode: "unsupported" }))
      .then((how) => current && setProbed({ sound, how }));
    return () => {
      current = false;
    };
  }, [sound]);

  const release = () => {
    if (file.current) URL.revokeObjectURL(file.current);
    file.current = null;
  };
  useEffect(
    () => () => {
      run.current?.abort();
      release();
    },
    [],
  );

  // A clip without sound needs less of the browser, so an answer for the other kind is no answer.
  const support = probed?.sound === sound ? probed.how : null;

  const start = async (match: ArenaMatch, director: DirectorOptions) => {
    if (run.current || !support) return;
    const job = new AbortController();
    run.current = job;
    release();
    // Two heavy jobs at once would cost a live recording its frames.
    stopScout();
    const report = ({ phase, progress }: ExportProgress) => {
      if (job.signal.aborted) return;
      const percent = Math.floor(progress * 100);
      // An export reports every frame. Drawing the page that often would slow it down.
      setStatus((now) => (now.step === "running" && now.phase === phase && now.percent === percent ? now : { step: "running", phase, percent }));
    };
    report({ phase: "audio", progress: 0 });
    try {
      const { blob, bytes, ext } = await exportClip({ match, director, support, signal: job.signal, onProgress: report });
      if (job.signal.aborted) return;
      const [name, url] = [exportFileName(match.config, ext), URL.createObjectURL(blob)];
      file.current = url;
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setStatus({ step: "done", name, bytes, url });
    } catch (error) {
      setStatus(job.signal.aborted ? { step: "idle" } : { step: "failed", messageTh: exportMessage(error) });
    } finally {
      run.current = null;
    }
  };

  return { support, status, start, cancel: () => run.current?.abort() };
}
export type ClipExport = ReturnType<typeof useClipExport>;
