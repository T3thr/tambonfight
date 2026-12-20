import type { Metadata } from "next";
import Link from "next/link";
import { ArenaHarness } from "../../components/arena/ArenaHarness";

export const metadata: Metadata = { title: "สนามทดสอบ · ตำบลไฟต์" };

export default function ArenaPage() {
  return (
    <main>
      <h1 className="sr-only">สนามทดสอบ</h1>
      <ArenaHarness />
      <footer className="mx-auto flex max-w-[1080px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pb-6 text-sm text-paper/70 lg:px-6">
        {/* Fetching it ahead would load eight stickers that this page has no use for. */}
        <Link href="/" prefetch={false} className="py-2 underline underline-offset-4 focus-ring hover:text-paper">
          กลับหน้าแรก
        </Link>
        <p>ตัวละครและสถานที่ทั้งหมดเป็นเรื่องสมมติเพื่อความบันเทิง (Parody)</p>
      </footer>
    </main>
  );
}
