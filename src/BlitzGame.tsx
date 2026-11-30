/**
 * Blitz: guess the verdict against the clock. As many trades as can be
 * called in a minute; a wrong call costs a point and some time, and the ones
 * missed are explained when the clock runs out.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, CheckCircle2, Lock, Timer, Trophy, XCircle, Zap } from 'lucide-react-native';
import { ZONE_NAME, capBefore, millions } from '../server/src/capView';
import { AccentScroll } from './AccentScroll';
import { blitzTrades } from './api';
import type { Evaluation } from './api';
import { blitzPoints, recordBlitz, useBlitzScore } from './blitz';
import { DOCK_SPACE } from './Dock';
import { useTheme } from './favorite';
import { mark } from './feedback';
import { Appear, Aurora, Confetti, Flash, Pop, PressScale, Reveal, SplitText } from './flair';
import { GameSwitch } from './GameSwitch';
import { HowToPlay } from './HowToPlay';
import { LevelPicker } from './LevelPicker';
import type { LevelId } from './levelScores';
import { setSetting, useSettings } from './settings';
import { COLORS, CONTENT_WIDTH } from './theme';

/** How long a round lasts, and what a wrong call costs, in milliseconds. */
const ROUND = 60_000;
const PENALTY = 3_000;
/** More trades are fetched when this few are left, so the clock never waits on the network. */
const LOW = 4;

const ABOUT: Record<LevelId, string> = {
  rookie: 'One player each way, and never close.',
  pro: 'Starts easy, then some close calls.',
  allstar: 'Bigger packages decided by a few million.',
  hof: 'Three-team trades and razor margins.',
};

interface Miss {
  trade: Evaluation;
  /** What the player called it. */
  calledLegal: boolean;
}

/** A trade in one line: who goes where. */
const inShort = (trade: Evaluation) =>
  trade.trade.map((leg) => `${leg.assets.map((a) => a.label).join(', ')} to the ${leg.toName}`).join('; ');

/** The one reason that best explains a trade's verdict. */
const reasonFor = (trade: Evaluation) =>
  trade.result.valid
    ? (trade.why?.[0] ?? 'Nothing in the rules stops it.')
    : (trade.result.issues.find((i) => i.severity === 'violation')?.message ?? 'It breaks the rules.');

