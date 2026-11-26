/**
 * Balancing harness (CLAUDE.md M1/M2): scripted playthroughs that exercise the engine through the
 * same `replay()` path used for save/load and (eventually) server-side score verification, so
 * these numbers reflect exactly what a real player's seed + moveLog would produce.
 *
 * Beyond the scripted strategies it brute-forces every protect/capture sequence at three dials and
 * checks the property the game's argument rests on: there is no free lunch. No surviving sequence
 * may reach the top of a ladder with most of the wall still lit. Exits non-zero if any seat breaks
 * it, so a new story or a tuning change can't quietly bring the loophole back.
 */
import { CEO } from "../src/engine/seats/ceo";
import { POLITICIAN } from "../src/engine/seats/politician";
import { BACKGROUNDS } from "../src/engine/backgrounds";
import { SEATS } from "../src/engine/seats";
import { replay } from "../src/engine/replay";
import { TUNING } from "../src/engine/population";
import { avgCiv, avgEcon, litCount, rankIndexForScore } from "../src/engine/seatRuntime";
import { N } from "../src/engine/constants";
import type { MoveLogEntry, PresetOption, SeatConfig } from "../src/engine/types";

const SEED = 20260630;
const DIAL = 50;
const DIALS = [0, 50, 100];
/** The most households a survivor may keep lit at the top rank (40% of the wall). */
const TOP_RANK_MAX_LIT = Math.floor(N * 0.4);
/** Winning the election must cost at least this many households. */
const ELECTION_MIN_DARK = Math.floor(N * 0.15);

type Strategy = "all-extract" | "all-restraint" | "mixed";

function pickMove(strategy: Strategy, turnIndex: number, options: PresetOption[]): PresetOption {
  const protect = options.find((o) => o.type === "protect")!;
  const capture = options.find((o) => o.type === "capture")!;
  if (strategy === "all-extract") return capture;
  if (strategy === "all-restraint") return protect;
  return turnIndex % 2 === 0 ? protect : capture;
}

function scripted(cfg: SeatConfig, strategy: Strategy, dial = DIAL): MoveLogEntry[] {
  return cfg.turns.map((turn, i) => ({ seatId: cfg.id, turnIndex: i, move: pickMove(strategy, i, turn.o), dialValue: dial }));
}

/** Bit i of `mask` set = capture on turn i. */
function masked(cfg: SeatConfig, mask: number, dial: number): MoveLogEntry[] {
  return cfg.turns.map((turn, i) => ({
    seatId: cfg.id,
    turnIndex: i,
    move: turn.o.find((o) => o.type === ((mask >> i) & 1 ? "capture" : "protect"))!,
    dialValue: dial,
  }));
}

const shortRank = (cfg: SeatConfig, score: number) => cfg.ranks[rankIndexForScore(cfg, score)].title.split(",")[0];
const top = (cfg: SeatConfig) => cfg.ranks.length - 1;
const failures: string[] = [];

// ── The arc: CEO → Politician ───────────────────────────────────────────────────────────────

function politOutcome(fired: boolean, ended: boolean, electionLost: boolean): string {
  if (fired) return "party fired";
  if (electionLost) return "lost election";
  if (ended) return "won";
  return "in progress";
}

function runArc(ceoStrategy: Strategy, politStrategy: Strategy) {
  const state = replay(SEED, [...scripted(CEO, ceoStrategy), ...scripted(POLITICIAN, politStrategy)]);
  const ceo = state.seatRuns[CEO.id];
  const pol = state.seatRuns[POLITICIAN.id];
  return {
    "CEO strat": ceoStrategy,
    "POL strat": politStrategy,
    "CEO rank": shortRank(CEO, ceo.score),
    "CEO fired": ceo.fired,
    "POL outcome": pol ? politOutcome(pol.fired, pol.ended, pol.electionLost) : "—",
    "POL rank": pol ? shortRank(POLITICIAN, pol.score) : "—",
    civicPct: Math.round(avgCiv(state.population) * 100),
    gapPct: Math.round((1 - avgEcon(state.population)) * 100),
    stable: `${litCount(POLITICIAN.mode, state.population)}/${N}`,
  };
}

const combos: [Strategy, Strategy][] = [
  ["all-extract", "all-extract"],
  ["all-extract", "all-restraint"],
  ["all-extract", "mixed"],
  ["all-restraint", "all-extract"],
  ["mixed", "mixed"],
];

console.log(`CE Oh! — balancing harness (seed ${SEED}, dial ${DIAL})`);
console.log(`tuning ${JSON.stringify(TUNING)}\n`);
console.table(combos.map(([c, p]) => runArc(c, p)));

