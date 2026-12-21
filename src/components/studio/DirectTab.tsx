import type { ReactNode } from "react";
import { useStudio } from "../../studio/store";
import { BUTTON_MAIN, BUTTON_PLAIN, Choice, FIELD, LABEL, Toggle } from "../ui/controls";
import type { PlaybackState } from "./use-playback";

const SPEEDS = [0.5, 1, 2];
/** A longer headline would shrink below what reads on a phone, and a longer watermark would be cut off. */
const HOOK_LETTERS = 40;
const WATERMARK_LETTERS = 24;

/** Tab 2: how the match looks and sounds as a clip. */
export function DirectTab({ playback }: Readonly<{ playback: PlaybackState }>) {
  const director = useStudio((state) => state.director);
  const change = useStudio((state) => state.changeDirector);
  const { playing, restart, setSpeed, speed, step, toggle } = playback;

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="เล่นตัวอย่าง" className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-2">
          <button type="button" className={BUTTON_MAIN} onClick={toggle}>
            {playing ? "หยุด" : "เล่น"}
          </button>
          <button type="button" className={BUTTON_PLAIN} disabled={playing} onClick={step}>
            ทีละเฟรม
          </button>
          <button type="button" className={BUTTON_PLAIN} onClick={restart}>
            เล่นใหม่
          </button>
        </div>
        <Choice label="ความเร็ว" value={speed} options={SPEEDS.map((value) => ({ value, label: `${value}×` }))} onChange={setSpeed} />
      </section>

      <div className="grid gap-x-6 gap-y-5 border-t-3 border-ink pt-5 sm:grid-cols-2">
        <Group title="ในคลิป">
          <Toggle
            label="อินโทรอาเขต (1.8วิ)"
            checked={director.intro}
            onChange={(intro) => {
              change({ intro });
              // Switched on, the match starts over so that the intro can be seen at once.
              if (intro) restart();
            }}
          />
          <Toggle label="เสียง SFX" checked={director.sound} onChange={(sound) => change({ sound })} />
          <Toggle label="แสดง HUD" checked={director.showHud} onChange={(showHud) => change({ showHud })} />
          <Toggle label="ข้อความคอมโบ" checked={director.showCallouts} onChange={(showCallouts) => change({ showCallouts })} />
          <Toggle label="คัตอินไม้ตาย" checked={director.showCutIns} onChange={(showCutIns) => change({ showCutIns })} />
        </Group>
        <Group title="เฉพาะตัวอย่าง">
          <Toggle label="เส้นเซฟโซน TikTok" checked={director.showSafeZones} onChange={(showSafeZones) => change({ showSafeZones })} />
          <p className="text-sm text-pencil">แสดงเฉพาะตัวอย่าง ไม่ติดในคลิป ใช้เช็กว่าปุ่มและแคปชันของแอปบังตรงไหน</p>
        </Group>
      </div>

      <div className="flex flex-col gap-4 border-t-3 border-ink pt-5">
        <TextField
          id="hook"
          label="พาดหัวฮุค (3 วิแรก)"
          hint="ขึ้นตอนเริ่มสู้ 3 วินาที กดเล่นใหม่เพื่อดู"
          limit={HOOK_LETTERS}
          value={director.hookHeadline}
          onChange={(hookHeadline) => change({ hookHeadline })}
        />
        <TextField id="watermark" label="ลายน้ำ" hint="มุมขวาล่างใต้สนาม เช่น ชื่อช่อง" limit={WATERMARK_LETTERS} value={director.watermark} onChange={(watermark) => change({ watermark })} />
      </div>
    </div>
  );
}

function Group({ children, title }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <fieldset className="min-w-0">
      <legend className={LABEL}>{title}</legend>
      <div className="mt-1 flex flex-col">{children}</div>
    </fieldset>
  );
}

interface TextFieldProps {
  id: string;
  label: string;
  hint: string;
  limit: number;
  value: string;
  onChange: (value: string) => void;
}

function TextField({ hint, id, label, limit, onChange, value }: Readonly<TextFieldProps>) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={LABEL}>
          {label}
        </label>
        <span className="text-sm text-pencil tabular-nums">
          {value.length}/{limit} ตัวอักษร
        </span>
      </div>
      <input id={id} value={value} maxLength={limit} autoComplete="off" aria-describedby={`${id}-hint`} onChange={(event) => onChange(event.target.value)} className={FIELD} />
      <p id={`${id}-hint`} className="text-sm text-pencil">
        {hint}
      </p>
    </div>
  );
}
