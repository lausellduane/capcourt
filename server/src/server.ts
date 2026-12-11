import { heldPicks } from './draft.ts';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { BoardError, openBoard } from './board.ts';
import { dailyChallenge, seeded } from './daily.ts';
import { currentLeague } from './data/current-2026-27.ts';
import { fixTrade } from './fix.ts';
import type { GmProgress } from './gamePuzzles.ts';
import { gmHint, gmMission, gmState, replay } from './gm.ts';
import { higherDeck } from './higher.ts';
import { ExtractionError, MODEL, createClaudeExtractor } from './parse/claude.ts';
import { evaluate, handleTurn, withoutFixes } from './parse/converse.ts';
import type { Escalation, Evaluation, PendingQuestion } from './parse/converse.ts';
import { levelOf } from './levels.ts';
import { dailyAllowance, numberFrom } from './limits.ts';
import { createRuleExtractor } from './parse/rules.ts';
import { blitzTrades, challengeDate, quizHints, quizTrade } from './quiz.ts';
import { roomBoard } from './room.ts';
import { whoGuess, whoPuzzle } from './who.ts';
import { byteRange } from './range.ts';
import { SpeechRequestError, loadSpeechModel, speak } from './speech.ts';
import type { League, TradeProposal } from './types.ts';

const PORT = Number(process.env.PORT ?? 8787);

/** The recognizer's other guesses at a sentence, as the app sent them: a few short strings at most. */
const otherGuesses = (sent: unknown): string[] =>
  Array.isArray(sent) ? sent.filter((guess): guess is string => typeof guess === 'string' && guess.length <= 400).slice(0, 5) : [];

// The leaderboard's file. CAPCOURT_DATA_DIR moves it, for a host that keeps data somewhere of its own.
// TRADEMIC_DATA_DIR, the variable's old name, is still read, so a server started with the old settings keeps its data.
const board = openBoard(
  `${process.env.CAPCOURT_DATA_DIR ?? process.env.TRADEMIC_DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url))}/leaderboard.db`,
);
const MAX_BODY = 1_000_000;

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(body));
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Body is not valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

// The free rule-based extractor understands every sentence it can. With
// Claude credentials, a sentence it gets stuck on is handed to Claude once;
// without them it works alone. So Claude is paid for only on the turns that
// need it.
const rules = createRuleExtractor();
const hasClaude = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

const usage = { turns: 0, escalated: 0 };

// The server can be reached from the internet, so what costs money or a lot of work has a cap for the day,
// for everyone together. Past it the app still works: sentences are parsed by the rules alone, and the
// phone speaks in its own voice. MAX_CLAUDE_TURNS_PER_DAY and MAX_SPEECH_PER_DAY change them; 0 is no cap.
const claudeToday = dailyAllowance(numberFrom(process.env.MAX_CLAUDE_TURNS_PER_DAY, 300));
const speechToday = dailyAllowance(numberFrom(process.env.MAX_SPEECH_PER_DAY, 5000));

const escalation: Escalation | undefined = hasClaude
  ? {
      extract: createClaudeExtractor(),
      onResult: (outcome, error) => {
        usage.escalated++;
        claudeToday.take();
        if (!claudeToday.left()) console.warn(`Claude: today's cap of ${claudeToday.max} turns is reached; the rule-based parser works alone until midnight UTC.`);
        const share = `${usage.escalated} of ${usage.turns} turns sent to Claude so far`;
        if (outcome !== 'failed') {
          console.log(`Claude: ${outcome} (${share}).`);
        } else if (error instanceof Anthropic.APIError) {
          console.error(`Claude API error ${error.status ?? ''}; kept the rule-based answer (${share}).`);
        } else {
          console.error(`Claude failed: ${error instanceof Error ? error.message : String(error)}; kept the rule-based answer.`);
        }
      },
    }
  : undefined;

// A day's challenge takes a moment to work out, and is asked for by every player: kept once made.
const dailies = new Map<string, ReturnType<typeof dailyChallenge>['challenge']>();
function daily(date: string) {
  let challenge = dailies.get(date);
  if (!challenge) {
    challenge = dailyChallenge(currentLeague, date).challenge;
    dailies.set(date, challenge);
    if (dailies.size > 14) dailies.delete(dailies.keys().next().value!);
  }
  return challenge;
}

