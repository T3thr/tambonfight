import type { Metadata } from "next";
import { ReplaysView } from "../../components/studio/ReplaysView";
import { SiteFooter, SiteHeader } from "../../components/ui/SiteHeader";

export const metadata: Metadata = { title: "รีเพลย์ที่บันทึก · ตำบลไฟต์", description: "แมตช์ที่บันทึกไว้ในเบราว์เซอร์นี้ เปิดต่อในสตูดิโอหรือส่งลิงก์ท้าเพื่อนได้" };

export default function ReplaysPage() {
  return (
    <main className="flex min-h-dvh flex-col">
      <SiteHeader current="/replays" title="รีเพลย์ที่บันทึก" />
      <div className="flex-1 pt-2">
        <ReplaysView />
      </div>
      <SiteFooter />
    </main>
  );
}
