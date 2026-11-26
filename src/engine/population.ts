import type { RNG } from "./rng";
import type { Household, Mode, MoveType } from "./types";
import { N, DEATH } from "./constants";

export function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

/**
 * Every balance constant in one place, so `scripts/harness.ts` can report against them.
 *
 * The shape that matters (CLAUDE.md §2): households start unequal, a capture lands hardest on
 * the households with the least slack left, and the score only grows with how hard you pull.
 * Together those mean there is no free lunch: the households near the bottom go dark first, and
 * no sequence of moves reaches the top of the ladder with the wall still lit.
 */
export const TUNING = {
  /** Starting econ / civ: lo + span * rng(). A spread, not a band, so deaths arrive one by one. */
  startLo: 0.3,
  startSpan: 0.55,
  /** A capture's hit on the lit dimension: pull * (base + vary * rng()) * vulnerability. */
  hitBase: 0.14,
  hitVary: 0.12,
  /** Vulnerability = floor + tilt * (1 - slack): the less a household has left, the harder it falls. */
  vulnFloor: 0.55,
  vulnTilt: 1.1,
  /** Extra hit when the replacement-rule successor plays it. */
  npcHit: 0.05,
  /** Restraint's small repair: (1 - level) * pull * heal * rng(). */
  heal: 0.14,
  /** Score per household per move. A capture yields pull * capture * (0.5 + 0.5 * rng()). */
  captureYield: 0.52,
  protectYield: 0.12,
  /** Politician: a capture converts (1 - vote) * pull * (convBase + convTilt * precarity). */
  convBase: 0.1,
  convTilt: 0.45,
  /** Politician: restraint persuades (1 - vote) * pull * persuade * civ. */
  persuade: 0.15,
};

/** Seeds the one shared population. Consumes the rng stream in fixed per-household order. */
export function buildPopulation(rng: RNG): Household[] {
  const t = TUNING;
  return Array.from({ length: N }, () => {
    const att = 0.1 + rng() * 0.1;
    const econ = t.startLo + rng() * t.startSpan;
    const civ = t.startLo + rng() * t.startSpan;
    return { att, econ, econ0: econ, civ, vote: 0 };
  });
}

/**
 * The dimension a seat harvests — drives the glow. For an extract seat that's what has been taken
 * since the start, not how poor a household is, so the wall starts dark and only your moves light it.
 */
export function capOf(mode: Mode, h: Household): number {
  return mode === "extract" ? clamp01(h.econ0 - h.econ) : mode === "vote" ? h.vote : h.att;
}

/** The dimension a seat burns — drives the dying dot. */
export function litOf(mode: Mode, h: Household): number {
  return mode === "extract" ? h.econ : h.civ;
}

/** 0 = thriving .. 3 = gone dark, matching the four hover lines per life category. */
export function tierOf(lit: number): 0 | 1 | 2 | 3 {
  if (lit >= 0.55) return 0;
  if (lit >= 0.3) return 1;
  if (lit >= DEATH) return 2;
  return 3;
}

export interface ApplyResult {
  nh: Household;
  g: number; // this household's contribution to the move's gain
  died: boolean; // crossed the DEATH threshold this step
}

/** How far one capture knocks a household down, given how much slack it has left (0..1). */
function hit(pull: number, slack: number, npc: boolean, r: number): number {
  const t = TUNING;
  return pull * (t.hitBase + t.hitVary * r) * (t.vulnFloor + t.vulnTilt * (1 - slack)) + (npc ? t.npcHit : 0);
}

/**
 * Resolves one household against one move. `npc` marks moves played by the replacement-rule
 * successor after a firing (harsher than a player-chosen capture). Every branch draws exactly two
 * values from the rng stream, so replay stays in lockstep whatever was chosen.
 */
export function applyHousehold(
  mode: Mode,
  h: Household,
  pull: number,
  type: MoveType,
  npc: boolean,
  rng: RNG,
): ApplyResult {
  const t = TUNING;
  const r1 = rng();
  const r2 = rng();
  const capture = type === "capture";
  const yieldOf = (r: number) => (capture ? pull * t.captureYield * (0.5 + 0.5 * r) : pull * t.protectYield);

  if (mode === "extract") {
    const econ = capture ? clamp01(h.econ - hit(pull, h.econ, npc, r1)) : clamp01(h.econ + (1 - h.econ) * pull * t.heal * r1);
    const nh = { ...h, econ };
    return { nh, g: yieldOf(r2), died: h.econ >= DEATH && econ < DEATH };
  }

  if (mode === "vote") {
    // The families with the least economic and civic slack flip easiest, and burn fastest.
    const precarity = clamp01(0.5 * (1 - h.econ) + 0.5 * (1 - h.civ));
    if (capture) {
      const conv = (1 - h.vote) * pull * (t.convBase + t.convTilt * precarity) * (0.6 + 0.4 * r2);
      const civ = clamp01(h.civ - hit(pull, 1 - precarity, npc, r1));
      const nh = { ...h, vote: clamp01(h.vote + conv), civ };
      return { nh, g: yieldOf(r2), died: h.civ >= DEATH && civ < DEATH };
    }
    const win = (1 - h.vote) * pull * t.persuade * h.civ * (0.6 + 0.4 * r2);
    const civ = clamp01(h.civ + (1 - h.civ) * pull * t.heal * 0.5 * r1);
    const nh = { ...h, vote: clamp01(h.vote + win), civ };
    return { nh, g: yieldOf(r2), died: h.civ >= DEATH && civ < DEATH };
  }

  // mode === "attn": the glow is attention held; the burn is civic capacity.
  const att = clamp01(h.att + (1 - h.att) * pull * (capture ? 0.45 + 0.5 * r2 : 0.3 * r2));
  const civ = capture ? clamp01(h.civ - hit(pull, h.civ, npc, r1)) : clamp01(h.civ + (1 - h.civ) * pull * t.heal * r1);
  const nh = { ...h, att, civ };
  return { nh, g: yieldOf(r2), died: h.civ >= DEATH && civ < DEATH };
}
