"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { deleteReplay, listReplays } from "../../studio/storage";
import { BUTTON_MAIN, BUTTON_PLAIN } from "../ui/controls";
import { openReplay } from "./link";
import { ReplayCard, type ShelvedReplay } from "./ReplayCard";

type Shelf = { step: "loading" } | { step: "failed" } | { step: "ready"; replays: ShelvedReplay[] };

/** Every match saved in this browser, newest first. The server renders the empty shelf, since only the browser has them. */
export function ReplaysView() {
  const [shelf, setShelf] = useState<Shelf>({ step: "loading" });
  const [deleteFailed, setDeleteFailed] = useState(false);

  useEffect(() => {
    let left = false;
    listReplays().then(
      (records) => !left && setShelf({ step: "ready", replays: records.map((record) => ({ ...record, opened: openReplay(record) })) }),
      () => !left && setShelf({ step: "failed" }),
    );
    return () => {
      left = true;
    };
  }, []);

  const remove = async (id: number) => {
    setDeleteFailed(false);
    try {
      await deleteReplay(id);
      setShelf((now) => (now.step === "ready" ? { ...now, replays: now.replays.filter((replay) => replay.id !== id) } : now));
    } catch {
      setDeleteFailed(true);
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 lg:px-6">
      {shelf.step === "loading" && (
        <p role="status" className="py-10 text-paper/80">
          กำลังเปิดรีเพลย์ในเบราว์เซอร์นี้
        </p>
      )}
      {shelf.step === "failed" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-3 border-ink bg-paper p-4 text-ink shadow-hard">
          <p>เปิดที่เก็บรีเพลย์ของเบราว์เซอร์ไม่ได้ อาจเพราะอยู่ในโหมดไม่ระบุตัวตน</p>
          <button type="button" className={BUTTON_PLAIN} onClick={() => window.location.reload()}>
            ลองใหม่
          </button>
        </div>
      )}
      {deleteFailed && (
        <p role="alert" className="mb-4 border-3 border-ink bg-paper p-4 text-ink shadow-hard">
          ลบไม่สำเร็จ ลองโหลดหน้านี้ใหม่แล้วลบอีกครั้ง
        </p>
      )}
      {shelf.step === "ready" &&
        (shelf.replays.length > 0 ? (
          <ul className="grid gap-5 lg:grid-cols-2">
            {shelf.replays.map((replay) => (
              <ReplayCard key={replay.id} replay={replay} onDelete={() => void remove(replay.id)} />
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-start gap-4 border-3 border-ink bg-paper p-6 text-ink shadow-hard sm:p-8">
            <h2 className="text-2xl leading-9 font-black">ยังไม่มีรีเพลย์ในเบราว์เซอร์นี้</h2>
            <p className="max-w-[52ch]">จัดแมตช์ในสตูดิโอ แล้วกดบันทึกรีเพลย์ในแท็บคัดฉาก & ส่งออก แมตช์กับการตั้งค่าคลิปจะมาอยู่ที่นี่</p>
            <Link href="/studio" className={`${BUTTON_MAIN} flex items-center px-5`}>
              ไปจัดแมตช์ในสตูดิโอ
            </Link>
          </div>
        ))}
    </div>
  );
}
