// Shared trade schema. All money is in whole dollars for the league's season.

export type TeamId = string; // e.g. 'LAL'
export type SeasonId = '2024-25' | '2025-26' | '2026-27';
export type HardCapLevel = 'first' | 'second';

export interface Player {
  id: string;
  name: string;
  /** Nicknames people say instead of the name. */
  aliases?: string[];
  /** Cap hit for the league's season. */
  salary: number;
  /** One- or two-year minimum deal: can be acquired without salary matching. */
  minimumContract?: boolean;
  /** Extra cap hit the acquiring team takes on if the trade kicker is paid. */
  tradeBonus?: number;
  noTradeClause?: boolean;
  /** ISO date the player first becomes tradable (recently signed players). */
  tradableOn?: string;
  /** ISO date the player's salary can again be aggregated (recently acquired players). */
  aggregatableOn?: string;
  /** Two-way players don't count toward the 15-man roster. */
  twoWay?: boolean;
}

export interface DraftPick {
  year: number;
  round: 1 | 2;
  /** Team whose draft position the pick is. */
  originalTeam: TeamId;
  /**
   * How firm a conditional first-round pick is. `owed` and `gone`: the team's
   * own pick, already promised elsewhere, so it can't be traded. `sure`: the
   * team will have a first that year, though which one depends on a swap.
   * `maybe`: another team's pick that arrives only if conditions are met.
   */
  claim?: 'owed' | 'gone' | 'sure' | 'maybe';
  /** In plain words, what a conditional pick depends on: who keeps or gets it, and when. */
  protection?: string;
  /** The team's claim depends on protections, a swap, or another pick conveying. */
  conditional?: boolean;
  /** Own pick frozen as a second-apron penalty: it can't be traded. */
  frozen?: boolean;
}

/** One of a team's picks, as the app's pick chooser shows it. */
export interface HeldPick {
  year: number;
  round: 1 | 2;
  originalTeam: TeamId;
  /** Why it can't be traded; missing when it can. */
  blocked?: string;
  /** What a conditional pick depends on, in plain words. */
  terms?: string;
}

/** A traded player exception, or a signing exception usable to absorb salary. */
export interface TradeException {
  label: string;
  amount: number;
  /** Hard cap imposed on the team if this exception is used. */
  hardCap?: HardCapLevel;
  /** Last day the exception can be used (ISO date). */
  expires?: string;
}

export interface TeamState {
  id: TeamId;
  name: string;
  /** Team salary for cap purposes. */
  teamSalary: number;
  /** Team salary for apron purposes, if it differs from teamSalary. */
  apronSalary?: number;
  /** Hard cap the team is already under this season. */
  hardCap?: HardCapLevel;
  roster: Player[];
  /** Standard-contract roster count. Roster-size checks are skipped if omitted. */
  rosterCount?: number;
  /** Picks the team owns. Ownership and Stepien checks are skipped if omitted. */
  picks?: DraftPick[];
  tradeExceptions?: TradeException[];
  cashSentThisSeason?: number;
  cashReceivedThisSeason?: number;
}

export interface League {
  season: SeasonId;
  teams: Record<TeamId, TeamState>;
}

export type TradeAsset =
  | { kind: 'player'; playerId: string }
  | { kind: 'pick'; year: number; round: 1 | 2; originalTeam: TeamId }
  | { kind: 'cash'; amount: number };

export interface TradeTransfer {
  from: TeamId;
  to: TeamId;
  asset: TradeAsset;
}

export interface TradeProposal {
  transfers: TradeTransfer[];
  /** ISO date of the trade. Defaults to today. */
  date?: string;
  /** Offseason roster limit (21) applies instead of 15. */
  offseason?: boolean;
  /** Players with a no-trade clause who consent to the deal. */
  consents?: string[];
  /** Players who waive their trade bonus. */
  waivedTradeBonuses?: string[];
}

export type IssueCode =
  | 'UNKNOWN_TEAM'
  | 'UNKNOWN_PLAYER'
  | 'INVALID_TRANSFER'
  | 'EMPTY_SIDE'
  | 'NO_TRADE_CLAUSE'
  | 'NOT_YET_TRADABLE'
  | 'SALARY_MISMATCH'
  | 'NO_MATCHING_SALARY'
  | 'FIRST_APRON_TAKEBACK'
  | 'SECOND_APRON_AGGREGATION'
  | 'AGGREGATION_RESTRICTED'
  | 'HARD_CAP'
  | 'SECOND_APRON_CASH'
  | 'CASH_LIMIT'
  | 'PICK_NOT_OWNED'
  | 'PICK_FROZEN'
  | 'PICK_COMMITTED'
  | 'PICK_CONDITIONAL'
  | 'PICK_OUT_OF_RANGE'
  | 'STEPIEN_RULE'
  | 'ROSTER_OVER'
  | 'ROSTER_UNDER';

export interface Issue {
  code: IssueCode;
  severity: 'violation' | 'warning';
  teamId?: TeamId;
  /** The player the issue is about, when it is about one player. */
  playerId?: string;
  message: string;
  /** Numbers behind the message, e.g. how much salary must be cut. */
  data?: Record<string, number>;
}

export type SalaryMethod =
  | 'none'
  | 'cap-room'
  | 'matching'
  | 'aggregated-matching'
  | 'expanded-matching'
  | 'exceptions'
  | 'failed';

export interface TeamSummary {
  teamId: TeamId;
  outgoingSalary: number;
  incomingSalary: number;
  /** Payroll as counted against the cap and the tax, before and after. */
  preTradeTeamSalary: number;
  postTradeTeamSalary: number;
  /** Payroll as counted against the aprons, which can differ (incentives, cap holds). */
  preTradeApronSalary: number;
  postTradeApronSalary: number;
  /** How the incoming salary was made to fit. */
  method: SalaryMethod;
  /** Hard cap the team was already under before this trade. */
  hardCap?: HardCapLevel;
  /** Hard cap this trade would newly impose on the team. */
  hardCapTriggered?: HardCapLevel;
  /** Standard-contract players before and after, when the roster count is known. */
  preRosterCount?: number;
  postRosterCount?: number;
}

/** The season's payroll lines, for placing a team's payroll against them. */
export interface CapLines {
  salaryCap: number;
  luxuryTax: number;
  firstApron: number;
  secondApron: number;
}

export interface ValidationResult {
  valid: boolean;
  issues: Issue[];
  teams: TeamSummary[];
  lines: CapLines;
  /** Rules that could not be checked because the data was missing. */
  unchecked: string[];
}
