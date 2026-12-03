import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoardError, openBoard } from '../src/board.ts';
import { canTake, tradablePicks } from '../src/draft.ts';
import { interpretTrade } from '../src/parse/interpret.ts';
import { currentLeague } from '../src/data/current-2026-27.ts';
import type { Extractor } from '../src/parse/claude.ts';
import { bestFit, roomBoard } from '../src/room.ts';
import { returnPackages } from '../src/suggest.ts';
import { alikeByEar, handleTurn } from '../src/parse/converse.ts';
import type { TurnResult } from '../src/parse/converse.ts';
import { createRuleExtractor } from '../src/parse/rules.ts';
import { dailyChallenge, meetsChallenge } from '../src/daily.ts';
import { changesBetween, fixTrade, keeps } from '../src/fix.ts';
import { applyTrade, gmMission, gmState, overLine, replay } from '../src/gm.ts';
import { higherDeck } from '../src/higher.ts';
import { seeded } from '../src/daily.ts';
import { cluesFor, whoGuess, whoPuzzle } from '../src/who.ts';
import { blitzTrades, challengeDate, quizHints, quizTrade } from '../src/quiz.ts';
import { validateTrade } from '../src/engine/validate.ts';
import { SEASONS } from '../src/seasons.ts';
import type { TradeProposal } from '../src/types.ts';

const rules = createRuleExtractor();
const say = (text: string, currentProposal?: TradeProposal) =>
  handleTurn({ text, currentProposal, date: '2026-11-29' }, currentLeague, rules);

const validated = (turn: TurnResult) => {
  assert.equal(turn.status, 'validated', turn.reply);
  return turn as Extract<TurnResult, { status: 'validated' }>;
};
const players = (turn: TurnResult) =>
  (turn.proposal?.transfers ?? []).map(
    (t) => `${t.from}>${t.to} ${t.asset.kind === 'player' ? t.asset.playerId : t.asset.kind}`,
  );

test('the current data is internally consistent', () => {
  const season = SEASONS[currentLeague.season];
  const ids = new Set<string>();
  for (const team of Object.values(currentLeague.teams)) {
    const listed = team.roster.reduce((sum, p) => sum + p.salary, 0);
    // Team totals also carry waived players, so they are never below the roster's sum.
    assert.ok(team.teamSalary >= listed, team.name);
    assert.ok(team.teamSalary < season.secondApron, team.name);
    assert.ok((team.rosterCount ?? 0) >= 13 && (team.rosterCount ?? 0) <= 15, team.name);
    for (const p of team.roster) {
      assert.ok(!ids.has(p.id), `duplicate id ${p.id}`);
      ids.add(p.id);
    }
  }

  // The scheduled refresh publishes only if this test passes, so it also
  // guards against a source page changing shape and coming back empty.
  const teams = Object.values(currentLeague.teams);
  const players = teams.flatMap((t) => t.roster);
  assert.equal(teams.length, 30);
  assert.ok(teams.every((t) => (t.picks ?? []).length > 0), 'every team has picks');
  assert.ok(players.filter((p) => p.salary > 0).length >= 390, 'salaries were read');
  assert.ok(players.some((p) => p.tradeBonus), 'trade bonuses were read');
  assert.ok(players.some((p) => p.noTradeClause), 'vetoes were read');
  assert.ok(players.some((p) => p.twoWay), 'two-way players were read');
  assert.ok(teams.some((t) => (t.tradeExceptions ?? []).length > 0), 'trade exceptions were read');
});

test('the example trades shown in the app behave as described', async () => {
  const first = validated(await say('Vanderbilt to the Jazz for Josh Green'));
  assert.deepEqual(players(first), ['LAL>UTA jarred-vanderbilt', 'UTA>LAL josh-green']);
  assert.equal(first.result.valid, true);

  const added = validated(await say('Add Jake LaRavia', first.proposal));
  assert.equal(players(added).at(-1), 'LAL>UTA jake-laravia');
  assert.match(added.reply, /Utah Jazz would have 16 players/);

  const swapped = validated(await say('Swap LaRavia for Hardy', added.proposal));
  assert.equal(players(swapped).at(-1), 'LAL>UTA jaden-hardy');
});

