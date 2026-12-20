/**
 * Usage: npm run balance [-- rounds [seed]]
 *
 * Plays every pair of fighters on every duel map, then smoke-tests the squad modes. The same arguments always give
 * the same result. Exits 1 if a fighter leaves the target band, or if duels time out or end at once.
 */
import { byId } from "../src/core/gas/registry";
import { checksum } from "../src/core/math/checksum";
import { createRng, nextInt } from "../src/core/math/random";
import { TICKS_PER_SECOND } from "../src/core/sim/constants";
import { createMatch, runMatch } from "../src/core/sim/match";
import { loadGameContent } from "../src/data/index";

const BAND = [0.45, 0.55] as const;
const MAX_TIMEOUT_SHARE = 0.01;
/** A duel over sooner than this was decided by one burst. */
const MIN_DUEL_SECONDS = 5;

const DUEL_MAPS = ["soi_and_mainroad_duel", "temple_fair_courtyard_duel", "zoo_lagoon_duel"];
const SQUAD_MAP = "soi_and_mainroad_squad";
const SQUAD_MATCHES = 100;

const rounds = Number(process.argv[2] ?? 30);
const seed = process.argv[3] ?? "balance";
if (!Number.isInteger(rounds) || rounds < 1) throw new Error(`rounds must be a whole number above 0, got ${process.argv[2]}`);

const { maps, rulesets, ...content } = loadGameContent();
const ids = content.roster.map(({ id }) => id);

/* ─── Playing ──────────────────────────────────────────────── */

interface Line {
  played: number;
  won: number;
  damageTaken: number;
  slams: number;
  slamDamage: number;
}

interface Tally {
  fighters: Map<string, Line>;
  /** Share of its duels each fighter won against each other one, summed. Keyed "winner>loser". */
  duels: Map<string, { played: number; won: number }>;
  seconds: number[];
  timeouts: number;
  checksums: number;
  ms: number;
}

const newTally = (): Tally => ({
  fighters: new Map(ids.map((id) => [id, { played: 0, won: 0, damageTaken: 0, slams: 0, slamDamage: 0 }])),
  duels: new Map(ids.flatMap((a) => ids.map((b) => [`${a}>${b}`, { played: 0, won: 0 }]))),
  seconds: [],
  timeouts: 0,
  checksums: 0,
  ms: 0,
});

/** Play one match and add it up. Fighters take the spawn slots in order and the teams in turn. */
function play(tally: Tally, matchSeed: string, rulesetId: string, mapId: string, lineup: string[], teams: number): void {
  const data = { ...content, ruleset: byId(rulesets, rulesetId), map: byId(maps, mapId) };
  const fighters = lineup.map((fighterId, slot) => ({ fighterId, teamId: slot % teams, spawnSlot: slot }));
  const started = performance.now();
  const { checksums, events, result } = runMatch({ seed: matchSeed, rulesetId, mapId, fighters }, data);
  tally.ms += performance.now() - started;
  tally.checksums += checksums.length;
  tally.seconds.push(result.endTick / TICKS_PER_SECOND);
  if (result.reason === "time_limit") tally.timeouts += 1;

  fighters.forEach(({ fighterId, teamId }, i) => {
    const won = result.winnerTeamId === null ? 1 / teams : Number(result.winnerTeamId === teamId);
    const line = tally.fighters.get(fighterId)!;
    line.played += 1;
    line.won += won;
    if (lineup.length === 2) {
      const duel = tally.duels.get(`${fighterId}>${lineup[1 - i]}`)!;
      duel.played += 1;
      duel.won += won;
    }
  });
  for (const event of events) {
    if (event.type !== "DAMAGE") continue;
    // Fighters get the first entity ids, in draft order. Everything after them is a summon.
    const line = tally.fighters.get(lineup[event.entityId - 1] ?? "");
    if (!line) continue;
    line.damageTaken += event.amount;
    if (event.cause !== "wall_slam") continue;
    line.slams += 1;
    line.slamDamage += event.amount;
  }
}

/**
 * Every pair meets twice a round, drafted in either order. Swapping only the sides would prove nothing: the kernel
 * replays the exact mirror image. The draft order decides who gets which random stream.
 */
function playDuels(): Tally {
  const tally = newTally();
  for (const mapId of DUEL_MAPS) {
    for (const [i, a] of ids.entries()) {
      for (const b of ids.slice(i + 1)) {
        for (let round = 0; round < rounds; round++) {
          for (const lineup of [[a, b], [b, a]]) play(tally, `${seed}:${round}`, "standard_balanced", mapId, lineup, 2);
        }
      }
    }
  }
  return tally;
}

/** Random drafts of different fighters. */
function playSquads(rulesetId: string, size: number, teams: number): Tally {
  const tally = newTally();
  const rng = createRng(`${seed}:draft`);
  for (let match = 0; match < SQUAD_MATCHES; match++) {
    const pool = [...ids];
    const lineup = Array.from({ length: size }, () => pool.splice(nextInt(rng, 0, pool.length - 1), 1)[0]!);
    play(tally, `${seed}:${match}`, rulesetId, SQUAD_MAP, lineup, teams);
  }
  return tally;
}