/**
 * A trade that is a try at the day's challenge, while the player hasn't solved
 * it, is answered without fixes. `date` is the day the app says is still open.
 */
function holdBackFixes<T extends { status: string }>(turn: T, date: unknown, league: League): T {
  if (turn.status !== 'validated' || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return turn;
  const evaluation = turn as unknown as Evaluation;
  const challenge = daily(date);
  const isTry = evaluation.proposal.transfers.some(
    (t) =>
      t.asset.kind === 'player' &&
      t.asset.playerId === challenge.player.id &&
      t.from === challenge.from.id &&
      t.to === challenge.to.id,
  );
  return isTry ? (withoutFixes(evaluation, league) as unknown as T) : turn;
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  // The address without its question mark, and what follows it.
  const { pathname: path, searchParams: query } = new URL(req.url ?? '/', 'http://localhost');
  const askedLevel = () => levelOf(query.get('level')).id;
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true });

  // Names the phone's speech recognizer should expect, so unusual names are less
  // likely to be misheard.
  if (req.method === 'GET' && req.url === '/api/vocabulary') {
    const phrases = Object.values(currentLeague.teams).flatMap((team) => [
      team.name,
      ...team.roster.flatMap((p) => [p.name, ...(p.aliases ?? [])]),
    ]);
    return send(res, 200, { phrases });
  }

  // Body: { proposal: TradeProposal, daily?, league? }. Without a league,
  // the bundled current-season slice is used. `daily` is as for a turn, below.
  if (req.method === 'POST' && req.url === '/api/trades/validate') {
    try {
      const body = (await readJson(req)) as { proposal?: TradeProposal; daily?: string; league?: League };
      if (!body?.proposal || !Array.isArray(body.proposal.transfers)) {
        return send(res, 400, { error: 'Expected { proposal: { transfers: [...] } }' });
      }
      const league = body.league ?? currentLeague;
      return send(res, 200, holdBackFixes(evaluate(body.proposal, league), body.daily, league));
    } catch (e) {
      return send(res, 400, { error: e instanceof Error ? e.message : 'Bad request' });
    }
  }

  // The draft picks some teams hold, for the app's pick chooser: /api/picks?teams=LAL,UTA.
  // Each pick says whether it can be traded and, when it is conditional, on what.
  if (req.method === 'GET' && req.url?.startsWith('/api/picks?')) {
    const ids = (new URL(req.url, 'http://x').searchParams.get('teams') ?? '').split(',').filter((id) => currentLeague.teams[id]);
    return send(res, 200, { teams: Object.fromEntries(ids.slice(0, 6).map((id) => [id, heldPicks(currentLeague.teams[id], currentLeague)])) });
  }

  // One conversational turn. Body: { text, alternatives?, currentProposal?, pending?, date?, daily?, league? }.
  // `alternatives` are the speech recognizer's other guesses at the same sentence.
  // `text` is the transcript of what the user said; send the returned
  // `proposal` back as `currentProposal` on the next turn so edits build on it.
  // `daily` is the day of a daily challenge the player hasn't solved yet: a
  // trade that tries it comes back without fixes, which would give it away.
  if (req.method === 'POST' && req.url === '/api/trades/talk') {
    try {
      const body = (await readJson(req)) as {
        text?: string;
        currentProposal?: TradeProposal;
        pending?: PendingQuestion;
        date?: string;
        daily?: string;
        league?: League;
        alternatives?: unknown;
      };
      if (typeof body?.text !== 'string' || !body.text.trim()) {
        return send(res, 400, { error: 'Expected { text: "what the user said" }' });
      }
      usage.turns++;
      const turn = await handleTurn(
        {
          text: body.text,
          currentProposal: body.currentProposal,
          pending: body.pending,
          date: body.date,
          alternatives: otherGuesses(body.alternatives),
        },
        body.league ?? currentLeague,
        rules,
        claudeToday.left() ? escalation : undefined,
      );
      return send(res, 200, holdBackFixes(turn, body.daily, body.league ?? currentLeague));
    } catch (e) {
      if (e instanceof ExtractionError) return send(res, 422, { error: e.message });
      return send(res, 500, { error: e instanceof Error ? e.message : 'Server error' });
    }
  }

  // The day's challenge: /api/daily?date=YYYY-MM-DD, the date being the player's own
  // day so it changes at their midnight. The same date always gives the same challenge.
  if (req.method === 'GET' && (req.url === '/api/daily' || req.url?.startsWith('/api/daily?'))) {
    try {
      const asked = new URL(req.url, 'http://localhost').searchParams.get('date');
      const date = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : new Date().toISOString().slice(0, 10);
      return send(res, 200, daily(date));
    } catch (e) {
      return send(res, 500, { error: e instanceof Error ? e.message : 'Server error' });
    }
  }

  // A made-up trade for the guessing game, with its verdict; the app shows the
  // trade first and the verdict only after the guess.
  // /api/quiz?level=rookie|pro|allstar|hof sets how hard it is.
  if (req.method === 'GET' && (req.url === '/api/quiz' || req.url?.startsWith('/api/quiz?'))) {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const level = levelOf(new URL(req.url, 'http://localhost').searchParams.get('level'));
      const question = evaluate(quizTrade(currentLeague, today, Math.random, level.id), currentLeague);
      const hints = quizHints(question.result, currentLeague).slice(0, level.hints);
      return send(res, 200, { ...question, level: level.id, hints });
    } catch (e) {
      return send(res, 500, { error: e instanceof Error ? e.message : 'Server error' });
    }
  }

  // The leaderboards. A player is the random id their app made up, plus a name they chose.
  //   GET  /api/board?board=...&level=...&date=...&player=...   a board's best, and where that player stands
  //   POST /api/board/join    { player, name }                  join, or change name
  //   POST /api/board/leave   { player }                        leave: the name and every score are deleted
  //   POST /api/board/title   { player, title }                 the player's job title, shown beside the name
  //   POST /api/board/score   { player, board, level, value }   a best the app reports
  //   POST /api/board/daily   { player, date, proposal, tries } a day's challenge solved; the trade is checked here
  if (path === '/api/board' || path.startsWith('/api/board/')) {
    try {
      if (req.method === 'GET' && path === '/api/board') {
        return send(res, 200, board.view(query.get('board'), query.get('level'), query.get('date'), query.get('player')));
      }
      if (req.method === 'POST') {
        const body = ((await readJson(req)) ?? {}) as Record<string, unknown>;
        if (path === '/api/board/join') return send(res, 200, board.join(body.player, body.name));
        if (path === '/api/board/leave') return send(res, 200, (board.leave(body.player), { left: true }));
        if (path === '/api/board/title') return send(res, 200, board.title(body.player, body.title));
        if (path === '/api/board/score') return send(res, 200, board.report(body.player, body.board, body.level, body.value));
        if (path === '/api/board/daily') {
          return send(res, 200, board.solveDaily(body.player, body.date, body.proposal, body.tries, currentLeague));
        }
      }
    } catch (e) {
      if (e instanceof BoardError) return send(res, 400, { error: e.message });
      console.error(`Leaderboard failed: ${e instanceof Error ? e.message : String(e)}`);
      return send(res, 500, { error: 'The leaderboard is not available.' });
    }
  }

  // A player to name from clues: /api/who?level=... sets how well known he is.
  if (req.method === 'GET' && path === '/api/who') {
    try {
      const today = new Date().toISOString().slice(0, 10);
      return send(res, 200, whoPuzzle(currentLeague, today, Math.random, askedLevel()));
    } catch (e) {
      return send(res, 500, { error: e instanceof Error ? e.message : 'Server error' });
    }
  }

  // A guess at that player. Body: { playerId, text }, the text being what was said or typed.
  if (req.method === 'POST' && path === '/api/who/guess') {
    try {
      const body = (await readJson(req)) as { playerId?: string; text?: string };
      if (typeof body?.playerId !== 'string' || typeof body.text !== 'string' || !body.text.trim()) {
        return send(res, 400, { error: 'Expected { playerId, text }' });
      }
      return send(res, 200, whoGuess(currentLeague, body.playerId, body.text.slice(0, 200)));
    } catch (e) {
      return send(res, 400, { error: e instanceof Error ? e.message : 'Bad request' });
    }
  }

  // The ten trades of a challenge: /api/challenge?level=...&seed=...&day=...
  // Nothing is stored: the same level, seed and day always deal the same ten, so a
  // friend given the code plays exactly what the challenger played.
  if (req.method === 'GET' && path === '/api/challenge') {
    try {
      const seed = query.get('seed') ?? '';
      const day = Number(query.get('day'));
      if (!/^[0-9a-z]{1,10}$/.test(seed) || !Number.isInteger(day) || day < 0 || day > 20000) {
        return send(res, 400, { error: 'That challenge code is not one this app made.' });
      }
      const level = askedLevel();
      const trades = blitzTrades(currentLeague, challengeDate(day), seeded(`challenge-${level}-${seed}`), level).map(
        (proposal) => ({ ...evaluate(proposal, currentLeague, false), reply: '' }),
      );
      return send(res, 200, { trades });
    } catch (e) {
      return send(res, 500, { error: e instanceof Error ? e.message : 'Server error' });
    }
  }

  // GM mode. A mission: a team over a payroll line, and how many trades it has to get under it.
  if (req.method === 'GET' && path === '/api/gm') {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const mission = gmMission(currentLeague, today, Math.random, askedLevel());
      const state = gmState(currentLeague, {
        teamId: mission.team.id,
        line: mission.line,
        trades: [],
        locked: mission.locked.map((p) => p.id),
      });
      return send(res, 200, { mission, state });
    } catch (e) {
      return send(res, 500, { error: e instanceof Error ? e.message : 'Server error' });
    }
  }

  // GM mode, the rest. Every request carries the mission's progress: { teamId, line, trades }.
  // The server keeps nothing between requests; it replays the trades on the real league each time.
  //   /api/gm/state                  where the team stands now
  //   /api/gm/hint                   a trade that would help, in words
  //   /api/gm/talk  + { text, ... }  one conversational turn, checked against the league as the trades left it
  if (req.method === 'POST' && path.startsWith('/api/gm/')) {
    try {
      const body = (await readJson(req)) as {
        progress?: GmProgress;
        text?: string;
        currentProposal?: TradeProposal;
        pending?: PendingQuestion;
      };
      const progress = body?.progress;
      if (!progress || !currentLeague.teams[progress.teamId] || !Array.isArray(progress.trades) || progress.trades.length > 6) {
        return send(res, 400, { error: 'Expected { progress: { teamId, line, trades } }' });
      }
      const today = new Date().toISOString().slice(0, 10);
      if (path === '/api/gm/state') return send(res, 200, gmState(currentLeague, progress));
      if (path === '/api/gm/hint') return send(res, 200, { hint: gmHint(currentLeague, progress, today) ?? null });
      if (path === '/api/gm/talk') {
        if (typeof body.text !== 'string' || !body.text.trim()) {
          return send(res, 400, { error: 'Expected { text: "what the user said" }' });
        }
        usage.turns++;
        const turn = await handleTurn(
          { text: body.text, currentProposal: body.currentProposal, pending: body.pending, date: today },
          replay(currentLeague, progress.trades),
          rules,
          escalation,
        );
        // The fixes aren't shown in this game, and would be for the league as it really is.
        return send(res, 200, turn.status === 'validated' ? { ...turn, suggestions: [] } : turn);
      }
    } catch (e) {
      if (e instanceof ExtractionError) return send(res, 422, { error: e.message });
      return send(res, 500, { error: e instanceof Error ? e.message : 'Server error' });
    }
  }

  // A batch of trades to call against the clock. The fixes are never shown, so they aren't looked for.
  // /api/blitz?level=rookie|pro|allstar|hof sets how hard they are.
  if (req.method === 'GET' && path === '/api/blitz') {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const trades = blitzTrades(currentLeague, today, Math.random, askedLevel()).map((proposal) => ({
        ...evaluate(proposal, currentLeague, false),
        reply: '',
      }));
      return send(res, 200, { trades });
    } catch (e) {
      return send(res, 500, { error: e instanceof Error ? e.message : 'Server error' });
    }
  }

  // A run of players for the higher-or-lower game, each to be compared with the one before.
  // /api/higher?level=...&after=<salary> continues a run from a man on that salary.
  if (req.method === 'GET' && path === '/api/higher') {
    const after = Number(query.get('after'));
    return send(res, 200, {
      players: higherDeck(currentLeague, 40, Math.random, askedLevel(), after > 0 ? after : undefined),
    });
  }

  // A board for the Cap Room game: cap room, open spots, and players to fill them with.
  // /api/room?level=... sets how many spots and players there are and how tight the room is.
  if (req.method === 'GET' && path === '/api/room') {
    return send(res, 200, roomBoard(currentLeague, Math.random, askedLevel()));
  }

  // A made-up trade that isn't legal, for the fixing game, with what a fix has to keep.
  // The fixes the server already knows are sent along; the app shows them only if the player gives up.
  // /api/fix?level=... sets how big the trade is and how many changes it needs.
  if (req.method === 'GET' && path === '/api/fix') {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const { proposal, puzzle } = fixTrade(currentLeague, today, Math.random, askedLevel());
      // The reply and the suggestions would give the answer away, and the app has the fixes it needs in the puzzle.
      return send(res, 200, { ...evaluate(proposal, currentLeague), reply: '', suggestions: [], puzzle });
    } catch (e) {
      return send(res, 500, { error: e instanceof Error ? e.message : 'Server error' });
    }
  }

  // A sentence spoken in one of the app's voices, as a WAV. A GET, so a phone's
  // audio player can be pointed straight at it: /api/speech?text=...&voice=...&speed=...
  if (req.method === 'GET' && req.url?.startsWith('/api/speech?')) {
    const query = new URL(req.url, 'http://localhost').searchParams;
    // Past the day's cap the app is told the voice is away, and uses the device's own.
    if (!speechToday.left()) return send(res, 503, { error: 'The voice is not available.' });
    // An iPhone's player asks for a sentence in parts, after the app has fetched it whole once;
    // only the whole one counts towards the day's cap.
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    if (!rangeHeader) speechToday.take();
    try {
      const wav = await speak(query.get('text') ?? '', query.get('voice') ?? '', Number(query.get('speed') ?? 1));
      const part = byteRange(rangeHeader, wav.length);
      const headers = { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' };
      if (part === 'none') {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${wav.length}` });
        return res.end();
      }
      if (part) {
        res.writeHead(206, {
          ...headers,
          'Content-Length': part.end - part.start + 1,
          'Content-Range': `bytes ${part.start}-${part.end}/${wav.length}`,
        });
        return res.end(wav.subarray(part.start, part.end + 1));
      }
      res.writeHead(200, { ...headers, 'Content-Length': wav.length });
      return res.end(wav);
    } catch (e) {
      if (e instanceof SpeechRequestError) return send(res, 400, { error: e.message });
      console.error(`Speech failed: ${e instanceof Error ? e.message : String(e)}`);
      return send(res, 503, { error: 'The voice is not available.' });
    }
  }

  send(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(`Cap Court rules engine listening on http://localhost:${PORT}`);
  console.log(
    `Understanding speech with: ${hasClaude ? `rule-based parser, then Claude (${MODEL}) when it is stuck` : 'rule-based parser (no API key set)'}`,
  );
  console.log(`Caps for today: ${claudeToday.max || 'no limit on'} Claude turns, ${speechToday.max || 'no limit on'} spoken sentences.`);
  // Loaded now, so the first reply isn't kept waiting for it.
  loadSpeechModel().then(
    () => console.log('Voices ready.'),
    (e) => console.error(`Voices unavailable; the app will use the device's own voice. ${e instanceof Error ? e.message : e}`),
  );
});
