/**
 * GM mode: a team is over a payroll line, and the player has a few trades to
 * get it under. Each trade made changes the team for the next one.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowRight,
  CheckCircle2,
  Flag,
  Flame,
  Handshake,
  Lightbulb,
  Lock,
  Mic,
  Send,
  Square,
  Star,
  Target,
  XCircle,
} from 'lucide-react-native';
import { millions } from '../server/src/capView';
import type { GmMission, GmState } from '../server/src/gamePuzzles';
import { AccentScroll } from './AccentScroll';
import { gmHint, gmStart, gmStateOf, gmTalk } from './api';
import type { Evaluation, PendingQuestion, TradeProposal } from './api';
import { DOCK_SPACE, useKeyboardVisible } from './Dock';
import { useTheme } from './favorite';
import { mark } from './feedback';
import { Appear, Aurora, Confetti, Pop, PressScale, PulseRings, SplitText } from './flair';
import { GameSwitch } from './GameSwitch';
import { gmStars, recordGmHint, recordMission, recordMissionLost, useGmScore } from './gm';
import { HowToPlay } from './HowToPlay';
import { LevelPicker } from './LevelPicker';
import type { LevelId } from './levelScores';
import { useMic } from './mic';
import { isMilestone } from './quiz';
import { GmScoreboard } from './Scoreboard';
import { setSetting, useSettings } from './settings';
import { COLORS, CONTENT_WIDTH } from './theme';
import { Standing, TradeLegs } from './TradeView';
import { say, stopSpeaking } from './voice';

const GOLD = '#f59e0b';

const LINE: Record<GmMission['line'], string> = {
  tax: 'the luxury tax',
  first: 'the first apron',
  second: 'the second apron',
};

const ABOUT: Record<LevelId, string> = {
  rookie: 'A few million over, three trades, and anyone can go.',
  pro: 'Further over, three trades, and the best-paid player stays.',
  allstar: 'Well over, two trades, and the two best paid stay.',
  hof: 'Far over, two trades, no hints, and the three best paid stay.',
};

interface Note {
  text: string;
  tone: 'invalid' | 'question' | 'error' | 'hint';
}

export function GmGame() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardVisible();
  const dockRoom = keyboardUp ? 0 : DOCK_SPACE + Math.max(insets.bottom, 10);
  const { muted, gmLevel: level } = useSettings();
  const { streak } = useGmScore(level);

  const [mission, setMission] = useState<GmMission | null>(null);
  const [state, setState] = useState<GmState | null>(null);
  // The trades made so far, and the one being looked at now.
  const [trades, setTrades] = useState<Evaluation[]>([]);
  const [offer, setOffer] = useState<Evaluation | null>(null);
  const [outcome, setOutcome] = useState<'won' | 'lost' | 'gaveUp' | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const [cheers, setCheers] = useState(0);

  const pending = useRef<PendingQuestion | undefined>(undefined);
  const scrollRef = useRef<ScrollView>(null);

  const tell = useCallback(
    (next: Note, aloud = true) => {
      setNote(next);
      if (aloud && !muted) void say(next.text);
    },
    [muted],
  );

  const next = useCallback(async () => {
    stopSpeaking();
    setLoading(true);
    setError('');
    try {
      const fresh = await gmStart(level);
      pending.current = undefined;
      setMission(fresh.mission);
      setState(fresh.state);
      setTrades([]);
      setOffer(null);
      setOutcome(null);
      setNote(null);
      setTyped('');
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }, [level]);

  useEffect(() => {
    void next();
    return () => void stopSpeaking();
  }, [next]);

  const progressWith = (made: TradeProposal[]) => ({
    teamId: mission!.team.id,
    line: mission!.line,
    trades: made,
    locked: mission!.locked.map((p) => p.id),
  });
  const made = trades.map((t) => t.proposal);

  const submit = async (text: string) => {
    const said = text.trim();
    if (!said || !mission || outcome) return;
    stopSpeaking();
    setBusy(true);
    try {
      const result = await gmTalk(progressWith(made), said, offer?.proposal, pending.current);
      pending.current = result.status === 'clarify' ? result.pending : undefined;
      if (result.status === 'clarify') return tell({ text: result.reply, tone: 'question' });
      if (!result.proposal.transfers.some((t) => t.from === mission.team.id || t.to === mission.team.id)) {
        return tell({ text: `The ${mission.team.name} aren't in that trade. This is their mission.`, tone: 'question' });
      }
      // A player the team won't trade: refused before it is checked, and at no cost.
      const kept = mission.locked.find((player) =>
        result.proposal.transfers.some((t) => t.asset.kind === 'player' && t.asset.playerId === player.id),
      );
      if (kept) {
        return tell({ text: `${kept.name} is off the table. The ${mission.team.name} won't trade him.`, tone: 'question' });
      }
      setOffer(result);
      if (result.result.valid) {
        setNote(null);
        if (!muted) void say('That trade is legal. Make it, or change it.');
      } else {
        const why = result.result.issues.find((issue) => issue.severity === 'violation')?.message;
        tell({ text: `Not legal.${why ? ` ${why}` : ''}`, tone: 'invalid' }, false);
        if (!muted) void say('Not legal.');
        mark('wrong');
      }
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (e) {
      tell({ text: e instanceof Error ? e.message : 'Something went wrong.', tone: 'error' }, false);
    } finally {
      setBusy(false);
    }
  };

  /** Makes the trade on offer: it uses one of the mission's trades and changes the team. */
  const makeTrade = async () => {
    if (!mission || !offer?.result.valid || outcome || busy) return;
    stopSpeaking();
    setBusy(true);
    try {
      const after = [...trades, offer];
      const now = await gmStateOf(progressWith(after.map((t) => t.proposal)));
      pending.current = undefined;
      setTrades(after);
      setState(now);
      setOffer(null);
      setNote(null);
      if (now.done) {
        const run = recordMission(level, after.length, mission.par);
        setOutcome('won');
        setCheers((n) => n + 1);
        mark(isMilestone(run) ? 'milestone' : 'right');
        if (!muted) void say(`Mission done in ${after.length} ${after.length === 1 ? 'trade' : 'trades'}.`);
      } else if (after.length >= mission.moves) {
        recordMissionLost(level);
        setOutcome('lost');
        mark('wrong');
      } else {
        mark('right');
        if (!muted) void say(`Done. Still ${millions(now.over)} over.`);
      }
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    } catch (e) {
      tell({ text: e instanceof Error ? e.message : 'Something went wrong.', tone: 'error' }, false);
    } finally {
      setBusy(false);
    }
  };

  const hint = async () => {
    if (!mission || outcome || busy) return;
    setBusy(true);
    try {
      const text = await gmHint(progressWith(made));
      recordGmHint(level);
      tell({ text: text ? `One that works: ${text}` : 'No one-for-one trade that helps turned up. Try a bigger package.', tone: 'hint' }, false);
    } catch (e) {
      tell({ text: e instanceof Error ? e.message : 'Something went wrong.', tone: 'error' }, false);
    } finally {
      setBusy(false);
    }
  };

  const mic = useMic({
    onText: (text) => void submit(text),
    onProblem: (message) => tell({ text: message, tone: 'error' }, false),
  });

  const giveUp = () => {
    if (!mission || outcome) return;
    stopSpeaking();
    mic.cancel();
    recordMissionLost(level);
    setOutcome('gaveUp');
    setOffer(null);
    setNote(null);
    mark('wrong');
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const sendTyped = () => {
    const text = typed;
    setTyped('');
    void submit(text);
  };

  const left = mission ? mission.moves - trades.length : 0;
  const stars = mission ? gmStars(trades.length, mission.par) : 0;
  const milestone = outcome === 'won' && isMilestone(streak);

  return (
    <SafeAreaView style={[styles.safe, { paddingBottom: dockRoom }]} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <KeyboardAvoidingView style={styles.container} behavior="padding">
        {/* While typing, the keyboard takes half the screen: the title, tabs and score step aside so the card and the text box both fit. */}
        {!keyboardUp && (
          <>
            <View style={styles.header}>
              <View style={styles.headerText}>
                <SplitText text="GM mode" by="letter" style={styles.title} stagger={30} />
                <Text style={styles.subtitle}>Get the team under the line before you run out of trades.</Text>
              </View>
              <HowToPlay game="gm" />
            </View>
            <GameSwitch />
            <LevelPicker level={level} onChange={(to) => setSetting('gmLevel', to)} about={ABOUT} />
            <GmScoreboard level={level} />
          </>
        )}

        <AccentScroll
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {error ? (
            <View style={styles.card}>
              <Text style={styles.body}>{error}</Text>
              <TouchableOpacity style={styles.retry} onPress={next} accessibilityRole="button">
                <Text style={styles.retryText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : !mission || !state ? (
            <View style={styles.waiting}>
              <ActivityIndicator color={theme.accent} />
            </View>
          ) : (
            <Appear key={`${mission.team.id}-${mission.line}-${mission.solution[0]}`}>
              {/* THE MISSION */}
              <View style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.cardLabel}>THE MISSION</Text>
                  {/* One mark for each trade allowed: filled once it is made. */}
                  <View
                    style={styles.moves}
                    accessible
                    accessibilityLabel={`${trades.length} of ${mission.moves} trades made`}
                  >
                    {Array.from({ length: mission.moves }, (_, i) => (
                      <View
                        key={i}
                        style={[styles.move, i < trades.length && { backgroundColor: theme.accent, borderColor: theme.accent }]}
                      />
                    ))}
                    <Text style={styles.movesText}>
                      {left} {left === 1 ? 'trade' : 'trades'} left
                    </Text>
                  </View>
                </View>

                <View style={styles.goal}>
                  <Target size={18} color={theme.accent} />
                  <Text style={styles.goalText}>
                    Get the <Text style={styles.strong}>{mission.team.name}</Text> under{' '}
                    <Text style={styles.strong}>{LINE[mission.line]}</Text>.
                  </Text>
                </View>

                <Pop trigger={state.over}>
                  <View style={[styles.gap, state.done ? styles.gapDone : styles.gapOver]}>
                    {state.done ? <CheckCircle2 size={18} color={COLORS.success} /> : <Flag size={18} color={COLORS.danger} />}
                    <Text style={styles.gapText} accessibilityLiveRegion="polite">
                      {state.done ? `Under by ${millions(state.over)}` : `${millions(state.over)} still to cut`}
                    </Text>
                  </View>
                </Pop>
                <Standing name={mission.team.name} before={state.standing} />
                {mission.locked.length > 0 && outcome === null && (
                  <View style={[styles.rule, { borderColor: theme.accentDark, backgroundColor: theme.accentSoft }]}>
                    <Lock size={13} color={theme.accent} />
                    <Text style={styles.ruleText}>
                      Off the table:{' '}
                      <Text style={styles.strong}>{mission.locked.map((p) => p.name).join(', ')}</Text>. The team won't
                      trade {mission.locked.length === 1 ? 'him' : 'them'}.
                    </Text>
                  </View>
                )}

                {outcome === 'won' && (
                  <>
                    <View>
                      <Confetti
                        trigger={cheers}
                        colors={[theme.accent, theme.second, '#ffffff', COLORS.success]}
                        count={milestone ? 110 : 40 + stars * 12}
                      />
                    </View>
                    <View style={[styles.verdict, styles.verdictRight]}>
                      <CheckCircle2 size={20} color={COLORS.success} />
                      <View style={styles.verdictText}>
                        <Text style={styles.verdictTitle}>Mission done</Text>
                        <View style={styles.stars} accessible accessibilityLabel={`${stars} of 3 stars`}>
                          {[1, 2, 3].map((n) => (
                            <Star key={n} size={16} color={n <= stars ? GOLD : COLORS.cardBorder} fill={n <= stars ? GOLD : 'none'} />
                          ))}
                          <Text style={styles.body}>
                            {'  '}In {trades.length} {trades.length === 1 ? 'trade' : 'trades'}.
                          </Text>
                        </View>
                        {milestone && (
                          <View style={styles.milestone}>
                            <Flame size={14} color={theme.accent} fill={theme.accent} />
                            <Text style={[styles.milestoneText, { color: theme.accent }]}>{streak} in a row</Text>
                          </View>
                        )}
                      </View>
                    </View>
                  </>
                )}

                {(outcome === 'lost' || outcome === 'gaveUp') && (
                  <>
                    <View style={[styles.verdict, styles.verdictWrong]}>
                      <XCircle size={20} color={COLORS.danger} />
                      <View style={styles.verdictText}>
                        <Text style={styles.verdictTitle}>{outcome === 'lost' ? 'Out of trades' : 'Mission dropped'}</Text>
                        <Text style={styles.body}>
                          {outcome === 'lost'
                            ? `The ${mission.team.name} are still ${millions(state.over)} over.`
                            : 'Here is one way it could have gone.'}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.section}>
                      <Text style={[styles.sectionTitle, { color: COLORS.success }]}>
                        ONE WAY TO DO IT{mission.solution.length > 1 ? `, IN ${mission.solution.length} TRADES` : ''}
                      </Text>
                      {mission.solution.map((step, i) => (
                        <Text key={i} style={styles.bullet}>
                          {mission.solution.length > 1 ? `${i + 1}. ` : '• '}
                          {step}
                        </Text>
                      ))}
                    </View>
                  </>
                )}

                {trades.length > 0 && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>TRADES MADE</Text>
                    {trades.map((trade, i) => (
                      <View key={i} style={styles.madeTrade}>
                        <Text style={styles.madeNumber}>{i + 1}</Text>
                        <View style={styles.madeLegs}>
                          <TradeLegs trade={trade.trade} />
                        </View>
                      </View>
                    ))}
                  </View>
                )}

                {outcome === null && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>THE ROSTER NOW</Text>
                    <View style={styles.chips}>
                      {state.roster.map((player) => (
                        <View
                          key={player.id}
                          style={[styles.chip, player.locked && { borderColor: theme.accentDark }]}
                          accessible
                          accessibilityLabel={`${player.name}, ${millions(player.salary)}${player.locked ? ', off the table' : ''}`}
                        >
                          {player.locked && <Lock size={11} color={theme.accent} />}
                          <Text style={styles.chipName}>{player.name}</Text>
                          <Text style={styles.chipPay}>{millions(player.salary)}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                )}
              </View>

              {/* THE TRADE ON OFFER */}
              {offer && outcome === null && (
                <Appear key={JSON.stringify(offer.proposal.transfers)} style={[styles.card, styles.offer]}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardLabel}>YOUR TRADE</Text>
                    <View style={[styles.pill, offer.result.valid ? styles.pillValid : styles.pillInvalid]}>
                      {offer.result.valid ? <CheckCircle2 size={14} color="#fff" /> : <XCircle size={14} color="#fff" />}
                      <Text style={styles.pillText}>{offer.result.valid ? 'LEGAL' : 'NOT LEGAL'}</Text>
                    </View>
                  </View>
                  <TradeLegs trade={offer.trade} />
                  {!offer.result.valid && (
                    <View style={styles.section}>
                      <Text style={[styles.sectionTitle, { color: COLORS.danger }]}>WHY IT FAILS</Text>
                      {offer.result.issues
                        .filter((i) => i.severity === 'violation')
                        .map((issue, i) => (
                          <Text key={i} style={styles.bullet}>
                            • {issue.message}
                          </Text>
                        ))}
                    </View>
                  )}
                  {offer.result.valid && (
                    <PressScale
                      style={[styles.next, { backgroundColor: theme.accent }, busy && { opacity: 0.6 }]}
                      onPress={makeTrade}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel={`Make this trade. It uses one of your ${left} trades`}
                    >
                      <Handshake size={18} color={theme.onAccent} />
                      <Text style={[styles.nextText, { color: theme.onAccent }]}>Make this trade</Text>
                    </PressScale>
                  )}
                </Appear>
              )}
            </Appear>
          )}

          {busy && (
            <View style={styles.busy}>
              <ActivityIndicator color={theme.accent} />
              <Text style={styles.busyText}>Checking the CBA…</Text>
            </View>
          )}
        </AccentScroll>

        {/* CONTROLS */}
        <View style={styles.dock}>
          {note && outcome === null && (
            <Appear key={note.text} style={[styles.note, toneStyles[note.tone]]}>
              <Text style={styles.noteText} accessibilityLiveRegion="polite">
                {note.text}
              </Text>
            </Appear>
          )}
          {mic.listening && (
            <Text style={styles.heard} numberOfLines={2}>
              {mic.heard || 'Listening…'}
            </Text>
          )}

          {outcome !== null ? (
            <PressScale
              style={[styles.next, styles.nextMission, { backgroundColor: theme.accent }, loading && { opacity: 0.6 }]}
              onPress={next}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel="Next mission"
            >
              <Text style={[styles.nextText, { color: theme.onAccent }]}>Next mission</Text>
              <ArrowRight size={18} color={theme.onAccent} />
            </PressScale>
          ) : (
            mission && (
              <>
                <View style={styles.actions}>
                  {level !== 'hof' && (
                    <TouchableOpacity
                      style={styles.action}
                      onPress={hint}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel="Show a trade that helps. Counts as a hint"
                    >
                      <Lightbulb size={14} color={COLORS.warning} />
                      <Text style={[styles.actionText, { color: COLORS.warning }]}>Hint</Text>
                    </TouchableOpacity>
                  )}
                  <View style={styles.spacer} />
                  <TouchableOpacity
                    style={styles.action}
                    onPress={giveUp}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel="Give up the mission and see one way to do it"
                  >
                    <Flag size={14} color={COLORS.text} />
                    <Text style={styles.actionText}>Give up</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.dockRow}>
                  <TextInput
                    style={styles.input}
                    value={typed}
                    onChangeText={setTyped}
                    placeholder={offer ? 'Change it, or say another trade' : 'Say or type a trade'}
                    placeholderTextColor={COLORS.textMuted}
                    returnKeyType="send"
                    onSubmitEditing={sendTyped}
                    editable={!busy}
                    accessibilityLabel="Type a trade"
                  />
                  <PulseRings
                    size={56}
                    color={mic.listening ? COLORS.recording : theme.accent}
                    strong={mic.listening}
                    off={busy || Boolean(typed.trim())}
                  >
                    {typed.trim() ? (
                      <TouchableOpacity
                        style={[styles.roundButton, { backgroundColor: theme.accent }]}
                        onPress={sendTyped}
                        disabled={busy}
                        accessibilityLabel="Send"
                      >
                        <Send size={22} color={theme.onAccent} />
                      </TouchableOpacity>
                    ) : mic.listening ? (
                      <TouchableOpacity
                        style={[styles.roundButton, styles.roundButtonListening]}
                        onPress={mic.stop}
                        accessibilityLabel="Stop listening"
                      >
                        <Square size={20} color="#fff" fill="#fff" />
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[styles.roundButton, { backgroundColor: theme.accent }]}
                        onPress={() => {
                          stopSpeaking();
                          void mic.start();
                        }}
                        disabled={busy}
                        accessibilityLabel="Say a trade"
                      >
                        <Mic size={24} color={theme.onAccent} />
                      </TouchableOpacity>
                    )}
                  </PulseRings>
                </View>
              </>
            )
          )}
        </View>
      </KeyboardAvoidingView>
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

  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 16 },
  waiting: { paddingTop: 60, alignItems: 'center' },
  card: { backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.cardBorder, padding: 16 },
  offer: { marginTop: 12 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 },
  cardLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5 },
  moves: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  move: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: COLORS.textMuted },
  movesText: { fontSize: 12, color: COLORS.textMuted, marginLeft: 3, fontVariant: ['tabular-nums'] },
  goal: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 10 },
  goalText: { flex: 1, fontSize: 16, color: COLORS.text, lineHeight: 22 },
  strong: { fontWeight: '800' },
  gap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  gapOver: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  gapDone: { backgroundColor: '#052e16', borderColor: '#166534' },
  gapText: { fontSize: 16, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  body: { fontSize: 14, color: COLORS.text, lineHeight: 20 },
  rule: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 2,
    marginBottom: 4,
  },
  ruleText: { flex: 1, fontSize: 13, color: COLORS.text, lineHeight: 18 },

  section: { marginTop: 4, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  sectionTitle: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.8, marginBottom: 8 },
  bullet: { fontSize: 13, color: COLORS.text, lineHeight: 19, marginBottom: 4 },
  madeTrade: { flexDirection: 'row', gap: 10 },
  madeNumber: { width: 14, fontSize: 13, fontWeight: '800', color: COLORS.textMuted, marginTop: 1 },
  madeLegs: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.bg,
  },
  chipName: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  chipPay: { fontSize: 12, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillValid: { backgroundColor: '#052e16', borderColor: '#166534' },
  pillInvalid: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  pillText: { fontSize: 11, fontWeight: '700', color: '#fff', letterSpacing: 0.5 },

  verdict: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  verdictRight: { backgroundColor: '#052e16', borderColor: '#166534' },
  verdictWrong: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  verdictText: { flex: 1 },
  verdictTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginBottom: 2 },
  stars: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  milestone: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  milestoneText: { fontSize: 13, fontWeight: '800' },

  busy: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14 },
  busyText: { color: COLORS.textMuted, fontSize: 14 },
  retry: { alignSelf: 'flex-start', marginTop: 12, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: COLORS.cardBorder },
  retryText: { fontSize: 14, fontWeight: '600', color: COLORS.text },

  dock: { paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  note: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    borderLeftWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  noteText: { color: COLORS.text, fontSize: 14, lineHeight: 20 },
  heard: { color: COLORS.recording, fontSize: 15, marginBottom: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  spacer: { flex: 1 },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  actionText: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  dockRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: {
    flex: 1,
    height: 52,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    borderRadius: 26,
    paddingHorizontal: 18,
    color: COLORS.text,
    fontSize: 15,
  },
  roundButton: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  roundButtonListening: { backgroundColor: COLORS.recording },
  next: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 999,
    marginTop: 4,
  },
  nextMission: { marginTop: 0 },
  nextText: { fontSize: 15, fontWeight: '700' },
});

const toneStyles = StyleSheet.create({
  invalid: { borderLeftColor: COLORS.danger },
  question: { borderLeftColor: COLORS.warning },
  error: { borderLeftColor: COLORS.textMuted },
  hint: { borderLeftColor: COLORS.warning },
});
