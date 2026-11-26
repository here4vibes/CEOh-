/** How a seat's "capture" actions hurt the population. */
export type Mode = "attn" | "extract" | "vote";

export type MoveType = "capture" | "protect";

export interface Household {
  att: number; // attention captured (attn-mode seats)
  econ: number; // economic standing (extract-mode seats)
  econ0: number; // economic standing at the start; what an extract seat has taken is econ0 - econ
  civ: number; // civic capacity (attn/vote-mode seats' "lit" dimension)
  vote: number; // support for the Outsider (vote-mode seats)
}

export type StatKey = "money" | "fame" | "power" | "clout" | "doctrine" | "orthodoxy";

export type Character = Record<StatKey, number>;

export interface PresetOption {
  id: string;
  name: string;
  glyph: string;
  type: MoveType;
  pull: number; // 0..1, how aggressively this option pulls the dial
  /** What happened because of this choice, shown under the consequence numbers. */
  result?: string;
}

export interface SeatTurn {
  y: number; // year/step shown in the chyron
  ch: string; // headline
  o: PresetOption[]; // the two (or more) preset moves offered this turn
}

export interface RankTier {
  title: string;
  perk: string;
}

export interface SeatConfig {
  id: string;
  title: string;
  role: string;
  mode: Mode;
  stat: StatKey;
  statScale: number;
  scoreColor: string;
  litColor: string;
  scoreLabel: string;
  litLabel: string;
  lives: [string, [string, string, string, string]][];
  dial: [string, string];
  dialNote: string;
  archetype: string;
  ranks: RankTier[];
  outLabel: string;
  /** Paragraphs shown on the intro screen before the first turn. */
  intro?: string[];
  /** Button that leaves the intro screen (default "Enter the boardroom ›"). */
  introCta?: string;
  /** Label on the button that commits a move (default "AIR IT", or "GO" for vote seats). */
  actLabel?: string;
  /** Secondary stats that also accumulate each move, keyed to StatKey, value is the scale factor. */
  sideStats?: Partial<Record<StatKey, number>>;
  /** Label for the confidence meter in the dossier (default "BOARD"). */
  boardLabel?: string;
  /** Heading on the termination screen (default "REPLACED"). */
  firedTitle?: string;
  /** Body on the termination screen. */
  firedBody?: string;
  /** [approaching-fire, near-fire] pressure warning lines. */
  boardPressure?: [string, string];
  turns: SeatTurn[];
  closingQuestion: { fired: string; ended: string; electionLost?: string };
  /** Politician only: after this turn index, check avg vote against threshold. */
  electionGate?: { turnIndex: number; threshold: number };
}

export interface BackgroundProfile {
  id: string;
  /** Seat ids played in order; more than one inserts the Hub between them. */
  seats: string[];
  /** Name and tag shown in the dossier during play. */
  protagonist: string;
  dossierTag: string;
  moneyUnit: "B" | "K";
  householdName: string;
  location: string;
  tagline: string;
  description: string;
  perspective: string;
  closingAddendum: string;
}

export interface MoveLogEntry {
  seatId: string;
  turnIndex: number;
  move: PresetOption;
  dialValue: number;
}

export interface SeatRunState {
  turn: number;
  score: number;
  board: number;
  fired: boolean;
  ended: boolean;
  electionLost: boolean;
}

export interface SeatResult {
  seatId: string;
  rank: string;
  lit: number;
  fired: boolean;
}
