import { BUTTON_PLAIN, FIELD, LABEL } from "../ui/controls";

export function SeedField({ onChange, seed }: Readonly<{ seed: string; onChange: (seed: string) => void }>) {
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const raw = new FormData(event.currentTarget).get("seed");
        const next = typeof raw === "string" ? raw.trim() : "";
        if (next) onChange(next);
      }}
    >
      <label htmlFor="seed" className={LABEL}>
        ซีด
      </label>
      <div className="flex flex-wrap gap-2">
        {/* Uncontrolled: the match restarts when the seed is submitted, not on every letter. */}
        <input key={seed} id="seed" name="seed" defaultValue={seed} maxLength={64} required autoComplete="off" className={`${FIELD} flex-1 basis-full tabular-nums sm:basis-40`} />
        <button type="submit" className={`${BUTTON_PLAIN} flex-1 sm:flex-none`}>
          ใช้ซีดนี้
        </button>
        <button type="button" className={`${BUTTON_PLAIN} flex-1 sm:flex-none`} onClick={() => onChange(Math.random().toString(36).slice(2, 8))}>
          สุ่มซีด
        </button>
      </div>
    </form>
  );
}
