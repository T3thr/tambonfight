import Link from "next/link";
import { useState } from "react";
import type { DirectorOptions } from "../../studio/director";
import { analyzeMatch } from "../../studio/seed-scout";
import { saveReplay } from "../../studio/storage";
import { useStudio } from "../../studio/store";
import type { ArenaMatch } from "../arena/match-setup";
import { BUTTON_PLAIN, TEXT_LINK } from "../ui/controls";
import { matchTitle } from "./labels";

interface Saved {
  match: ArenaMatch;
  director: DirectorOptions;
  outcome: "saving" | "saved" | "no_storage" | "failed";
}

/** Keeps the match and how it was directed in this browser. What it says holds until either one changes. */
export function SaveReplayCard({ match }: Readonly<{ match: ArenaMatch }>) {
  const director = useStudio((state) => state.director);
  const [last, setLast] = useState<Saved | null>(null);
  const outcome = last?.match === match && last.director === director ? last.outcome : null;

  const save = async () => {
    const finish = (result: Saved["outcome"]) => setLast({ match, director, outcome: result });
    finish("saving");
    try {
      const id = await saveReplay({ title: matchTitle(match), config: match.config, directorOptions: director, summary: analyzeMatch(match.config, match.content) });
      finish(id === null ? "no_storage" : "saved");
    } catch {
      finish("failed");
    }
  };

  return (
    <section aria-labelledby="save" className="flex flex-col gap-3">
      <div>
        <h2 id="save" className="text-xl leading-8 font-black">
          เก็บไว้ทำต่อ
        </h2>
        <p className="text-sm text-pencil">เก็บแมตช์กับการตั้งค่าคลิปไว้ในเบราว์เซอร์นี้ ไม่ได้เก็บไฟล์วิดีโอ</p>
      </div>
      <button type="button" className={BUTTON_PLAIN} disabled={outcome === "saving" || outcome === "saved"} onClick={() => void save()}>
        {outcome === "saved" ? "บันทึกแล้ว" : "บันทึกรีเพลย์"}
      </button>
      <output className="block text-sm">
        {outcome === "saved" && (
          <Link href="/replays" className={`${TEXT_LINK} font-bold`}>
            ไปดูรีเพลย์ที่บันทึก
          </Link>
        )}
        {outcome === "no_storage" && "เบราว์เซอร์นี้ไม่มีที่เก็บข้อมูล บันทึกไม่ได้ ลองคัดลอกลิงก์ท้าสู้เก็บไว้แทน"}
        {outcome === "failed" && "บันทึกไม่สำเร็จ พื้นที่ของเบราว์เซอร์อาจเต็ม ลองลบรีเพลย์เก่าก่อน"}
      </output>
    </section>
  );
}
