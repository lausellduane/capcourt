import { SEASONS } from '../seasons.ts';
import type {
  DraftPick,
  Issue,
  League,
  Player,
  TeamId,
  TeamSummary,
  TradeProposal,
  ValidationResult,
} from '../types.ts';
import { checkSalary, money, sayDate } from './salary.ts';
import type { IncomingPlayer } from './salary.ts';

interface Side {
  outPlayers: Player[];
  inPlayers: IncomingPlayer[];
  outPicks: DraftPick[];
  inPicks: DraftPick[];
  cashOut: number;
  cashIn: number;
  sends: number;
  receives: number;
}

const newSide = (): Side => ({
  outPlayers: [],
  inPlayers: [],
  outPicks: [],
  inPicks: [],
  cashOut: 0,
  cashIn: 0,
  sends: 0,
  receives: 0,
});

const samePick = (a: DraftPick, b: DraftPick) =>
  a.year === b.year && a.round === b.round && a.originalTeam === b.originalTeam;

/** "Lakers'" but "Jazz's". */
const possessive = (name: string) => (name.endsWith('s') ? `${name}'` : `${name}'s`);

const pickName = (p: DraftPick) =>
  `${p.year} ${p.round === 1 ? 'first' : 'second'}-round pick (${p.originalTeam})`;

