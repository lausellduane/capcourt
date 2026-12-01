import type { CapLines, HardCapLevel, TeamSummary } from './types.ts';

/** Where a payroll sits: with cap room, over the cap, in the tax, or above an apron. */
export type Zone = 'room' | 'over' | 'tax' | 'first' | 'second';

export const ZONE_NAME: Record<Zone, string> = {
  room: 'Cap room',
  over: 'Over the cap',
  tax: 'In the tax',
  first: 'Over the first apron',
  second: 'Over the second apron',
};

export interface CapView {
  teamId: string;
  /** Payroll before and after, as counted against the cap and tax. */
  before: number;
  after: number;
  zone: Zone;
  /** Set when the trade moves the team from one zone to another. */
  zoneBefore?: Zone;
  /** In words, how far the team is from the lines either side of it. */
  standing: string;
  /** The hard cap the team finishes under, how much room is left, and whether this trade imposed it. */
  hardCap?: { level: HardCapLevel; room: number; isNew: boolean };
  players?: number;
  /**
   * The four lines on this team's payroll scale. The aprons count a slightly
   * different payroll, so their marks are shifted by that difference: the gap
   * between the payroll and each mark is then the team's true room.
   */
  marks: { cap: number; tax: number; first: number; second: number };
}

/**
 * "$192.6M". An amount under a tenth of a million is given in thousands,
 * "$34K": as "$0.0M" it would read as nothing when it can be what decides a trade.
 */
export const millions = (n: number) => {
  const amount = Math.abs(n);
  return amount > 0 && amount < 100_000
    ? `$${Math.max(1, Math.round(amount / 1000))}K`
    : `$${(amount / 1e6).toFixed(1)}M`;
};

const zoneOf = (payroll: number, apronPayroll: number, lines: CapLines): Zone =>
  apronPayroll > lines.secondApron
    ? 'second'
    : apronPayroll > lines.firstApron
      ? 'first'
      : payroll > lines.luxuryTax
        ? 'tax'
        : payroll > lines.salaryCap
          ? 'over'
          : 'room';

function standing(zone: Zone, payroll: number, apronPayroll: number, lines: CapLines): string {
  switch (zone) {
    case 'room':
      return `${millions(lines.salaryCap - payroll)} of cap room`;
    case 'over':
      return `${millions(lines.luxuryTax - payroll)} below the tax`;
    case 'tax':
      return `${millions(payroll - lines.luxuryTax)} into the tax, ${millions(lines.firstApron - apronPayroll)} below the first apron`;
    case 'first':
      return `${millions(apronPayroll - lines.firstApron)} over the first apron, ${millions(lines.secondApron - apronPayroll)} below the second`;
    case 'second':
      return `${millions(apronPayroll - lines.secondApron)} over the second apron`;
  }
}

/** One team's cap picture after the trade, ready to draw. */
export function capView(team: TeamSummary, lines: CapLines): CapView {
  const zone = zoneOf(team.postTradeTeamSalary, team.postTradeApronSalary, lines);
  const zoneBefore = zoneOf(team.preTradeTeamSalary, team.preTradeApronSalary, lines);
  // A newly triggered hard cap is only reported when it is stricter than the one already there.
  const level = team.hardCapTriggered ?? team.hardCap;
  const shift = team.postTradeApronSalary - team.postTradeTeamSalary;
  return {
    teamId: team.teamId,
    before: team.preTradeTeamSalary,
    after: team.postTradeTeamSalary,
    zone,
    zoneBefore: zoneBefore === zone ? undefined : zoneBefore,
    standing: standing(zone, team.postTradeTeamSalary, team.postTradeApronSalary, lines),
    hardCap: level && {
      level,
      room: (level === 'first' ? lines.firstApron : lines.secondApron) - team.postTradeApronSalary,
      isNew: Boolean(team.hardCapTriggered),
    },
    players: team.postRosterCount,
    marks: {
      cap: lines.salaryCap,
      tax: lines.luxuryTax,
      first: lines.firstApron - shift,
      second: lines.secondApron - shift,
    },
  };
}

/** Where a team stands before the trade: what a player of the guessing game is shown. */
export interface CapBefore {
  teamId: string;
  payroll: number;
  zone: Zone;
  standing: string;
  /** The hard cap the team is already under, and the room below it. */
  hardCap?: { level: HardCapLevel; room: number };
  players?: number;
}

export function capBefore(team: TeamSummary, lines: CapLines): CapBefore {
  const zone = zoneOf(team.preTradeTeamSalary, team.preTradeApronSalary, lines);
  return {
    teamId: team.teamId,
    payroll: team.preTradeTeamSalary,
    zone,
    standing: standing(zone, team.preTradeTeamSalary, team.preTradeApronSalary, lines),
    hardCap: team.hardCap && {
      level: team.hardCap,
      room: (team.hardCap === 'first' ? lines.firstApron : lines.secondApron) - team.preTradeApronSalary,
    },
    players: team.preRosterCount,
  };
}
