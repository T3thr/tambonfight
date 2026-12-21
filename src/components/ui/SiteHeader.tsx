import Link from "next/link";

const PAGES = [
  { href: "/studio", label: "สตูดิโอ" },
  { href: "/replays", label: "รีเพลย์ที่บันทึก" },
  { href: "/arena", label: "สนามทดสอบ" },
] as const;

/** The name, where you are and where else to go. `title` is the heading of the page. */
export function SiteHeader({ current, title }: Readonly<{ current: (typeof PAGES)[number]["href"]; title: string }>) {
  return (
    <header className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 lg:px-6">
      <div className="flex items-baseline gap-3">
        {/* Fetching it ahead would load eight stickers that this page may have no use for. */}
        <Link href="/" prefetch={false} className="text-lg font-bold text-paper/80 focus-ring hover:text-paper">
          ตำบลไฟต์
        </Link>
        <h1 className="text-2xl font-black">{title}</h1>
      </div>
      <nav aria-label="หน้าอื่น" className="flex flex-wrap gap-x-5 text-sm">
        {PAGES.filter(({ href }) => href !== current).map(({ href, label }) => (
          <Link key={href} href={href} className="py-2 text-paper/80 underline underline-offset-4 focus-ring hover:text-paper">
            {label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return <footer className="mx-auto w-full max-w-[1200px] px-4 py-6 text-sm text-paper/70 lg:px-6">ตัวละครและสถานที่ทั้งหมดเป็นเรื่องสมมติเพื่อความบันเทิง (Parody)</footer>;
}
