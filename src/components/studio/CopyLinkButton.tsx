"use client";

import { useState } from "react";
import type { MatchConfig } from "../../core/schema/match";
import { BUTTON_PLAIN, FIELD } from "../ui/controls";
import { challengeUrl } from "./link";

/** Copies a challenge link to `config`. It says so until the match becomes another one, since the link is then out of date. */
export function CopyLinkButton({ config }: { config: MatchConfig }) {
  const [copy, setCopy] = useState<{ config: MatchConfig; url: string; ok: boolean } | null>(null);
  const current = copy?.config === config ? copy : null;

  const run = async () => {
    const url = challengeUrl(window.location.origin, config);
    // Missing on a plain http address, and refused where the browser has the clipboard locked.
    const ok = await Promise.resolve(navigator.clipboard?.writeText(url).then(() => true)).catch(() => false);
    setCopy({ config, url, ok: ok === true });
  };

  return (
    <>
      <button type="button" className={BUTTON_PLAIN} onClick={run}>
        {current?.ok ? "คัดลอกลิงก์แล้ว" : "คัดลอกลิงก์ท้าสู้"}
      </button>
      <span role="status" className="sr-only">
        {current?.ok ? "คัดลอกลิงก์แล้ว" : ""}
      </span>
      {current && !current.ok && (
        <label className="block text-sm">
          เบราว์เซอร์ไม่ให้คัดลอกอัตโนมัติ แตะลิงก์แล้วคัดลอกเอง{" "}
          <input readOnly value={current.url} onFocus={(event) => event.target.select()} className={`${FIELD} mt-1 w-full`} />
        </label>
      )}
    </>
  );
}
