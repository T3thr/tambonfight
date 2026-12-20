import type { Vec2 } from "../../core/math/vec2";
import { shortName, type LineupEntry } from "../../render/lineup";
import type { MatchSetup } from "../arena/match-setup";
import { BUTTON_PLAIN, LABEL, TEXT_LINK } from "../ui/controls";

type Launches = NonNullable<MatchSetup["launches"]>;

const D = Math.SQRT1_2;
/** Unit vectors in the world's axes, where y points down. The middle of the pad has none: the seed decides. */
export const AIMS: ({ label: string } & Vec2)[] = [
  { label: "ซ้ายบน", x: -D, y: -D },
  { label: "ขึ้น", x: 0, y: -1 },
  { label: "ขวาบน", x: D, y: -D },
  { label: "ซ้าย", x: -1, y: 0 },
  { label: "ขวา", x: 1, y: 0 },
  { label: "ซ้ายล่าง", x: -D, y: D },
  { label: "ลง", x: 0, y: 1 },
  { label: "ขวาล่าง", x: D, y: D },
];

interface AimPadProps {
  entry: LineupEntry;
  slot: number;
  launches: MatchSetup["launches"];
  onChange: (launches: Launches) => void;
}

/** The direction the chosen slot sets off in. */
export function AimPad({ entry, launches = {}, onChange, slot }: AimPadProps) {
  const aim = launches[slot];
  const matches = ({ x, y }: Vec2) => aim !== undefined && aim.x === x && aim.y === y;
  // A challenge link may bring any angle.
  const now = aim ? (AIMS.find(matches)?.label ?? "ตามมุมในลิงก์") : "สุ่มจากซีด";
  const arrow = (direction: (typeof AIMS)[number]) => (
    <button
      key={direction.label}
      type="button"
      aria-pressed={matches(direction)}
      aria-label={`พุ่ง${direction.label}`}
      onClick={() => onChange({ ...launches, [slot]: { x: direction.x, y: direction.y } })}
      className={`flex size-11 cursor-pointer items-center justify-center border-2 border-ink transition-colors focus-ring ${matches(direction) ? "bg-ink text-paper" : "bg-white text-ink hover:bg-putty"}`}
    >
      <AimArrow aim={direction} className="size-5" />
    </button>
  );
  return (
    <section aria-labelledby="aim" className="min-w-0">
      <h2 id="aim" className={LABEL}>
        มุมเปิดของช่อง {slot + 1}
      </h2>
      <div className="mt-2 flex items-start gap-4">
        <div className="grid shrink-0 grid-cols-3 gap-1">
          {AIMS.slice(0, 4).map(arrow)}
          <span className="flex size-11 items-center justify-center" aria-hidden>
            {aim ? <AimArrow aim={aim} className="size-8 text-ink" /> : <span className="size-3 rotate-45 border-2 border-ink" />}
          </span>
          {AIMS.slice(4).map(arrow)}
        </div>
        <div className="flex min-w-0 flex-col items-start gap-2 text-sm">
          <p aria-live="polite">
            <span className="block font-bold">{shortName(entry.fighter.nameTh)}</span>
            {now}
          </p>
          <button type="button" className={BUTTON_PLAIN} disabled={!aim} onClick={() => onChange({ ...launches, [slot]: undefined })}>
            สุ่มจากซีด
          </button>
          {Object.entries(launches).some(([other, set]) => set && Number(other) !== slot) && (
            <button type="button" className={`min-h-6 cursor-pointer text-left ${TEXT_LINK}`} onClick={() => onChange({})}>
              ล้างมุมทุกช่อง
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function AimArrow({ aim, className }: { aim: Vec2; className: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} aria-hidden style={{ transform: `rotate(${(Math.atan2(aim.y, aim.x) * 180) / Math.PI}deg)` }}>
      <path d="M2 8h8V3l8 7-8 7v-5H2z" fill="currentColor" />
    </svg>
  );
}