export function BlitzGame() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const dockRoom = DOCK_SPACE + Math.max(insets.bottom, 10);
  const level = useSettings().blitzLevel;
  const score = useBlitzScore(level);

  const [phase, setPhase] = useState<'ready' | 'playing' | 'over'>('ready');
  // The trades still to come; the first is the one on show.
  const [queue, setQueue] = useState<Evaluation[]>([]);
  const [left, setLeft] = useState(ROUND);
  const [right, setRight] = useState(0);
  const [wrong, setWrong] = useState(0);
  const [misses, setMisses] = useState<Miss[]>([]);
  const [record, setRecord] = useState(false);
  const [cheers, setCheers] = useState(0);
  const [error, setError] = useState('');

  const deadline = useRef(0);
  const counts = useRef({ right: 0, wrong: 0 });
  const fetching = useRef(false);
  // Counts the changes of level, so trades fetched for the last one are thrown away.
  const dealing = useRef(0);

  const refill = useCallback(async () => {
    if (fetching.current) return;
    fetching.current = true;
    const mine = dealing.current;
    try {
      const more = await blitzTrades(level);
      if (mine !== dealing.current) return;
      setError('');
      setQueue((now) => [...now, ...more]);
    } catch (e) {
      if (mine === dealing.current) setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      if (mine === dealing.current) fetching.current = false;
    }
  }, [level]);

  // At the start, and whenever the level changes: fresh trades, and the clock back to the top.
  useEffect(() => {
    dealing.current++;
    fetching.current = false;
    setQueue([]);
    setPhase('ready');
    setLeft(ROUND);
    // The last round's score belongs to the level it was played on.
    counts.current = { right: 0, wrong: 0 };
    setRight(0);
    setWrong(0);
    setMisses([]);
    setRecord(false);
    void refill();
  }, [refill]);

  const finish = useCallback(() => {
    setPhase('over');
    setLeft(0);
    const best = recordBlitz(level, counts.current.right, counts.current.wrong);
    setRecord(best);
    if (best) setCheers((n) => n + 1);
    mark(best ? 'milestone' : 'right');
  }, [level]);

  // The clock: counted from the deadline, so a slow tick loses no time.
  useEffect(() => {
    if (phase !== 'playing') return;
    const tick = setInterval(() => {
      const remaining = deadline.current - Date.now();
      if (remaining <= 0) finish();
      else setLeft(remaining);
    }, 100);
    return () => clearInterval(tick);
  }, [finish, phase]);

  const start = () => {
    counts.current = { right: 0, wrong: 0 };
    setRight(0);
    setWrong(0);
    setMisses([]);
    setRecord(false);
    setLeft(ROUND);
    deadline.current = Date.now() + ROUND;
    setPhase('playing');
    if (queue.length < LOW) void refill();
  };

  const trade = queue[0];

  const answer = (legal: boolean) => {
    if (phase !== 'playing' || !trade) return;
    if (legal === trade.result.valid) {
      counts.current.right++;
      setRight(counts.current.right);
      mark('right');
    } else {
      counts.current.wrong++;
      setWrong(counts.current.wrong);
      setMisses((now) => [...now, { trade, calledLegal: legal }]);
      deadline.current -= PENALTY;
      mark('wrong');
    }
    setQueue((now) => now.slice(1));
    if (queue.length - 1 < LOW) void refill();
  };

  const names: Record<string, string> = {};
  for (const leg of trade?.trade ?? []) {
    names[leg.from] = leg.fromName;
    names[leg.to] = leg.toName;
  }
  const seconds = Math.ceil((phase === 'ready' ? ROUND : left) / 1000);
  const points = blitzPoints(right, wrong);
  const hurry = phase === 'playing' && left <= 10_000;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <SplitText text="Blitz" by="letter" style={styles.title} stagger={30} />
            <Text style={styles.subtitle}>Legal or not? Call as many as you can in a minute.</Text>
          </View>
          <HowToPlay game="blitz" />
        </View>
        <GameSwitch />
        <LevelPicker
          level={level}
          onChange={(next) => setSetting('blitzLevel', next)}
          about={ABOUT}
          disabled={phase === 'playing'}
        />

        {/* The clock and the score, in the same place through every part of a round. */}
        <View
          style={styles.board}
          accessible
          accessibilityLabel={`${seconds} seconds left. ${points} points: ${right} right, ${wrong} wrong. Best ${score.best}.`}
        >
          <View style={styles.boardRow}>
            <Timer size={15} color={hurry ? COLORS.danger : theme.accent} />
            <Text style={[styles.clock, hurry && { color: COLORS.danger }]}>
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
            </Text>
            <View style={styles.spacer} />
            <Pop trigger={points}>
              <View style={[styles.points, { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]}>
                <Text style={[styles.pointsNumber, { color: theme.accent }]}>{points}</Text>
                <Text style={styles.label}>{points === 1 ? 'pt' : 'pts'}</Text>
              </View>
            </Pop>
            <View style={styles.item}>
              <CheckCircle2 size={14} color={COLORS.success} />
              <Text style={styles.number}>{right}</Text>
            </View>
            <View style={styles.item}>
              <XCircle size={14} color={COLORS.danger} />
              <Text style={styles.number}>{wrong}</Text>
            </View>
            <View style={styles.item}>
              <Trophy size={14} color={COLORS.textMuted} />
              <Text style={styles.number}>{score.best}</Text>
              <Text style={styles.label}>best</Text>
            </View>
          </View>
          <View style={styles.track}>
            <View
              style={[
                styles.fill,
                { width: `${phase === 'ready' ? 100 : Math.max(0, (left / ROUND) * 100)}%`, backgroundColor: hurry ? COLORS.danger : theme.accent },
              ]}
            />
          </View>
        </View>

        <AccentScroll contentContainerStyle={{ paddingBottom: dockRoom + 12 }}>
          {phase === 'ready' && (
            <View style={[styles.card, styles.centered]}>
              <Zap size={30} color={theme.accent} fill={theme.accent} />
              <Text style={styles.big}>60 seconds on the clock</Text>
              <Text style={styles.body}>
                Each right call scores a point. Each wrong call takes a point back and {PENALTY / 1000} seconds off the
                clock.
              </Text>
              {error ? <Text style={[styles.body, { color: COLORS.danger }]}>{error}</Text> : null}
              <PressScale
                style={[styles.next, { backgroundColor: theme.accent }, !trade && { opacity: 0.6 }]}
                onPress={trade ? start : refill}
                accessibilityRole="button"
                accessibilityLabel={trade ? 'Start the clock' : 'Load the trades'}
              >
                <Text style={[styles.nextText, { color: theme.onAccent }]}>{trade ? 'Start' : error ? 'Try again' : 'Loading…'}</Text>
                {trade && <ArrowRight size={18} color={theme.onAccent} />}
              </PressScale>
            </View>
          )}

          {phase === 'playing' &&
            (!trade ? (
              <View style={styles.waiting}>
                <ActivityIndicator color={theme.accent} />
              </View>
            ) : (
              <Appear key={JSON.stringify(trade.proposal.transfers)}>
                <Reveal flip={0} shake={wrong} strength={2} style={styles.card}>
                  <Flash trigger={wrong} color={COLORS.danger} />
                  {trade.trade.map((leg) => (
                    <View key={`${leg.from}-${leg.to}`} style={styles.leg}>
                      <View style={styles.legHeader}>
                        <Text style={styles.legTeam}>{leg.fromName}</Text>
                        <ArrowRight size={15} color={theme.accent} />
                        <Text style={styles.legTeam}>{leg.toName}</Text>
                      </View>
                      {leg.assets.map((asset, i) => (
                        <View key={i} style={styles.assetRow}>
                          <Text style={styles.assetName}>{asset.label}</Text>
                          {asset.detail ? <Text style={styles.assetDetail}>{asset.detail}</Text> : null}
                        </View>
                      ))}
                    </View>
                  ))}

                  <View style={styles.section}>
                    {trade.result.teams.map((team) => {
                      const before = capBefore(team, trade.result.lines);
                      return (
                        <View key={team.teamId} style={styles.team}>
                          <View style={styles.teamRow}>
                            <Text style={styles.legTeam}>{names[team.teamId] ?? team.teamId}</Text>
                            <Text style={styles.zone}>{ZONE_NAME[before.zone]}</Text>
                          </View>
                          <Text style={styles.detail}>
                            {before.standing}
                            {before.players !== undefined ? ` · ${before.players} players` : ''}
                          </Text>
                          {before.hardCap && (
                            <View style={styles.hardCap}>
                              <Lock size={11} color={COLORS.textMuted} />
                              <Text style={styles.detail}>
                                Hard-capped at the {before.hardCap.level} apron: {millions(before.hardCap.room)} of room
                              </Text>
                            </View>
                          )}
                        </View>
                      );
                    })}
                  </View>

                  <View style={styles.choices}>
                    <PressScale
                      style={[styles.choice, styles.legal]}
                      onPress={() => answer(true)}
                      accessibilityRole="button"
                      accessibilityLabel="Legal"
                    >
                      <CheckCircle2 size={18} color="#fff" />
                      <Text style={styles.choiceText}>Legal</Text>
                    </PressScale>
                    <PressScale
                      style={[styles.choice, styles.notLegal]}
                      onPress={() => answer(false)}
                      accessibilityRole="button"
                      accessibilityLabel="Not legal"
                    >
                      <XCircle size={18} color="#fff" />
                      <Text style={styles.choiceText}>Not legal</Text>
                    </PressScale>
                  </View>
                </Reveal>
              </Appear>
            ))}

          {phase === 'over' && (
            <Appear style={styles.card}>
              <View style={styles.centered}>
                <Confetti trigger={cheers} colors={[theme.accent, theme.second, '#ffffff', COLORS.success]} count={90} />
                <Text style={styles.cardLabel}>TIME</Text>
                <Text style={styles.final} accessibilityLiveRegion="polite">
                  {points}
                </Text>
                <Text style={styles.big}>{points === 1 ? 'point' : 'points'}</Text>
                <Text style={styles.body}>
                  {right} right, less {wrong} wrong{wrong > right ? ' (a score never goes below zero)' : ''}.{' '}
                  {record
                    ? 'A new best.'
                    : points === score.best && points > 0
                      ? 'That ties your best.'
                      : `Your best is ${score.best}.`}
                </Text>
              </View>

              <PressScale
                style={[styles.next, { backgroundColor: theme.accent }]}
                onPress={start}
                accessibilityRole="button"
                accessibilityLabel="Play again"
              >
                <Text style={[styles.nextText, { color: theme.onAccent }]}>Play again</Text>
                <ArrowRight size={18} color={theme.onAccent} />
              </PressScale>

              {misses.length > 0 && (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: COLORS.danger }]}>THE ONES YOU MISSED</Text>
                  {misses.map(({ trade: missed, calledLegal }, i) => (
                    <View key={i} style={styles.miss}>
                      <Text style={styles.missTrade}>{inShort(missed)}</Text>
                      <Text style={styles.detail}>
                        You said {calledLegal ? 'legal' : 'not legal'}. It is {missed.result.valid ? 'legal' : 'not legal'}:{' '}
                        {reasonFor(missed)}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </Appear>
          )}
        </AccentScroll>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  container: { flex: 1, paddingHorizontal: 18, width: '100%', maxWidth: CONTENT_WIDTH, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 18, paddingBottom: 14 },
  headerText: { flex: 1, minWidth: 0 },
  title: { fontSize: 30, fontWeight: '700', color: COLORS.text, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },

  board: { paddingBottom: 12, gap: 8 },
  boardRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  points: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  pointsNumber: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  clock: { fontSize: 20, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'], marginLeft: -6 },
  spacer: { flex: 1 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  number: { fontSize: 15, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  label: { fontSize: 12, color: COLORS.textMuted },
  track: { height: 6, borderRadius: 3, backgroundColor: COLORS.card, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },

  waiting: { paddingTop: 60, alignItems: 'center' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 16,
  },
  centered: { alignItems: 'center', gap: 6 },
  cardLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5 },
  big: { fontSize: 18, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  final: { fontSize: 56, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'], lineHeight: 62 },
  body: { fontSize: 14, color: COLORS.textMuted, lineHeight: 20, textAlign: 'center' },

  leg: { marginBottom: 10 },
  legHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
  legTeam: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  assetRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  assetName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  assetDetail: { fontSize: 13, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },

  section: { marginTop: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  sectionTitle: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.8, marginBottom: 8 },
  team: { marginBottom: 8 },
  teamRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 2 },
  zone: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  detail: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17, flexShrink: 1 },
  hardCap: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },

  choices: { flexDirection: 'row', gap: 10, marginTop: 6 },
  choice: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: 14,
    borderWidth: 1,
  },
  legal: { backgroundColor: '#052e16', borderColor: '#166534' },
  notLegal: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  choiceText: { fontSize: 16, fontWeight: '700', color: '#fff' },

  next: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 999,
    marginTop: 14,
    alignSelf: 'stretch',
  },
  nextText: { fontSize: 15, fontWeight: '700' },
  miss: { marginBottom: 10 },
  missTrade: { fontSize: 13, fontWeight: '600', color: COLORS.text, lineHeight: 18, marginBottom: 2 },
});
