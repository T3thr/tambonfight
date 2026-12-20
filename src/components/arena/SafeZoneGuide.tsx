import { SAFE, STAGE } from "../../render/layout";

const COVERED = [
  { label: "แท็บและช่องค้นหา", top: 0, left: 0, width: STAGE.width, height: SAFE.top },
  { label: "แคปชันและเพลง", top: SAFE.bottom, left: 0, width: STAGE.width, height: STAGE.height - SAFE.bottom },
  { label: "ปุ่มไลก์", top: SAFE.railY, left: SAFE.railX, width: STAGE.width - SAFE.railX, height: SAFE.bottom - SAFE.railY },
];

/** What TikTok puts over the clip. For checking the layout only, never part of an export. */
export function SafeZoneGuide() {
  return (
    <div aria-hidden>
      {COVERED.map(({ label, ...area }) => (
        <div key={label} className="absolute flex items-center justify-center bg-vermilion/35 text-center text-[26px] leading-[38px] font-bold text-white outline-4 -outline-offset-4 outline-vermilion" style={area}>
          <span className="bg-ink px-[10px]">{label}</span>
        </div>
      ))}
      <svg className="absolute inset-0" width={STAGE.width} height={STAGE.height}>
        <path
          d={`M3 ${SAFE.top + 3} H${STAGE.width - 3} V${SAFE.railY - 3} H${SAFE.railX - 3} V${SAFE.bottom - 3} H3Z`}
          fill="none"
          stroke="var(--color-marigold)"
          strokeWidth={6}
          strokeDasharray="28 18"
        />
      </svg>
    </div>
  );
}
