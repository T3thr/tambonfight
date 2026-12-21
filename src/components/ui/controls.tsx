import type { ReactNode } from "react";

const BUTTON = "min-h-11 cursor-pointer border-2 border-ink px-3 py-1 text-center font-bold transition-colors focus-ring disabled:cursor-not-allowed";
/** Plain buttons, and links that do a button's job. */
export const BUTTON_PLAIN = `${BUTTON} bg-white text-ink hover:bg-putty disabled:text-pencil disabled:hover:bg-white`;
/** The one thing to press in its section. */
export const BUTTON_MAIN = `${BUTTON} bg-marigold text-ink hover:bg-[#ffc04d] disabled:bg-putty disabled:hover:bg-putty`;
/** For what cannot be undone. */
export const BUTTON_FINAL = `${BUTTON} bg-ink text-paper hover:bg-asphalt`;
export const LABEL = "text-sm font-bold text-pencil";
export const FIELD = "min-h-11 min-w-0 border-2 border-ink bg-white px-3 focus-ring";
export const TEXT_LINK = "underline underline-offset-4 focus-ring";

export function Toggle({ checked, label, onChange }: Readonly<{ label: string; checked: boolean; onChange: (checked: boolean) => void }>) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 font-bold">
      <input type="checkbox" className="size-5 shrink-0 accent-ink focus-ring" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

const COLUMNS = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-2 sm:grid-cols-4" };
/** One cell of a segmented control, for a radio button or a checkbox inside it. */
export const segment = (chosen: boolean) =>
  `flex min-h-11 cursor-pointer items-center justify-center border-2 border-ink px-3 py-1 text-center font-bold transition-colors focus-ring has-disabled:cursor-not-allowed ${chosen ? "bg-ink text-paper" : "bg-white hover:bg-putty has-disabled:text-pencil has-disabled:hover:bg-white"}`;

interface ChoiceProps<T extends string | number> {
  /** Also the name of the radio group, so no two on a page may share one. */
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  columns?: keyof typeof COLUMNS;
}

/** Radio buttons that look like one segmented control. */
export function Choice<T extends string | number>({ columns = 3, label, onChange, options, value }: Readonly<ChoiceProps<T>>) {
  return (
    <fieldset className="min-w-0">
      <legend className={LABEL}>{label}</legend>
      <div className={`mt-2 grid gap-2 ${COLUMNS[columns]}`}>
        {options.map((option) => (
          <label key={option.value} className={segment(option.value === value)}>
            <input type="radio" name={label} className="sr-only" checked={option.value === value} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Filled like the charge bar of the HUD: marigold on an ink track. */
export function ProgressBar({ label, percent }: Readonly<{ label: string; percent: number }>) {
  return (
    <div className="relative h-4 border-2 border-ink bg-ink">
      <progress className="sr-only" max={100} value={percent} aria-label={label} />
      <div aria-hidden="true" className="h-full origin-left bg-marigold" style={{ transform: `scaleX(${percent / 100})` }} />
    </div>
  );
}
