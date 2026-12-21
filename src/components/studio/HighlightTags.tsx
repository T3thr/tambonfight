import type { MatchAnalysis } from "../../studio/seed-scout";
import { HIGHLIGHTS, seconds } from "./labels";

/** How long a match runs and which highlights it has. */
export function HighlightTags({ analysis }: Readonly<{ analysis: MatchAnalysis }>) {
  return (
    <ul className="flex flex-wrap items-center gap-1 text-xs leading-5">
      <li className="mr-1 text-sm tabular-nums">{seconds(analysis.durationSeconds)}</li>
      {HIGHLIGHTS.filter(({ flag }) => analysis[flag]).map(({ flag, label }) => (
        <li key={flag} className="border border-ink bg-white px-1.5 text-ink">
          {label}
        </li>
      ))}
    </ul>
  );
}