/* ─── Reporting ────────────────────────────────────────────── */

const percent = (share: number, digits = 1) => `${(100 * share).toFixed(digits)}%`;
const winRate = ({ won, played }: { won: number; played: number }) => won / played;

function table(rows: string[][]): void {
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  for (const row of rows) {
    console.log(row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]!) : cell.padStart(widths[i]!))).join("  "));
  }
}

function pace({ ms, seconds, timeouts }: Tally): string[] {
  const sorted = [...seconds].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.floor(share * (sorted.length - 1))]!.toFixed(1);
  const average = seconds.reduce((sum, value) => sum + value, 0) / seconds.length;
  return [String(seconds.length), average.toFixed(1), at(0), at(0.05), at(0.95), percent(timeouts / seconds.length), (ms / seconds.length).toFixed(1)];
}

const duels = playDuels();
const squads = ["standard_balanced", "chaos_tiktok"].flatMap((rulesetId) => [
  { name: `3v3 ${rulesetId}`, tally: playSquads(rulesetId, 6, 2) },
  { name: `royale ${rulesetId}`, tally: playSquads(rulesetId, 8, 8) },
]);

console.log(`\n1v1 on standard_balanced, ${DUEL_MAPS.length} maps, ${rounds} rounds, seed "${seed}"\n`);
table([
  ["fighter", "win rate", "best matchup", "", "worst matchup", "", "slams/match", "dmg/slam", "of max HP", "of damage"],
  ...content.roster.map(({ id, stats }) => {
    const line = duels.fighters.get(id)!;
    const matchups = ids
      .filter((other) => other !== id)
      .map((other) => ({ other, rate: winRate(duels.duels.get(`${id}>${other}`)!) }))
      .sort((a, b) => b.rate - a.rate);
    const [best, worst] = [matchups[0]!, matchups.at(-1)!];
    return [
      id,
      percent(winRate(line)),
      best.other,
      percent(best.rate, 0),
      worst.other,
      percent(worst.rate, 0),
      (line.slams / line.played).toFixed(2),
      (line.slamDamage / Math.max(1, line.slams)).toFixed(1),
      percent(line.slamDamage / line.played / stats.maxHp),
      percent(line.slamDamage / line.damageTaken),
    ];
  }),
]);
console.log("\nThe last four columns are Wall-Slam damage taken: per match, per slam, and as a share.\n");
table([
  ["batch", "matches", "avg s", "min s", "p5 s", "p95 s", "time_limit", "ms/match"],
  ["1v1 standard_balanced", ...pace(duels)],
  ...squads.map(({ name, tally }) => [name, ...pace(tally)]),
]);
console.log(`\nSquad smoke runs on ${SQUAD_MAP}, win rates (an even royale is ${percent(1 / ids.length)})\n`);
table([
  ["fighter", ...squads.map(({ name }) => name)],
  ...ids.map((id) => [id, ...squads.map(({ tally }) => percent(winRate(tally.fighters.get(id)!), 0))]),
]);

const HASH_SAMPLES = 1000;
const matchCount = duels.seconds.length;

/** Average cost of hashing a value, and its share of the time a duel takes. */
function hashCost(value: unknown): string {
  const started = performance.now();
  for (let i = 0; i < HASH_SAMPLES; i++) checksum(value);
  const ms = (performance.now() - started) / HASH_SAMPLES;
  return `${ms.toFixed(3)} ms (${percent((ms * duels.checksums) / duels.ms, 0)} of a duel)`;
}

const opening = createMatch(
  {
    seed,
    rulesetId: "standard_balanced",
    mapId: DUEL_MAPS[0]!,
    fighters: ids.slice(0, 2).map((fighterId, slot) => ({ fighterId, teamId: slot, spawnSlot: slot })),
  },
  { ...content, ruleset: byId(rulesets, "standard_balanced"), map: byId(maps, DUEL_MAPS[0]!) },
);
console.log(`\nA duel records ${(duels.checksums / matchCount).toFixed(0)} checksums. Each one costs, at the opening bell:`);
console.log(`     whole state    ${hashCost(opening)}`);
console.log(`     registry alone ${hashCost(opening.registry)}`);

const problems = ids
  .map((id) => ({ id, rate: winRate(duels.fighters.get(id)!) }))
  .filter(({ rate }) => rate < BAND[0] || rate > BAND[1])
  .map(({ id, rate }) => `${id} wins ${percent(rate)}, outside ${percent(BAND[0], 0)} to ${percent(BAND[1], 0)}`);
if (duels.timeouts > MAX_TIMEOUT_SHARE * matchCount) problems.push(`${duels.timeouts} duels hit the time limit`);
const shortest = Math.min(...duels.seconds);
if (shortest < MIN_DUEL_SECONDS) problems.push(`the shortest duel lasted ${shortest.toFixed(1)} s`);

const indented = problems.map((problem) => `     ${problem}`).join("\n");
console.log(problems.length > 0 ? `\nFAIL\n${indented}` : "\nPASS all 8 fighters in band");
if (problems.length > 0) process.exitCode = 1;