/** Checks a proposed trade against the CBA rules this engine models. Never throws on bad input; reports it as issues. */
export function validateTrade(proposal: TradeProposal, league: League): ValidationResult {
  const season = SEASONS[league.season];
  const date = proposal.date ?? new Date().toISOString().slice(0, 10);
  const issues: Issue[] = [];
  const unchecked: string[] = [];
  const sides = new Map<TeamId, Side>();
  const moved = new Set<string>();

  const violation = (issue: Omit<Issue, 'severity'>) =>
    issues.push({ ...issue, severity: 'violation' });

  const sideOf = (id: TeamId) => {
    let side = sides.get(id);
    if (!side) sides.set(id, (side = newSide()));
    return side;
  };

  if (proposal.transfers.length === 0) {
    violation({ code: 'INVALID_TRANSFER', message: 'The trade has no assets in it.' });
  }

  for (const t of proposal.transfers) {
    const from = league.teams[t.from];
    const to = league.teams[t.to];
    if (!from || !to) {
      const missing = !from ? t.from : t.to;
      violation({ code: 'UNKNOWN_TEAM', message: `Unknown team "${missing}".` });
      continue;
    }
    if (t.from === t.to) {
      violation({
        code: 'INVALID_TRANSFER',
        teamId: t.from,
        message: `${from.name} can't trade with itself.`,
      });
      continue;
    }
    const out = sideOf(t.from);
    const inn = sideOf(t.to);

    if (t.asset.kind === 'player') {
      const id = t.asset.playerId;
      const player = from.roster.find((p) => p.id === id);
      if (!player) {
        violation({
          code: 'UNKNOWN_PLAYER',
          teamId: t.from,
          message: `"${id}" is not on the ${from.name} roster.`,
        });
        continue;
      }
      if (moved.has(id)) {
        violation({
          code: 'INVALID_TRANSFER',
          teamId: t.from,
          message: `${player.name} appears in the trade more than once.`,
        });
        continue;
      }
      moved.add(id);
      if (player.noTradeClause && !proposal.consents?.includes(id)) {
        violation({
          code: 'NO_TRADE_CLAUSE',
          teamId: t.from,
          playerId: id,
          message: `${player.name} has the right to veto a trade (a no-trade clause, or a one-year deal with his own team) and must consent to the deal.`,
        });
      }
      if (player.tradableOn && player.tradableOn > date) {
        violation({
          code: 'NOT_YET_TRADABLE',
          teamId: t.from,
          playerId: id,
          message: `${player.name} can't be traded until ${sayDate(player.tradableOn, date)}.`,
        });
      }
      const bonus = proposal.waivedTradeBonuses?.includes(id) ? 0 : (player.tradeBonus ?? 0);
      out.outPlayers.push(player);
      inn.inPlayers.push({ player, salary: player.salary + bonus });
    } else if (t.asset.kind === 'pick') {
      const pick: DraftPick = {
        year: t.asset.year,
        round: t.asset.round,
        originalTeam: t.asset.originalTeam,
      };
      const last = season.firstTradableDraft + 6;
      let committed = false;
      if (pick.year < season.firstTradableDraft || pick.year > last) {
        violation({
          code: 'PICK_OUT_OF_RANGE',
          teamId: t.from,
          message: `The ${pickName(pick)} can't be traded: only ${season.firstTradableDraft}–${last} picks are tradable this season.`,
        });
      }
      if (!from.picks) {
        unchecked.push(`Whether ${from.name} owns the ${pickName(pick)} (no pick data).`);
      } else {
        const held = from.picks.filter((p) => samePick(p, pick));
        // A clean claim beats a conditional one to the same pick.
        const owned = held.find((p) => !p.conditional) ?? held[0];
        if (!owned) {
          violation({
            code: 'PICK_NOT_OWNED',
            teamId: t.from,
            message: `${from.name} doesn't own the ${pickName(pick)}.`,
          });
        } else if (owned.frozen) {
          violation({
            code: 'PICK_FROZEN',
            teamId: t.from,
            message: `${possessive(from.name)} ${pickName(pick)} is frozen as a second-apron penalty and can't be traded.`,
          });
        } else if (owned.claim === 'owed' || owned.claim === 'gone') {
          committed = true;
          violation({
            code: 'PICK_COMMITTED',
            teamId: t.from,
            data: { year: pick.year, round: pick.round },
            message: `${possessive(from.name)} ${pickName(pick)} is already promised elsewhere, so it can't be traded. ${owned.protection ?? ''}`.trim(),
          });
        } else if (owned.claim) {
          issues.push({
            code: 'PICK_CONDITIONAL',
            severity: 'warning',
            teamId: t.from,
            message:
              owned.claim === 'maybe'
                ? `${possessive(from.name)} ${pickName(pick)} may never arrive, and ${league.teams[t.to].name} would take it on the same terms. ${owned.protection ?? ''}`.trim()
                : `${possessive(from.name)} ${pickName(pick)} comes with conditions that pass to ${league.teams[t.to].name}. ${owned.protection ?? ''}`.trim(),
          });
        } else if (owned.conditional) {
          unchecked.push(
            `${possessive(from.name)} claim to the ${pickName(pick)} comes with protections or swap rights, which I don't check.`,
          );
        }
        if (owned) {
          pick.conditional = owned.conditional;
          pick.claim = owned.claim;
        }
      }
      // A pick that can't be traded doesn't go on to the other checks.
      if (!committed) {
        out.outPicks.push(pick);
        inn.inPicks.push(pick);
      }
    } else {
      if (!(t.asset.amount > 0)) {
        violation({
          code: 'INVALID_TRANSFER',
          teamId: t.from,
          message: `Cash from ${from.name} must be a positive amount.`,
        });
        continue;
      }
      out.cashOut += t.asset.amount;
      inn.cashIn += t.asset.amount;
    }
    out.sends++;
    inn.receives++;
  }

  const teams: TeamSummary[] = [];
  for (const [teamId, side] of sides) {
    const team = league.teams[teamId];

    if (side.sends === 0 || side.receives === 0) {
      violation({
        code: 'EMPTY_SIDE',
        teamId,
        message: `${team.name} must both send and receive something in the trade (cash or a pick is enough).`,
      });
    }

    const salary = checkSalary({
      team,
      outgoing: side.outPlayers,
      incoming: side.inPlayers,
      date,
      season,
    });
    issues.push(...salary.issues);
    const summary = salary.summary;
    teams.push(summary);

    // Cash
    if (side.cashOut > 0) {
      if (summary.postTradeApronSalary > season.secondApron) {
        violation({
          code: 'SECOND_APRON_CASH',
          teamId,
          message: `${team.name} would finish above the second apron and can't send cash in a trade.`,
        });
      } else if (!team.hardCap && !summary.hardCapTriggered) {
        summary.hardCapTriggered = 'second';
      }
      const sent = (team.cashSentThisSeason ?? 0) + side.cashOut;
      if (sent > season.maxCash) {
        violation({
          code: 'CASH_LIMIT',
          teamId,
          message: `${team.name} would have sent ${money(sent)} in cash this season; the limit is ${money(season.maxCash)}.`,
          data: { excess: sent - season.maxCash },
        });
      }
    }
    if (side.cashIn > 0) {
      const received = (team.cashReceivedThisSeason ?? 0) + side.cashIn;
      if (received > season.maxCash) {
        violation({
          code: 'CASH_LIMIT',
          teamId,
          message: `${team.name} would have received ${money(received)} in cash this season; the limit is ${money(season.maxCash)}.`,
          data: { excess: received - season.maxCash },
        });
      }
    }

    // Stepien rule: no two consecutive future drafts without a first-round pick.
    const firstsOut = side.outPicks.filter((p) => p.round === 1);
    if (firstsOut.length > 0) {
      if (!team.picks) {
        unchecked.push(`Stepien rule for ${team.name} (no pick data).`);
      } else {
        const start = season.firstTradableDraft;
        const end = start + 6;
        // A first counts only if the team is sure to have it: its own with no
        // strings, or one that a swap can change but not remove. A pick that
        // might be owed elsewhere, or might never arrive, is treated as absent,
        // which is how the rule is applied.
        const sure = (p: DraftPick) => p.round === 1 && (!p.conditional || p.claim === 'sure');
        // Conditional firsts with no recorded terms can't be judged either way.
        const unknown = (p: DraftPick) => p.round === 1 && Boolean(p.conditional) && !p.claim;
        const after = (year: number) => [
          ...team.picks!.filter((p) => p.year === year && !firstsOut.some((o) => samePick(o, p))),
          ...side.inPicks.filter((p) => p.year === year),
        ];
        const flagged = new Set<number>();
        for (const { year } of firstsOut) {
          for (const a of [year - 1, year]) {
            if (a < start || a + 1 > end || flagged.has(a)) continue;
            const both = [...after(a), ...after(a + 1)];
            if (both.some(sure)) continue;
            flagged.add(a);
            if (both.some(unknown)) {
              unchecked.push(
                `Stepien rule for ${team.name}: whether it keeps a first in ${a} or ${a + 1} depends on protected or swapped picks.`,
              );
            } else {
              violation({
                code: 'STEPIEN_RULE',
                teamId,
                message: `${team.name} would have no first-round pick it is sure to keep in either ${a} or ${a + 1}; teams can't be without a first in consecutive future drafts.`,
              });
            }
          }
        }
      }
    }

    // Roster size
    const standard = (p: Player) => !p.twoWay;
    const rosterDelta =
      side.inPlayers.filter((p) => standard(p.player)).length -
      side.outPlayers.filter(standard).length;
    if (team.rosterCount === undefined) {
      if (rosterDelta !== 0) unchecked.push(`Roster size for ${team.name} (no roster count).`);
    } else {
      const post = team.rosterCount + rosterDelta;
      const limit = proposal.offseason ? 21 : 15;
      summary.preRosterCount = team.rosterCount;
      summary.postRosterCount = post;
      if (post > limit) {
        violation({
          code: 'ROSTER_OVER',
          teamId,
          message: `${team.name} would have ${post} players; the limit is ${limit}. It must send out or waive ${post - limit}.`,
          data: { excess: post - limit },
        });
      } else if (!proposal.offseason && post < 14) {
        issues.push({
          code: 'ROSTER_UNDER',
          severity: 'warning',
          teamId,
          message: `${team.name} would have ${post} players and must get back to 14 within two weeks.`,
        });
      }
    }
  }

  return {
    valid: !issues.some((i) => i.severity === 'violation'),
    issues,
    teams,
    lines: {
      salaryCap: season.salaryCap,
      luxuryTax: season.luxuryTax,
      firstApron: season.firstApron,
      secondApron: season.secondApron,
    },
    unchecked,
  };
}
