import Link from "next/link";
import { loadGameContent } from "../data/index";

const { roster } = loadGameContent();

/** Still a doorstep: the arena bench is open, and the studio follows in M4. */
export default function Home() {
  return (
    <main className="flex min-h-dvh flex-col justify-center gap-10 py-10">
      <div className="mx-auto flex w-full max-w-[1080px] flex-wrap items-end justify-between gap-6 px-6">
        <div>
          <h1 className="text-7xl leading-tight font-black text-paper sm:text-8xl">ตำบลไฟต์</h1>
          <p className="mt-2 text-xl leading-relaxed text-balance text-paper/80">จับตัวตึงประจำตำบลลงสนาม แล้วให้แรงเหวี่ยงตัดสินว่าใครแน่</p>
        </div>
        <Link href="/arena" className="border-3 border-ink bg-marigold px-8 py-3 text-2xl font-bold text-ink shadow-hard transition-colors focus-ring hover:bg-[#ffc04d]">
          เปิดสนาม
        </Link>
      </div>

      {/* The launch roster, waiting on the curb. */}
      <div>
        <ul className="mx-auto grid max-w-[1080px] grid-cols-4 px-4 lg:grid-cols-8">
          {roster.map(({ id, nameTh }) => (
            <li key={id}>
              <img src={`/sprites/fighters/${id}/idle.png`} alt={nameTh} width={512} height={512} className="-mb-[11%] h-auto w-full" />
            </li>
          ))}
        </ul>
        <div className="curb h-5" />
      </div>

      <footer className="mx-auto w-full max-w-[1080px] px-6 text-sm text-paper/70">ตัวละครและสถานที่ทั้งหมดเป็นเรื่องสมมติเพื่อความบันเทิง (Parody)</footer>
    </main>
  );
}