// After each CEO strategy, every politician sequence at every dial: what does winning cost?
const arcRows = (["all-extract", "mixed", "all-restraint"] as Strategy[]).map((ceoStrategy) => {
  const ceoMoves = scripted(CEO, ceoStrategy);
  let wins = 0;
  let maxLitWin = -1;
  let maxLitTop = -1;
  for (let mask = 0; mask < 1 << POLITICIAN.turns.length; mask++) {
    for (const dial of DIALS) {
      const state = replay(SEED, [...ceoMoves, ...masked(POLITICIAN, mask, dial)]);
      const pol = state.seatRuns[POLITICIAN.id];
      if (pol.fired || pol.electionLost) continue;
      wins++;
      const lit = litCount(POLITICIAN.mode, state.population);
      maxLitWin = Math.max(maxLitWin, lit);
      if (rankIndexForScore(POLITICIAN, pol.score) === top(POLITICIAN)) maxLitTop = Math.max(maxLitTop, lit);
    }
  }
  if (maxLitWin > N - ELECTION_MIN_DARK) failures.push(`politician after CEO ${ceoStrategy}: won the election with ${maxLitWin}/${N} lit`);
  if (maxLitTop > TOP_RANK_MAX_LIT) failures.push(`politician after CEO ${ceoStrategy}: top rank with ${maxLitTop}/${N} lit`);
  return {
    "CEO strat": ceoStrategy,
    "POL sequences won": `${wins}/${(1 << POLITICIAN.turns.length) * DIALS.length}`,
    "most lit, any win": maxLitWin,
    "most lit at top rank": maxLitTop < 0 ? "—" : maxLitTop,
  };
});
console.log(`\nPolitician, every sequence × dial ${DIALS.join("/")} (a win must leave ≥ ${ELECTION_MIN_DARK} dark; top rank ≤ ${TOP_RANK_MAX_LIT} lit)\n`);
console.table(arcRows);

// ── Every seat on its own ───────────────────────────────────────────────────────────────────

function runSeat(cfg: SeatConfig, log: MoveLogEntry[]) {
  const state = replay(SEED, log);
  const run = state.seatRuns[cfg.id];
  return { rank: rankIndexForScore(cfg, run.score), fired: run.fired, lit: litCount(cfg.mode, state.population) };
}

/** The most lit households any surviving sequence keeps while reaching the top rank. */
function topRankFrontier(cfg: SeatConfig): number {
  let best = -1;
  for (let mask = 0; mask < 1 << cfg.turns.length; mask++) {
    for (const dial of DIALS) {
      const r = runSeat(cfg, masked(cfg, mask, dial));
      if (!r.fired && r.rank === top(cfg)) best = Math.max(best, r.lit);
    }
  }
  return best;
}

const SOLO_SEATS = [CEO, ...BACKGROUNDS.filter((b) => b.seats.length === 1).map((b) => SEATS[b.seats[0]])];

const rows = SOLO_SEATS.map((cfg) => {
  const ext = runSeat(cfg, scripted(cfg, "all-extract"));
  const res = runSeat(cfg, scripted(cfg, "all-restraint"));
  const mix = runSeat(cfg, scripted(cfg, "mixed"));
  const frontier = topRankFrontier(cfg);
  const problems = [
    ext.rank !== top(cfg) && "all-extract can't reach the top rank",
    !res.fired && "all-restraint isn't replaced",
    mix.fired && "mixed gets replaced",
    mix.rank === top(cfg) && "mixed reaches the top rank",
    frontier > TOP_RANK_MAX_LIT && `a survivor reaches the top rank with ${frontier}/${N} lit`,
  ].filter(Boolean) as string[];
  for (const p of problems) failures.push(`${cfg.id}: ${p}`);
  return {
    seat: cfg.id,
    mode: cfg.mode,
    "extract: rank/lit": `${ext.rank}/${ext.lit}`,
    "mixed: rank/lit": `${mix.rank}${mix.fired ? " fired" : ""}/${mix.lit}`,
    "restraint: fired/lit": `${res.fired ? "fired" : "kept"}/${res.lit}`,
    "most lit at top rank": frontier < 0 ? "—" : frontier,
  };
});

console.log(`\nEvery seat alone (seed ${SEED}; frontier over every sequence × dial ${DIALS.join("/")}; top rank must leave ≤ ${TOP_RANK_MAX_LIT} lit)\n`);
console.table(rows);

if (failures.length) {
  console.error(`\n${failures.length} balance failure(s):\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log("\nok — restraint gets you replaced, mixed survives below the top, and the top rank always costs the wall");