test('players signed last summer cannot be traded yet', async () => {
  const turn = validated(await say('Markkanen to the Lakers for Austin Reaves'));
  assert.equal(turn.result.valid, false);
  assert.match(turn.reply, /Austin Reaves can't be traded until January 15, 2027\./);
});

test('current names are matched when misheard or shortened', async () => {
  assert.deepEqual(players(validated(await say('Lowry Markanen to the Lakers for Luca'))), [
    'UTA>LAL lauri-markkanen',
    'LAL>UTA luka-doncic',
  ]);
  assert.deepEqual(
    players(validated(await say('Cooper Flag and PJ Washington to the Jazz for triple J'))),
    ['DAL>UTA cooper-flagg', 'DAL>UTA pj-washington', 'UTA>DAL jaren-jackson'],
  );
});

const codes = (turn: TurnResult) => validated(turn).result.issues.map((i) => i.code);

test('pick ownership comes from the current data', async () => {
  // The Lakers' 2029 first went to Dallas in the Doncic trade.
  assert.ok(codes(await say('Lakers send Bronny and a 2029 first to Utah for Collier')).includes('PICK_NOT_OWNED'));
  const dallas = validated(await say('Mavericks send the Lakers 2029 first to the Bulls for a 2033 second'));
  assert.deepEqual(dallas.proposal.transfers[0].asset, { kind: 'pick', year: 2029, round: 1, originalTeam: 'LAL' });

  // A pick held from another team is found without naming it, or by naming it.
  assert.equal(validated(await say('Lakers send Bronny and a 2031 second to Utah for Collier')).result.valid, true);
  assert.equal(validated(await say('Nets send the Knicks 2029 first to the Bulls for a 2033 second')).result.valid, true);
});

test('the Stepien rule uses the current picks', async () => {
  // Their only sure first; 2031 and 2033 already belong to Utah.
  assert.ok(codes(await say('Lakers send Bronny and a 2032 first to Utah for Collier')).includes('STEPIEN_RULE'));
  assert.ok(codes(await say('Bulls send a 2028 first and a 2029 first to the Pistons for a 2030 second')).includes('STEPIEN_RULE'));
  assert.equal(validated(await say('Bulls send a 2028 first to the Pistons for a 2030 second')).result.valid, true);
});

test('pick protections are enforced', async () => {
  const frozen = validated(await say('Celtics send a 2032 first to the Bulls for a 2033 second'));
  assert.match(frozen.reply, /Boston Celtics' 2032 first-round pick .BOS. is frozen/);

  // Owed to another team if it lands in a range: it can't be traded again.
  const owed = validated(await say('Warriors send a 2030 first to the Bulls for a 2033 second'));
  assert.deepEqual(codes(owed), ['PICK_COMMITTED']);
  assert.match(
    owed.reply,
    /Golden State Warriors' 2030 first-round pick \(GSW\) is already promised elsewhere, so it can't be traded\. Golden State keeps it at 1-20; at 21-30 it goes to Memphis\./,
  );
  // The fix offered is another first the team is free to send: not 2029 or 2031, which must stay beside the owed 2030.
  assert.match(owed.suggestions[0].description, /Golden State Warriors sends its 2028 first-round pick instead of the 2030 one/);
  assert.ok(owed.suggestions.every((s) => s.result.valid));

  // Promised away entirely through a pool: the same.
  assert.deepEqual(codes(await say('Spurs send a 2027 first to the Bulls for a 2033 second')), ['PICK_COMMITTED']);

  // Subject to a swap, but the team will have a first either way: tradable, and the terms go with it.
  const swap = validated(await say('Rockets send a 2027 first to the Bulls for a 2033 second'));
  assert.equal(swap.result.valid, true);
  assert.match(swap.reply, /comes with conditions that pass to Chicago Bulls\. Houston can swap it for Brooklyn's pick\./);

  // Another team's protected pick: tradable, though it may never arrive.
  const incoming = validated(await say('Hornets send the Heat 2027 first to the Bulls for a 2033 second'));
  assert.equal(incoming.result.valid, true);
  assert.match(incoming.reply, /may never arrive/);

  // Miami may owe its 2027 or 2028 first, so neither counts: it can't also trade 2029.
  const stepien = validated(await say('Heat send a 2029 first to the Bulls for a 2033 second'));
  assert.deepEqual(codes(stepien), ['STEPIEN_RULE']);
  assert.match(stepien.reply, /no first-round pick it is sure to keep in either 2028 or 2029/);
  // A first that a swap can change but not remove does count: Houston can trade 2028 around its 2027 swap.
  assert.equal(validated(await say('Rockets send a 2028 first to the Bulls for a 2033 second')).result.valid, true);

  // Every conditional pick, first or second round, is classified and has its terms.
  for (const team of Object.values(currentLeague.teams)) {
    for (const pick of team.picks ?? []) {
      if (pick.conditional) {
        assert.ok(pick.claim && pick.protection, `${team.id} ${pick.year} round ${pick.round} ${pick.originalTeam}`);
      }
    }
  }

  // Second-round picks follow the same rules. Miami's 2029 second is promised into a pool...
  const second = validated(await say('Heat send a 2029 second to the Bulls for a 2033 second'));
  assert.deepEqual(codes(second), ['PICK_COMMITTED']);
  assert.match(second.reply, /Miami Heat's 2029 second-round pick \(MIA\) is already promised elsewhere/);
  assert.match(second.reply, /Charlotte takes the better one and Oklahoma City the other/);
  // ...its 2027 second survives a pool, so it can go, with the terms attached...
  const pooled = validated(await say('Heat send a 2027 second to the Bulls for a 2033 second'));
  assert.equal(pooled.result.valid, true);
  assert.match(pooled.reply, /comes with conditions that pass to Chicago Bulls/);
  // ...and nothing is left unchecked.
  assert.deepEqual([...second.result.unchecked, ...pooled.result.unchecked], []);
});

test('all 30 teams are there, and players are found on the team they play for now', async () => {
  assert.equal(Object.keys(currentLeague.teams).length, 30);
  assert.deepEqual(players(validated(await say('trade Luka for AD'))), [
    'LAL>WAS luka-doncic',
    'WAS>LAL anthony-davis',
  ]);
  assert.deepEqual(players(validated(await say('Wemby for Jokic'))), [
    'SAS>DEN victor-wembanyama',
    'DEN>SAS nikola-jokic',
  ]);
});

test('a shared surname asks which player, unless one is clearly the star', async () => {
  const turn = await say('Green to the Lakers for Vanderbilt');
  assert.equal(turn.status, 'clarify');
  assert.match(turn.reply, /Draymond Green/);
  // Luka Doncic, not Luka Garza.
  assert.equal(players(validated(await say('Luka to the Jazz for Markkanen')))[0], 'LAL>UTA luka-doncic');
});

test('hard caps already in force block trades that would cross them', async () => {
  const capped = Object.values(currentLeague.teams).filter((t) => t.hardCap);
  assert.equal(capped.length, 25);
  assert.deepEqual(
    capped.filter((t) => t.hardCap === 'second').map((t) => t.id).sort(),
    ['GSW', 'HOU', 'MIN', 'PHX'],
  );

  // Cleveland sits about $45K under its first-apron hard cap.
  const turn = validated(await say('Sam Merrill to the Bulls for Isaac Okoro'));
  assert.ok(turn.result.issues.some((i) => i.code === 'HARD_CAP' && i.teamId === 'CLE'), turn.reply);
  // The same swap in salary going the other way is fine.
  assert.equal(validated(await say('Sam Merrill to the Bulls for Zach Collins')).result.valid, true);
});

const find = (id: string) => {
  for (const team of Object.values(currentLeague.teams)) {
    const player = team.roster.find((p) => p.id === id);
    if (player) return player;
  }
  throw new Error(`no player ${id}`);
};

test('players who can veto a trade must consent', async () => {
  // Lillard has the league's only no-trade clause; Horford re-signed for one year.
  assert.ok(codes(await say('Damian Lillard to the Bulls for Zach Collins and Jalen Smith')).includes('NO_TRADE_CLAUSE'));
  assert.equal(find('al-horford').noTradeClause, true);
  assert.equal(find('draymond-green').noTradeClause, undefined);
});

test('trade bonuses count as salary for the team taking the player', async () => {
  const white = find('derrick-white');
  assert.ok(white.tradeBonus && white.tradeBonus > 1_000_000 && white.tradeBonus < 0.15 * white.salary);
  const turn = validated(await say('Derrick White to the Bulls for Josh Giddey'));
  const bulls = turn.result.teams.find((t) => t.teamId === 'CHI');
  assert.equal(bulls?.incomingSalary, white.salary + white.tradeBonus);
  // A player already at the maximum has a bonus that would be voided.
  assert.equal(find('stephen-curry').tradeBonus, undefined);
});

test('trade dates come from the published lists', () => {
  assert.equal(find('austin-reaves').tradableOn, '2027-01-15');
  assert.equal(find('walker-kessler').tradableOn, '2026-12-15');
  assert.equal(find('donovan-mitchell').tradableOn, '2027-01-08');
  // His extension stayed inside the extend-and-trade limits.
  assert.equal(find('naji-marshall').tradableOn, undefined);
});

test('two-way players can be traded and carry no salary', async () => {
  const turn = validated(await say('Lakers send Chris Manon to the Bulls for a 2033 second'));
  assert.equal(turn.result.valid, true);
  assert.equal(turn.trade[0].assets[0].detail, 'two-way');
  assert.equal(currentLeague.teams.LAL.roster.filter((p) => p.twoWay).length, 3);
});

test('trade exceptions absorb salary, and cash already sent counts toward the limit', async () => {
  // Charlotte takes Williams into a trade exception; only its full roster is in the way.
  assert.deepEqual(codes(await say('Bulls send Patrick Williams to the Hornets for a 2031 second')), ['ROSTER_UNDER', 'ROSTER_OVER']);
  // Cleveland has sent $7.35M of the $8.495M allowed.
  assert.ok(
    codes(await say('Cavaliers send a 2030 second and 2 million cash to the Bulls for a 2033 second')).includes('CASH_LIMIT'),
  );
});

test('saying a player consents lifts his veto, and it holds while he stays in the trade', async () => {
  const blocked = validated(await say('Damian Lillard to the Bulls for Zach Collins and Jalen Smith'));
  assert.equal(blocked.result.valid, false);

  const agreed = validated(await say('he consents', blocked.proposal));
  assert.deepEqual(agreed.proposal.consents, ['damian-lillard']);
  assert.equal(agreed.result.valid, true);

  const edited = validated(await say('swap Jalen Smith for Buddy Hield', agreed.proposal));
  assert.deepEqual(edited.proposal.consents, ['damian-lillard']);

  // In one breath, and by name.
  const oneBreath = validated(
    await say('Lillard to the Bulls for Zach Collins and Jalen Smith and Lillard waives his no-trade clause'),
  );
  assert.equal(oneBreath.result.valid, true);
  assert.equal(oneBreath.proposal.transfers.length, 3);

  // Consent from someone who isn't in the deal is a question, not a guess.
  const stranger = await say('Luka consents', blocked.proposal);
  assert.equal(stranger.status, 'clarify');
  assert.match(stranger.reply, /Luka Doncic isn't in the trade/);
});

test('saying a player waives his trade bonus takes it out of the salary count', async () => {
  const first = validated(await say('Derrick White to the Bulls for Josh Giddey'));
  assert.ok(codes(first).includes('SALARY_MISMATCH'));

  // "White" alone would be ambiguous league-wide; here it is the White in the trade.
  const waived = validated(await say('White waives his trade kicker', first.proposal));
  assert.deepEqual(waived.proposal.waivedTradeBonuses, ['derrick-white']);
  const bulls = waived.result.teams.find((t) => t.teamId === 'CHI');
  assert.equal(bulls?.incomingSalary, find('derrick-white').salary);
  assert.ok(!codes(waived).includes('SALARY_MISMATCH'));
});

test('a failed trade comes with fixes the engine has checked', async () => {
  // A player who can't be traded yet: a teammate goes in his place, nearest salary first.
  const restricted = validated(await say('Vanderbilt to the Jazz for Nurkic'));
  assert.deepEqual(codes(restricted), ['NOT_YET_TRADABLE']);
  assert.ok(restricted.suggestions.length > 0);
  assert.match(restricted.suggestions[0].description, /Utah Jazz sends Ace Bailey .* instead of Jusuf Nurkic/);
  assert.match(restricted.reply, /Two ways to fix it/);

  // When no single change is enough, several together are tried, without dropping the player asked for.
  const lopsided = validated(await say('Vanderbilt to the Jazz for Markkanen'));
  assert.equal(lopsided.result.valid, false);
  assert.ok(lopsided.suggestions.length > 0);
  for (const s of lopsided.suggestions) {
    assert.match(s.description, /, and /);
    assert.doesNotMatch(s.description, /keeps Lauri Markkanen/);
  }

  // Sacramento would be a player over the limit, and one player back puts Miami over its hard cap:
  // it takes two cheap Kings going to Miami and one more Heat player going back.
  const roster = validated(await say('Nikola Jovic and Andrew Wiggins for Zach LaVine'));
  assert.deepEqual(codes(roster), ['ROSTER_OVER']);
  assert.match(
    roster.suggestions[0].description,
    /^Sacramento Kings adds .+ and .+ going to Miami Heat, and Miami Heat adds .+ going to Sacramento Kings\.$/,
  );
  assert.equal(roster.suggestions[0].proposal.transfers.length, 6);

  // Every suggestion is itself a legal trade.
  for (const turn of [restricted, lopsided, roster]) {
    for (const s of turn.suggestions) {
      assert.equal(s.result.valid, true, s.description);
    }
  }
});

test('players named in one breath, with no pause between them, are told apart', async () => {
  // Speech recognition gives no commas, and spells Jovic the way it sounds.
  const said =
    'the Miami Heat trade and Nikola jovich Andrew Wiggins and a 2030 first round pick to the Brooklyn Nets for Michael Porter Jr';
  const turn = validated(await say(said));
  assert.deepEqual(players(turn), [
    'MIA>BKN nikola-jovic',
    'MIA>BKN andrew-wiggins',
    'MIA>BKN pick',
    'BKN>MIA michael-porter',
  ]);

  // With no team named either, "jovich" is still Jovic (one letter off), not Jokic (two).
  const bare = validated(await say('Nikola jovich Andrew Wiggins for Michael Porter Jr'));
  assert.deepEqual(players(bare), ['MIA>BKN nikola-jovic', 'MIA>BKN andrew-wiggins', 'BKN>MIA michael-porter']);

  // A name that really matches nobody is still asked about.
  const unknown = await say('Nikola jovich Zzyzx Qwerty for Michael Porter Jr');
  assert.equal(unknown.status, 'clarify');
});

test('a bare year answers "which year is that pick?"', async () => {
  const asked = await say('the Heat trade Nikola Jovic Andrew Wiggins and a first round pick to the Nets for Michael Porter Jr');
  assert.equal(asked.status, 'clarify');
  assert.match(asked.reply, /Which Heat first/);
  assert.equal(asked.status === 'clarify' && asked.pending?.pickYear, true);

  const answered = validated(
    await handleTurn(
      { text: '2030', pending: asked.status === 'clarify' ? asked.pending : undefined, date: '2026-11-29' },
      currentLeague,
      rules,
    ),
  );
  const pick = answered.proposal.transfers.find((t) => t.asset.kind === 'pick');
  assert.deepEqual(pick?.asset, { kind: 'pick', year: 2030, round: 1, originalTeam: 'MIA' });
});

test('a misheard name is asked about by itself, and the answers that follow are understood', async () => {
  const turn = (text: string, pending?: Extract<TurnResult, { status: 'clarify' }>['pending']) =>
    handleTurn({ text, pending, date: '2026-11-29' }, currentLeague, rules);
  const clarify = (t: TurnResult) => {
    assert.equal(t.status, 'clarify', t.reply);
    return t as Extract<TurnResult, { status: 'clarify' }>;
  };

  // The recognizer heard "Nikola Jovic" as "lego", run together with the next player.
  const first = clarify(
    await turn('the Miami Heat trade lego Andrew Wiggins and a first round pick to the Brooklyn Nets for Michael Porter Jr'),
  );
  assert.match(first.reply, /couldn't find a player called "lego"\./);

  // A fuller sentence as the answer, with the name misheard again but sounding right.
  const second = clarify(await turn('I sent Nikola Jovovich', first.pending));
  // The name is settled, so the next question is about the pick, on the corrected sentence.
  assert.match(second.reply, /Which Heat first/);
  assert.equal(second.pending?.pickYear, true);

  const third = validated(await turn('2027', second.pending));
  assert.deepEqual(players(third), [
    'MIA>BKN nikola-jovic',
    'MIA>BKN andrew-wiggins',
    'BKN>MIA michael-porter',
    // A pick said without a year is settled last, once the answer is in.
    'MIA>BKN pick',
  ]);

  // An answer that still matches nobody keeps the original question open.
  const stillLost = clarify(await turn('Zzyzx Qwerty', first.pending));
  const recovered = clarify(await turn('Nikola Jovic', stillLost.pending));
  assert.match(recovered.reply, /Which \w+ first/);

  // A made-up player is asked about whole, not picked apart into other players.
  const stranger = clarify(await turn('John Smithers to the Nets for Michael Porter Jr'));
  assert.match(stranger.reply, /couldn't find a player called "john smithers"/);
});

test('a fix for a four-team trade can send the added player to any team in the deal', async () => {
  const turn = validated(
    await say(
      'Nikola Jovic and Andrew Wiggins to Sacramento. Malik Monk to the Pistons. Duncan Robinson to the Heat. Keegan Murray to the Clippers. Derrick Jones to Sacramento.',
    ),
  );
  assert.equal(turn.result.valid, false);
  // Sacramento must shed salary and a player, and the Clippers must send more out; routing
  // those extra players only to each team's main partner makes the other side worse.
  assert.ok(turn.suggestions.length > 0, turn.reply);
  for (const s of turn.suggestions) assert.equal(s.result.valid, true, s.description);
  assert.doesNotMatch(turn.reply, /couldn't find a small change/);
});

test('the costlier extractor is used only on turns the rules cannot finish', async () => {
  // A stand-in for Claude: it records what it was asked and "understands" one garbled sentence.
  const asked: string[] = [];
  const outcomes: string[] = [];
  const player = (from: string, to: string, id: string) => ({
    from,
    to,
    kind: 'player' as const,
    player: id,
    pickYear: null,
    pickRound: null,
    pickOriginalTeam: null,
    cashAmount: null,
  });
  const standIn: Extractor = async (text) => {
    asked.push(text);
    if (/lego/i.test(text)) {
      return {
        transfers: [
          player('MIA', 'BKN', 'nikola-jovic'),
          player('MIA', 'BKN', 'andrew-wiggins'),
          player('BKN', 'MIA', 'michael-porter'),
        ],
        clarification: null,
        consents: null,
        waivedTradeBonuses: null,
      };
    }
    return { transfers: [], clarification: 'I could not follow that.', consents: null, waivedTradeBonuses: null };
  };
  const escalation = { extract: standIn, onResult: (outcome: string) => void outcomes.push(outcome) };
  const turn = (text: string, pending?: Extract<TurnResult, { status: 'clarify' }>['pending']) =>
    handleTurn({ text, pending, date: '2026-11-29' }, currentLeague, rules, escalation);

  // The rules understand this, so nothing is spent.
  validated(await turn('Vanderbilt to the Jazz for Josh Green'));
  assert.deepEqual(asked, []);

  // The rules stop at "lego"; the stand-in is asked once, and its trade is used.
  const garbled = 'the Miami Heat trade lego Andrew Wiggins to the Brooklyn Nets for Michael Porter Jr';
  const solved = validated(await turn(garbled));
  assert.equal(asked.length, 1);
  // It is given the sentence, and told which words matched nobody.
  const sent = String(asked[0]);
  assert.ok(sent.startsWith(garbled));
  assert.match(sent, /The words "lego" matched no player/);
  assert.deepEqual(players(solved), ['MIA>BKN nikola-jovic', 'MIA>BKN andrew-wiggins', 'BKN>MIA michael-porter']);
  assert.deepEqual(outcomes, ['solved']);

  // When it does no better, the rules' own question stands, with its follow-up intact.
  const lost = await turn('Zzyzx Qwerty to the Nets for Michael Porter Jr');
  assert.equal(lost.status, 'clarify');
  assert.match(lost.reply, /couldn't find a player called "zzyzx qwerty"/);
  assert.equal(lost.status === 'clarify' && lost.pending?.unknown, 'zzyzx qwerty');
  assert.equal(outcomes[1], 'no better');

  // A missing pick year is never sent on: the year was not said, so there is nothing to work out.
  const before = asked.length;
  const year = await turn('Heat send a first to the Bulls for a 2033 second');
  assert.equal(year.status, 'clarify');
  assert.equal(asked.length, before);

  // If it breaks (no credit, no network), the turn still ends with the rules' question.
  const broken = await handleTurn({ text: garbled, date: '2026-11-29' }, currentLeague, rules, {
    extract: async () => {
      throw new Error('out of credit');
    },
    onResult: (outcome) => void outcomes.push(outcome),
  });
  assert.equal(broken.status, 'clarify');
  assert.match(broken.reply, /couldn't find a player called "lego"/);
  assert.equal(outcomes[outcomes.length - 1], 'failed');

  // An answer to "who did you mean?" that still fails is passed on with the original sentence.
  asked.length = 0;
  const first = await handleTurn({ text: 'Zzyzx Qwerty to the Nets for Michael Porter Jr', date: '2026-11-29' }, currentLeague, rules);
  await turn('I mean Qwertyuiop', first.status === 'clarify' ? first.pending : undefined);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /Zzyzx Qwerty to the Nets[\s\S]*the fan answered: I mean Qwertyuiop/);
});

test('an answer that just leaves the misheard player out is not accepted', async () => {
  const garbled = 'the Miami Heat trade lego Andrew Wiggins to the Brooklyn Nets for Michael Porter Jr';
  const move = (from: string, to: string, id: string) => ({
    from,
    to,
    kind: 'player' as const,
    player: id,
    pickYear: null,
    pickRound: null,
    pickOriginalTeam: null,
    cashAmount: null,
  });
  const outcomes: string[] = [];
  // This stand-in "solves" the sentence by ignoring the word it couldn't place.
  const dropper: Extractor = async () => ({
    transfers: [move('MIA', 'BKN', 'andrew-wiggins'), move('BKN', 'MIA', 'michael-porter')],
    clarification: null,
    consents: null,
    waivedTradeBonuses: null,
  });
  const turn = await handleTurn({ text: garbled, date: '2026-11-29' }, currentLeague, rules, {
    extract: dropper,
    onResult: (outcome) => void outcomes.push(outcome),
  });
  // The trade is no bigger than the sentence without "lego", so the question about him stands.
  assert.equal(turn.status, 'clarify');
  assert.match(turn.reply, /couldn't find a player called "lego"/);
  assert.deepEqual(outcomes, ['no better']);
});

test('quiz trades are fair to guess and legal about half the time', () => {
  // The same "random" numbers every run.
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  let legal = 0;
  const seen = new Set<string>();
  const firstHints = { legal: new Set<string>(), illegal: new Set<string>() };
  for (let i = 0; i < 60; i++) {
    const proposal = quizTrade(currentLeague, '2026-11-30', random);
    const result = validateTrade(proposal, currentLeague);
    if (result.valid) legal++;
    seen.add(JSON.stringify(proposal.transfers));

    // Two teams, each sending players and nothing else.
    const teams = new Set(proposal.transfers.flatMap((t) => [t.from, t.to]));
    assert.equal(teams.size, 2);
    assert.ok(proposal.transfers.every((t) => t.asset.kind === 'player'));
    assert.ok(proposal.transfers.length >= 2 && proposal.transfers.length <= 4);

    // Never for a reason the game doesn't show: a veto, or a date a player can't be moved before.
    const hidden = result.issues.filter((issue) =>
      ['NO_TRADE_CLAUSE', 'NOT_YET_TRADABLE', 'AGGREGATION_RESTRICTED', 'UNKNOWN_PLAYER'].includes(issue.code),
    );
    assert.deepEqual(hidden, []);

    // Two hints, and the first never says how it turns out.
    const hints = quizHints(result, currentLeague);
    assert.equal(hints.length, 2);
    assert.ok(hints.every((hint) => hint.length > 20 && !/undefined|NaN/.test(hint)), hints.join(' | '));
    // Nor because of a trade exception, which the game doesn't show either.
    assert.ok(!result.teams.some((team) => team.method === 'exceptions'));
  }
  // The opening hint is checked over many more trades, so every kind turns up.
  for (let i = 0; i < 400; i++) {
    const result = validateTrade(quizTrade(currentLeague, '2026-11-30', random), currentLeague);
    firstHints[result.valid ? 'legal' : 'illegal'].add(quizHints(result, currentLeague)[0]);
  }
  // Every opening hint used for a legal trade is also used for an illegal one: it can't be read as a tell.
  for (const hint of firstHints.legal) assert.ok(firstHints.illegal.has(hint), `only legal trades get: ${hint}`);
  assert.ok(legal >= 20 && legal <= 40, `${legal} of 60 were legal`);
  assert.ok(seen.size > 50, 'the trades repeat too much');
});

test('each quiz level makes trades of its own shape, legal about half the time', () => {
  let seed = 11;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const shapes = {
    rookie: { teams: 2, most: 1 },
    pro: { teams: 2, most: 2 },
    allstar: { teams: 2, most: 3 },
    hof: { teams: 3, most: 2 },
  } as const;
  for (const [level, shape] of Object.entries(shapes) as [keyof typeof shapes, (typeof shapes)[keyof typeof shapes]][]) {
    let legal = 0;
    for (let i = 0; i < 40; i++) {
      const proposal = quizTrade(currentLeague, '2026-11-30', random, level);
      const result = validateTrade(proposal, currentLeague);
      if (result.valid) legal++;

      assert.equal(new Set(proposal.transfers.flatMap((t) => [t.from, t.to])).size, shape.teams, level);
      // No team sends more players to another than the level allows.
      const sent = new Map<string, number>();
      for (const t of proposal.transfers) sent.set(`${t.from}>${t.to}`, (sent.get(`${t.from}>${t.to}`) ?? 0) + 1);
      assert.ok(Math.max(...sent.values()) <= shape.most, `${level} sent ${Math.max(...sent.values())}`);
      // Every team both sends and receives.
      assert.ok(!result.issues.some((issue) => issue.code === 'EMPTY_SIDE'), level);
      // Above Pro, the answer never comes down to counting the roster.
      if (level === 'allstar' || level === 'hof') {
        assert.ok(!result.issues.some((issue) => issue.code === 'ROSTER_OVER'), `${level} decided by roster size`);
      }
    }
    assert.ok(legal >= 12 && legal <= 28, `${level}: ${legal} of 40 were legal`);
  }
});

test('the daily challenge is the same all day, changes by day, and can always be done', () => {
  const targets = new Set<string>();
  for (let day = 1; day <= 28; day++) {
    const date = `2026-12-${String(day).padStart(2, '0')}`;
    const { challenge, answer } = dailyChallenge(currentLeague, date);

    // Asking again on the same day gives the same challenge.
    assert.deepEqual(dailyChallenge(currentLeague, date).challenge, challenge);
    targets.add(`${challenge.player.id}>${challenge.to.id}`);

    // The player is on the team it says, and is worth trading for.
    const from = currentLeague.teams[challenge.from.id];
    assert.ok(from.roster.some((p) => p.id === challenge.player.id), date);
    assert.ok(challenge.player.salary >= 12_000_000, date);
    assert.notEqual(challenge.from.id, challenge.to.id);

    // There is a legal trade that does it, and it is counted among the ways.
    assert.ok(challenge.ways >= 1, date);
    assert.ok(meetsChallenge(answer, challenge), date);
    assert.equal(validateTrade(answer, currentLeague).valid, true, date);

    // A legal trade that leaves the player where he is doesn't count.
    assert.equal(meetsChallenge({ transfers: answer.transfers.filter((t) => t.from !== challenge.from.id) }, challenge), false);

    // Both teams' standing is given, with nothing about the answer.
    assert.deepEqual(challenge.before.map((b) => b.teamId), [challenge.from.id, challenge.to.id]);
  }
  assert.ok(targets.size >= 24, `only ${targets.size} different challenges in 28 days`);
});

test('a trade to fix is not legal, and has a known fix that keeps its main player', () => {
  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 12; i++) {
    const { proposal, puzzle } = fixTrade(currentLeague, '2026-11-30', random);
    assert.equal(validateTrade(proposal, currentLeague).valid, false);
    assert.ok(keeps(proposal, puzzle.keep), 'the main player is in the trade');
    assert.ok(puzzle.fixes.length > 0);
    assert.ok(puzzle.changes >= 1 && puzzle.changes <= 3);
    assert.equal(puzzle.rosters.length, 2);
    for (const t of proposal.transfers) {
      const roster = puzzle.rosters.find((r) => r.teamId === t.from)!;
      assert.ok(t.asset.kind === 'player' && roster.players.some((p) => p.id === (t.asset as { playerId: string }).playerId));
    }
  }
});

test('a swap counts as one change', () => {
  const player = (playerId: string) => ({ from: 'LAL', to: 'UTA', asset: { kind: 'player' as const, playerId } });
  const before: TradeProposal = { transfers: [player('a'), player('b')] };
  assert.equal(changesBetween(before, { transfers: [player('a'), player('c')] }), 1);
  assert.equal(changesBetween(before, { transfers: [player('a')] }), 1);
  assert.equal(changesBetween(before, { transfers: [player('a'), player('b'), player('c'), player('d')] }), 2);
});

test('a higher-or-lower deck never puts two players on nearly the same pay side by side', () => {
  const deck = higherDeck(currentLeague, 40);
  assert.equal(deck.length, 40);
  assert.equal(new Set(deck.map((p) => p.id)).size, 40);
  for (let i = 1; i < deck.length; i++) {
    const [a, b] = [deck[i - 1].salary, deck[i].salary];
    assert.ok(Math.abs(a - b) >= Math.min(a, b) * 0.04, `${deck[i - 1].name} and ${deck[i].name}`);
  }
});

test('a Blitz batch is ten two-team trades with both verdicts in it', () => {
  let seed = 11;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const trades = blitzTrades(currentLeague, '2026-11-30', random);
  assert.equal(trades.length, 10);
  const verdicts = trades.map((proposal) => {
    assert.equal(new Set(proposal.transfers.flatMap((t) => [t.from, t.to])).size, 2);
    return validateTrade(proposal, currentLeague).valid;
  });
  assert.ok(verdicts.includes(true) && verdicts.includes(false));
});

test('each level of the games deals what it says', () => {
  let seed = 23;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  // Fix the trade: one change on the lower levels, at least two on the highest.
  for (const level of ['rookie', 'pro'] as const) {
    assert.equal(fixTrade(currentLeague, '2026-11-30', random, level).puzzle.changes, 1);
  }
  assert.ok(fixTrade(currentLeague, '2026-11-30', random, 'hof').puzzle.changes >= 2);

  // Higher or lower: far apart at the bottom, close at the top.
  const gaps = (level: 'rookie' | 'hof') => {
    const deck = higherDeck(currentLeague, 20, random, level);
    return deck.slice(1).map((p, i) => Math.abs(p.salary - deck[i].salary) / Math.min(p.salary, deck[i].salary));
  };
  assert.ok(gaps('rookie').every((by) => by >= 0.6));
  const tight = gaps('hof');
  assert.ok(tight.every((by) => by >= 0.02));
  assert.ok(tight.filter((by) => by <= 0.15).length >= tight.length / 2, 'most Hall of Famer pairs are close');

  // A run that continues is measured from the man it follows.
  const next = higherDeck(currentLeague, 1, random, 'rookie', 10_000_000)[0];
  assert.ok(Math.abs(next.salary - 10_000_000) / Math.min(next.salary, 10_000_000) >= 0.6);

  // Blitz: three-team trades only on the highest level.
  const teams = (level: 'rookie' | 'hof') =>
    blitzTrades(currentLeague, '2026-11-30', random, level).map((t) => new Set(t.transfers.flatMap((x) => [x.from, x.to])).size);
  assert.ok(teams('rookie').every((n) => n === 2));
  assert.ok(teams('hof').includes(3));
});

const seededRandom = (start: number) => {
  let seed = start;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
};

test('who is it: the clues describe the player, and guesses are judged by name', () => {
  const random = seededRandom(61);
  for (const level of ['rookie', 'pro', 'allstar', 'hof'] as const) {
    const puzzle = whoPuzzle(currentLeague, '2026-11-30', random, level);
    assert.equal(puzzle.clues.length, 6);
    const team = Object.values(currentLeague.teams).find((t) => t.roster.some((p) => p.id === puzzle.id))!;
    assert.equal(puzzle.answer.team, team.name);
    assert.ok(puzzle.clues[4].includes(team.name));
    // Nothing before the team clue names him or his team.
    for (const clue of puzzle.clues.slice(0, 4)) {
      assert.ok(!clue.includes(team.name) && !clue.includes(puzzle.answer.name), clue);
    }
    assert.deepEqual(whoGuess(currentLeague, puzzle.id, puzzle.answer.name), { result: 'right' });
    // The two hardest levels aren't told his conference up front.
    assert.equal(/Conference/.test(puzzle.clues[0]), level === 'rookie' || level === 'pro', puzzle.clues[0]);
  }
  // Rookie keeps to the best paid.
  assert.ok(whoPuzzle(currentLeague, '2026-11-30', random, 'rookie').answer.salary >= 28_000_000);

  const poeltl = currentLeague.teams.TOR.roster.find((p) => p.id === 'jakob-poeltl')!;
  assert.equal(whoGuess(currentLeague, poeltl.id, 'I think it is Jakob Poeltl').result === 'right' || whoGuess(currentLeague, poeltl.id, 'Jakob Poeltl').result === 'right', true);
  assert.equal(whoGuess(currentLeague, poeltl.id, 'Scottie Barnes').result, 'wrong');
  assert.equal(whoGuess(currentLeague, poeltl.id, 'zzzz qqqq').result, 'unclear');
  assert.ok(cluesFor(poeltl, currentLeague.teams.TOR, currentLeague, '2026-11-30')[5].includes('J. P.'));
});

test('a challenge code always deals the same ten trades', () => {
  const deal = (seed: string) =>
    blitzTrades(currentLeague, challengeDate(333), seeded(`challenge-pro-${seed}`), 'pro').map((t) => JSON.stringify(t.transfers));
  assert.deepEqual(deal('k7q2m'), deal('k7q2m'));
  assert.notDeepEqual(deal('k7q2m'), deal('k7q2n'));
  assert.equal(deal('k7q2m').length, 10);
  assert.equal(challengeDate(0), '2026-01-01');
  assert.equal(challengeDate(333), '2026-11-30');
});

test('a GM mission can be done, and making its trades changes the league', () => {
  const random = seededRandom(53);
  for (const level of ['rookie', 'pro', 'allstar', 'hof'] as const) {
    const mission = gmMission(currentLeague, '2026-11-30', random, level);
    const progress = { teamId: mission.team.id, line: mission.line, trades: [] };
    const start = gmState(currentLeague, progress);
    assert.equal(start.done, false);
    assert.ok(start.over > 0);
    assert.ok(mission.par >= 1 && mission.par <= mission.moves);
    assert.equal(mission.solution.length, mission.par);
    // The best paid are off the table, more of them as the levels go up, and the way found leaves them alone.
    const most = { rookie: 0, pro: 1, allstar: 2, hof: 3 }[level];
    assert.ok(mission.locked.length <= most);
    if (level === 'rookie') assert.equal(mission.locked.length, 0);
    for (const kept of mission.locked) {
      assert.ok(mission.solution.every((step) => !step.includes(`sends ${kept.name} `)), `${kept.name} stays`);
    }
    const withLocks = gmState(currentLeague, { ...progress, locked: mission.locked.map((p) => p.id) });
    assert.equal(withLocks.roster.filter((p) => p.locked).length, mission.locked.length);
  }

  // A real trade, made: the players change teams and the payrolls move by the difference.
  const lal = currentLeague.teams.LAL;
  const uta = currentLeague.teams.UTA;
  const out = [...lal.roster].filter((p) => !p.twoWay && !p.noTradeClause).sort((a, b) => b.salary - a.salary);
  const back = [...uta.roster].filter((p) => !p.twoWay && !p.noTradeClause).sort((a, b) => a.salary - b.salary);
  const found = out
    .flatMap((a) => back.filter((b) => b.salary < a.salary).map((b) => ({ a, b })))
    .map(({ a, b }) => ({
      a,
      b,
      proposal: {
        transfers: [
          { from: 'LAL', to: 'UTA', asset: { kind: 'player' as const, playerId: a.id } },
          { from: 'UTA', to: 'LAL', asset: { kind: 'player' as const, playerId: b.id } },
        ],
        date: '2026-11-30',
      },
    }))
    .find(({ proposal }) => validateTrade(proposal, currentLeague).valid);
  assert.ok(found, 'some legal Lakers-Jazz swap exists');
  const after = applyTrade(currentLeague, found.proposal, validateTrade(found.proposal, currentLeague));
  assert.ok(after.teams.UTA.roster.some((p) => p.id === found.a.id));
  assert.ok(after.teams.LAL.roster.some((p) => p.id === found.b.id));
  assert.equal(after.teams.LAL.teamSalary, lal.teamSalary - found.a.salary + found.b.salary);
  assert.equal(overLine(after.teams.LAL, 'tax', after), overLine(lal, 'tax', currentLeague) - found.a.salary + found.b.salary);
  // The real league is untouched, and replaying gives the same league again.
  assert.ok(currentLeague.teams.LAL.roster.some((p) => p.id === found.a.id));
  assert.deepEqual(replay(currentLeague, [found.proposal]).teams.LAL.roster.map((p) => p.id).sort(), after.teams.LAL.roster.map((p) => p.id).sort());
});

test('the leaderboard keeps each player\'s best, ranks them, and forgets a player who leaves', () => {
  const board = openBoard(':memory:');
  const ann = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const bob = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
  const cal = 'cccccccc-3333-4333-8333-cccccccccccc';

  // Nothing counts before joining, and a name has to be a name.
  assert.throws(() => board.report(ann, 'blitz', 'pro', 9), BoardError);
  assert.throws(() => board.join(ann, 'x'), BoardError);
  assert.throws(() => board.join(ann, '<script>'), BoardError);
  assert.throws(() => board.join('short', 'Ann'), BoardError);
  assert.deepEqual(board.join(ann, '  Ann   B  '), { name: 'Ann B' });
  board.join(bob, 'Bob');
  board.join(cal, 'Cal');

  // The best is kept; a lower score later changes nothing.
  assert.deepEqual(board.report(ann, 'blitz', 'pro', 9), { kept: true });
  assert.deepEqual(board.report(ann, 'blitz', 'pro', 7), { kept: false });
  assert.deepEqual(board.report(ann, 'blitz', 'pro', 12), { kept: true });
  board.report(bob, 'blitz', 'pro', 12);
  board.report(cal, 'blitz', 'pro', 4);
  // Each level is its own board.
  board.report(cal, 'blitz', 'hof', 3);

  const pro = board.view('blitz', 'pro', null, cal);
  assert.equal(pro.players, 3);
  assert.deepEqual(
    pro.top.map((row) => [row.rank, row.name, row.value, row.you]),
    [
      [1, 'Ann B', 12, false],
      [1, 'Bob', 12, false],
      [3, 'Cal', 4, true],
    ],
  );
  assert.equal(JSON.stringify(pro).includes(ann), false, 'ids never leave the server');
  assert.equal(board.view('blitz', 'hof', null).top.length, 1);

  // Scores no game could give, and boards that don't exist, are refused.
  assert.throws(() => board.report(ann, 'blitz', 'pro', 61), BoardError);
  assert.throws(() => board.report(ann, 'blitz', 'pro', 2.5), BoardError);
  assert.throws(() => board.report(ann, 'blitz', 'legend', 5), BoardError);
  assert.throws(() => board.report(ann, 'nonsense', 'pro', 5), BoardError);
  assert.throws(() => board.report(ann, 'dailySolved', null, 50), BoardError, 'days solved is counted here, not reported');

  // A job title rides along with the name, and has to be a rung of the ladder.
  assert.deepEqual(pro.top.map((row) => row.title), [0, 0, 0]);
  assert.deepEqual(board.title(bob, 3), { title: 3 });
  assert.equal(board.view('blitz', 'pro', null).top.find((row) => row.name === 'Bob')?.title, 3);
  assert.throws(() => board.title(bob, 6), BoardError);
  assert.throws(() => board.title(bob, 1.5), BoardError);
  assert.throws(() => board.title('dddddddd-4444-4444-8444-dddddddddddd', 1), BoardError, 'not joined');

  // A new name shows at once; leaving removes the player everywhere.
  board.join(bob, 'Bobby');
  assert.ok(board.view('blitz', 'pro', null).top.some((row) => row.name === 'Bobby'));
  board.leave(ann);
  assert.deepEqual(board.view('blitz', 'pro', null).top.map((row) => row.name), ['Bobby', 'Cal']);
  assert.throws(() => board.report(ann, 'blitz', 'pro', 20), BoardError);
  board.close();
});

test('a daily challenge reaches the leaderboard only with a trade that solves it', () => {
  const board = openBoard(':memory:');
  const ann = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const bob = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
  board.join(ann, 'Ann');
  board.join(bob, 'Bob');
  const today = new Date().toISOString().slice(0, 10);
  const { challenge, answer } = dailyChallenge(currentLeague, today);

  // A trade that doesn't do what the day asks, or one from another day, is refused.
  const other = { transfers: answer.transfers.filter((t) => !(t.asset.kind === 'player' && t.asset.playerId === challenge.player.id)), date: today };
  assert.throws(() => board.solveDaily(ann, today, other, 1, currentLeague), BoardError);
  assert.throws(() => board.solveDaily(ann, '2020-01-01', answer, 1, currentLeague), BoardError);
  assert.throws(() => board.solveDaily(ann, today, answer, 0, currentLeague), BoardError);

  assert.deepEqual(board.solveDaily(ann, today, answer, 3, currentLeague), { kept: true });
  assert.deepEqual(board.solveDaily(bob, today, answer, 1, currentLeague), { kept: true });
  // Fewer tries is better, and solving the same day again doesn't count twice.
  board.solveDaily(ann, today, answer, 5, currentLeague);
  const day = board.view('daily', null, today, ann);
  assert.deepEqual(day.top.map((row) => [row.rank, row.name, row.value]), [[1, 'Bob', 1], [2, 'Ann', 3]]);
  assert.deepEqual(board.view('dailySolved', null, null).top.map((row) => [row.name, row.value]).sort(), [['Ann', 1], ['Bob', 1]]);
  board.close();
});

test('several picks can be said at once, and a pick with no year is a choice from what the team has', async () => {
  const turn = (text: string, pending?: Extract<TurnResult, { status: 'clarify' }>['pending']) =>
    handleTurn({ text, pending, date: '2026-11-29' }, currentLeague, rules);
  const picks = (t: TurnResult) =>
    validated(t).proposal.transfers.flatMap((x) => (x.asset.kind === 'pick' ? [`${x.from} ${x.asset.year} R${x.asset.round} ${x.asset.originalTeam}`] : []));

  // A list of years is one pick for each.
  const listed = await turn('Thunder send their 2029, 2031 and 2033 firsts and Isaiah Hartenstein to Miami for Giannis Antetokounmpo');
  assert.deepEqual(picks(listed), ['OKC 2029 R1 OKC', 'OKC 2031 R1 OKC', 'OKC 2033 R1 OKC']);

  // A count with no years is asked about, with the team's own tradable picks to choose from.
  const okc = tradablePicks(currentLeague.teams.OKC, currentLeague).filter((p) => p.round === 1);
  const asked = await turn('Thunder send two firsts and Isaiah Hartenstein to Miami for Giannis Antetokounmpo');
  assert.equal(asked.status, 'clarify');
  if (asked.status !== 'clarify') return;
  assert.match(asked.reply, /Which 2 Thunder firsts/);
  assert.equal(asked.choose, 2, 'the app is told two answers are wanted, so both can be marked before sending');
  // Both marked and sent together, as the app does.
  const together = await turn(`${asked.options![0].say} and ${asked.options![1].say}`, asked.pending);
  assert.deepEqual(picks(together), [okc[0], okc[1]].map((p) => `OKC ${p.year} R1 ${p.originalTeam}`));
  assert.equal(asked.options?.length, okc.length);
  assert.deepEqual(asked.pending?.pick, { team: 'OKC', round: 1 });

  // One answer leaves one more to choose; the pick already chosen is no longer on offer.
  const one = await turn(asked.options![0].say, asked.pending);
  assert.equal(one.status, 'clarify');
  if (one.status !== 'clarify') return;
  assert.match(one.reply, /Which Thunder first/);
  assert.equal(one.choose, undefined);
  assert.equal(one.options?.length, okc.length - 1);
  const both = await turn(one.options![0].say, one.pending);
  assert.deepEqual(picks(both), [okc[0], okc[1]].map((p) => `OKC ${p.year} R1 ${p.originalTeam}`));

  // A team with no more picks than were asked for sends what it has, and says so.
  const firsts = (team: (typeof currentLeague.teams)[string]) => tradablePicks(team, currentLeague).filter((p) => p.round === 1).length;
  const few = Object.values(currentLeague.teams)
    .filter((team) => firsts(team) > 0)
    .sort((x, y) => firsts(x) - firsts(y))[0];
  const other = Object.values(currentLeague.teams).find((team) => team.id !== few.id)!;
  const { proposal, notes, questions } = interpretTrade(
    {
      transfers: Array.from({ length: firsts(few) + 1 }, () => ({ from: few.id, to: other.id, kind: 'pick' as const, player: null, pickYear: null, pickRound: 1, pickOriginalTeam: null, cashAmount: null })),
      clarification: null,
    },
    currentLeague,
  );
  assert.deepEqual(questions, []);
  assert.equal(proposal.transfers.length, firsts(few));
  assert.match(notes[0], /can trade only \d+ firsts?/);

  // Swaps and made-up protections are owned up to, not quietly dropped.
  const swap = await turn('Thunder send Isaiah Hartenstein and a 2030 pick swap to Miami for Giannis Antetokounmpo');
  assert.match(swap.reply, /Pick swaps aren't something I can check yet/);
  const guarded = await turn('Thunder send Isaiah Hartenstein and a top four protected 2031 first to Miami for Giannis Antetokounmpo');
  assert.match(guarded.reply, /^I can't put new protections on a pick yet/);
  assert.deepEqual(picks(guarded), ['OKC 2031 R1 OKC']);
});

test('a dump is given a token return, and teams that could take the contract are found', async () => {
  const turn = (text: string) => handleTurn({ text, date: '2026-11-29' }, currentLeague, rules);

  // The player to move: the best-paid man some team could take without sending salary back.
  const everyone = Object.values(currentLeague.teams).flatMap((team) => team.roster.map((player) => ({ player, team })));
  const movable = everyone
    .filter(({ player }) => !player.noTradeClause && !player.twoWay && !(player.tradableOn && player.tradableOn > '2026-11-29'))
    .sort((a, b) => b.player.salary - a.player.salary)
    .find(({ player, team }) => canTake(team.id, [{ kind: 'player', playerId: player.id }], currentLeague, [], '2026-11-29').length > 0);
  assert.ok(movable, 'somebody in the league can be taken outright');
  const { player, team } = movable;
  const able = canTake(team.id, [{ kind: 'player', playerId: player.id }], currentLeague, [], '2026-11-29');
  for (const taker of able) assert.equal(taker.result.valid, true);

  // Asked about, the answer names those teams and offers each as a trade.
  const asked = await turn(`Who can take ${player.name}?`);
  assert.equal(asked.status, 'clarify');
  if (asked.status !== 'clarify') return;
  assert.match(asked.reply, /can take/);
  assert.equal(asked.options?.length, Math.min(able.length, 6));
  assert.equal(validated(await turn(asked.options![0].say)).result.valid, true);

  // Dumped on a team that can't take him, the first fix is a team that can.
  const cannot = Object.values(currentLeague.teams).find((t) => t.id !== team.id && !able.some((a) => a.teamId === t.id))!;
  const dumped = validated(await turn(`${team.name} dump ${player.name} on the ${cannot.name}`));
  assert.match(dumped.reply, /^A trade needs something going each way/);
  assert.ok(dumped.proposal.transfers.some((t) => t.from === cannot.id && t.asset.kind !== 'player'), 'a token comes back');
  assert.equal(dumped.result.valid, false);
  assert.match(dumped.suggestions[0].description, /takes .+ instead/);
  assert.equal(validateTrade(dumped.suggestions[0].proposal, currentLeague).valid, true);

  // Nobody can take the best-paid player in the league for nothing.
  const star = everyone.sort((a, b) => b.player.salary - a.player.salary)[0].player;
  assert.match((await turn(`who can take ${star.name}`)).reply, /No team can take/);
});

test('a name the phone garbled, and the answer that follows, both reach the player', async () => {
  const turn = (text: string, pending?: Extract<TurnResult, { status: 'clarify' }>['pending']) =>
    handleTurn({ text, pending, date: '2026-12-03' }, currentLeague, rules);
  const murray = Object.values(currentLeague.teams)
    .flatMap((team) => team.roster.map((player) => ({ player, team })))
    .find(({ player }) => player.id === 'dejounte-murray');
  if (!murray) return; // He has left the data: nothing to check against.
  const other = Object.values(currentLeague.teams).find((team) => team.id !== murray.team.id)!;
  const moved = (t: TurnResult) =>
    validated(t).proposal.transfers.some((x) => x.asset.kind === 'player' && x.asset.playerId === 'dejounte-murray' && x.to === other.id);

  // What the phone wrote for "Dejounte Murray" is known.
  assert.ok(moved(await turn(`${murray.team.name} trade the Gente Mary to the ${other.name}`)));

  // A word of doubt is not a player: the question is about the name, not about "probably".
  const asked = await turn(`the ${murray.team.name} probably can trade Blorptastic Vennix to the ${other.name}`);
  assert.equal(asked.status, 'clarify');
  assert.doesNotMatch(asked.reply, /probably/);
  assert.match(asked.reply, /couldn't find a player called "blorptastic vennix"/i);

  // The answer, misheard again but sounding right, settles it.
  if (asked.status !== 'clarify') return;
  assert.ok(moved(await turn('I said the dejounte marry', asked.pending)));
});

test("a name the phone got wrong is found in its other guesses, by ear, or offered to tap", async () => {
  const murray = Object.values(currentLeague.teams)
    .flatMap((team) => team.roster.map((player) => ({ player, team })))
    .find(({ player }) => player.id === 'dejounte-murray');
  if (!murray) return; // He has left the data: nothing to check against.
  const home = murray.team;
  const other = Object.values(currentLeague.teams).find((team) => team.id !== home.id)!;
  const turn = (text: string, alternatives?: string[], pending?: Extract<TurnResult, { status: 'clarify' }>['pending']) =>
    handleTurn({ text, alternatives, pending, date: '2026-12-03' }, currentLeague, rules);
  const moved = (t: TurnResult) =>
    validated(t).proposal.transfers.some((x) => x.asset.kind === 'player' && x.asset.playerId === 'dejounte-murray' && x.to === other.id);

  // The first guess is nonsense; a later one is the sentence. The reply says which was used.
  const guessed = await turn(`${home.name} trade the fridge on Tuesday to the ${other.name}`, [
    `${home.name} trade the fridge and Tuesday to the ${other.name}`,
    `${home.name} trade Dejounte Murray to the ${other.name}`,
  ]);
  assert.ok(moved(guessed));
  assert.match(guessed.reply, /^I heard ".*Dejounte Murray.*"\. /);
  // A first guess that works is used as it is, and nothing is said about hearing.
  const plain = await turn(`${home.name} trade Dejounte Murray to the ${other.name}`, ['something else entirely']);
  assert.ok(moved(plain));
  assert.doesNotMatch(plain.reply, /^I heard/);

  // With his team named, a name that only sounds like his is taken to be him, and the reply says so.
  const byEar = await turn(`${home.name} trade Dejante Murry to the ${other.name}`);
  assert.ok(moved(byEar), byEar.reply);

  // With no team to narrow it down, the closest players are offered, and tapping one settles it.
  const offered = await turn(`trade Gentay Murry to the ${other.name}`);
  if (offered.status === 'clarify' && offered.options) {
    const choice = offered.options.find((option) => option.label === 'Dejounte Murray');
    assert.ok(choice, `he is among: ${offered.options.map((option) => option.label).join(', ')}`);
    assert.ok(moved(await turn(choice.say, undefined, offered.pending)));
  } else {
    // Or it was sure enough to take him outright.
    assert.ok(moved(offered), offered.reply);
  }

  // An everyday word is not a player because it shares a few consonants with one.
  const everyday = await turn(`${home.name} trade tomorrow to the ${other.name}`);
  assert.equal(everyday.status, 'clarify', everyday.reply);

  // Nonsense is not matched to anyone, on a team or off it.
  const lost = await turn(`${home.name} trade Zzyzx Qwerty to the ${other.name}`);
  assert.equal(lost.status, 'clarify');
  assert.match(lost.reply, /couldn't find a player called "zzyzx qwerty"/i);
  if (lost.status === 'clarify') assert.equal(lost.options, undefined);

  // By ear, on his own team he stands well clear of everyone else.
  const scores = home.roster.map((player) => ({ id: player.id, score: alikeByEar('gente mary', player.name) })).sort((a, b) => b.score - a.score);
  assert.equal(scores[0].id, 'dejounte-murray');
  assert.ok(scores[0].score - scores[1].score > 0.15);
});

test('a question between players who share a name can be answered with a tap', async () => {
  const turn = (text: string, pending?: Extract<TurnResult, { status: 'clarify' }>['pending']) =>
    handleTurn({ text, pending, date: '2026-12-03' }, currentLeague, rules);
  const everyone = Object.values(currentLeague.teams).flatMap((team) => team.roster.map((player) => ({ player, team })));
  const murrays = everyone.filter(({ player }) => /Murray/.test(player.name));
  const dejounte = murrays.find(({ player }) => player.id === 'dejounte-murray');
  if (!dejounte || murrays.length < 2) return; // The data no longer has this case.
  const other = Object.values(currentLeague.teams).find((team) => !murrays.some((m) => m.team.id === team.id))!;

  // A last name several players share is a question, and each of them is an answer to tap.
  const asked = await turn(`trade Murray to the ${other.name}`);
  assert.equal(asked.status, 'clarify');
  if (asked.status !== 'clarify') return;
  assert.match(asked.reply, /^Did you mean /);
  assert.deepEqual([...(asked.options ?? []).map((option) => option.label)].sort(), murrays.map(({ player }) => player.name).sort());
  const choice = asked.options!.find((option) => option.label === 'Dejounte Murray')!;
  const settled = validated(await turn(choice.say, asked.pending));
  assert.ok(settled.proposal.transfers.some((t) => t.asset.kind === 'player' && t.asset.playerId === 'dejounte-murray' && t.to === other.id));

  // What a phone wrote for him, with the start of his name as a word of its own: he is offered, first.
  const garbled = await turn(`trade the hunter Murray to the ${other.name}`);
  if (garbled.status === 'clarify') assert.equal(garbled.options?.[0]?.label, 'Dejounte Murray', garbled.reply);
  else assert.ok(garbled.proposal.transfers.some((t) => t.asset.kind === 'player' && t.asset.playerId === 'dejounte-murray'));

  // Of two names that sound alike, the one whose words were said exactly is the one meant.
  const jovic = everyone.find(({ player }) => player.id === 'nikola-jovic');
  const jokic = everyone.find(({ player }) => player.id === 'nikola-jokic');
  if (jovic && jokic) {
    const away = Object.values(currentLeague.teams).find((team) => team.id !== jovic.team.id && team.id !== jokic.team.id)!;
    const heard = validated(await turn(`trade Nicola Jovic to the ${away.name}`));
    assert.ok(heard.proposal.transfers.some((t) => t.asset.kind === 'player' && t.asset.playerId === 'nikola-jovic'));
  }
});

test('a player sent one way to a team that cannot absorb him is answered with every package that works', async () => {
  const turn = (text: string) => handleTurn({ text, date: '2026-11-29' }, currentLeague, rules);
  const date = '2026-11-29';
  const free = (p: { noTradeClause?: boolean; twoWay?: boolean; tradableOn?: string }) =>
    !p.noTradeClause && !p.twoWay && !(p.tradableOn && p.tradableOn > date);

  // A well-paid player and a team that can take him only by sending players back.
  let found: { player: { id: string; name: string }; from: string; to: string; total: number } | undefined;
  const teams = Object.values(currentLeague.teams);
  search: for (const team of teams) {
    for (const player of team.roster.filter((p) => free(p) && p.salary > 20_000_000)) {
      const asked = { date, transfers: [{ from: team.id, to: '', asset: { kind: 'player' as const, playerId: player.id } }] };
      for (const other of teams) {
        if (other.id === team.id) continue;
        const proposal = { ...asked, transfers: [{ ...asked.transfers[0], to: other.id }] };
        const { total } = returnPackages(proposal, team.id, other.id, currentLeague);
        if (total > 1) {
          found = { player, from: team.id, to: other.id, total };
          break search;
        }
      }
    }
  }
  assert.ok(found, 'some team has more than one way to take a well-paid player');

  const answer = validated(await turn(`trade ${found.player.name} to the ${currentLeague.teams[found.to].name}`));
  assert.equal(answer.result.valid, false);
  assert.match(answer.reply, /can't take .+ without sending salary back\. I found \d+ ways/);
  assert.equal(answer.ways, found.total);
  const packages = answer.suggestions.filter((s) => /sends back/.test(s.description));
  assert.ok(packages.length > 1);
  for (const option of packages) {
    assert.equal(validateTrade(option.proposal, currentLeague).valid, true);
    // The player asked about still goes where he was sent, and only the other team's players come back.
    assert.ok(option.proposal.transfers.some((t) => t.to === found!.to && t.asset.kind === 'player' && t.asset.playerId === found!.player.id));
    assert.ok(option.proposal.transfers.every((t) => t.asset.kind === 'player'));
  }
  // No package shown is another with a passenger, and no two lead with the same player.
  const leads = packages.map((s) => s.lines![0].split(' sends back ')[1].split(' (')[0]);
  assert.equal(new Set(leads).size, leads.length);
});

test('a Cap Room board has a best set that fits, and nothing that fits costs more', () => {
  let seed = 7;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);
  for (const level of ['rookie', 'pro', 'allstar', 'hof'] as const) {
    for (let round = 0; round < 25; round++) {
      const board = roomBoard(currentLeague, random, level);
      assert.equal(board.best.length, board.spots);
      assert.equal(new Set(board.players.map((p) => p.salary)).size, board.players.length, 'no two are paid the same');
      const cost = (ids: string[]) => ids.reduce((sum, id) => sum + board.players.find((p) => p.id === id)!.salary, 0);
      assert.equal(cost(board.best), board.bestTotal);
      assert.ok(board.bestTotal <= board.room);
      assert.ok(board.bestTotal >= board.room * 0.9, 'the best set uses most of the room');
      assert.deepEqual(bestFit(board.players, board.spots, board.room)!.ids, board.best);
      // Some sets go over, or there would be nothing to get wrong.
      const sorted = [...board.players].sort((a, b) => b.salary - a.salary);
      assert.ok(cost(sorted.slice(0, board.spots).map((p) => p.id)) > board.room);
    }
  }
});
