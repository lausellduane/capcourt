/**
 * Fix the trade: a made-up trade that isn't legal is shown with the reasons,
 * and the player says or types changes until the rules engine passes it.
 * The player the trade is about has to stay in it.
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
import { ArrowRight, CheckCircle2, Flame, Lock, Mic, Plus, RotateCcw, Users, Send, Square, Star, Wrench, X, XCircle } from 'lucide-react-native';
import { AccentScroll } from './AccentScroll';
import { fixPuzzle, talk, validate } from './api';
import type { Evaluation, FixQuestion, PendingQuestion, TradeProposal } from './api';
import { millions } from '../server/src/capView';
import { CapPicture } from './CapPicture';
import { DOCK_SPACE, useKeyboardVisible } from './Dock';
import { useTheme } from './favorite';
import { mark } from './feedback';
import { fixStars, keeps, recordFix, recordGiveUp, recordPeek, useFixScore } from './fix';
import { Appear, Aurora, Confetti, Pop, PressScale, PulseRings, Reveal, SplitText } from './flair';
import { GameSwitch } from './GameSwitch';
import { HowToPlay } from './HowToPlay';
import { useMic } from './mic';
import { LevelPicker } from './LevelPicker';
import { isMilestone } from './quiz';
import { keyOf } from './saved';
import { FixScoreboard } from './Scoreboard';
import { setSetting, useSettings } from './settings';
import type { LevelId } from './levelScores';
import { COLORS, CONTENT_WIDTH } from './theme';
import { say, stopSpeaking } from './voice';

const GOLD = '#f59e0b';

const ABOUT: Record<LevelId, string> = {
  rookie: 'One player each way. One change fixes it, and the rosters are open.',
  pro: 'One or two players a side. One change fixes it.',
  allstar: 'Bigger packages. It can take two or three changes.',
  hof: 'At least two changes, and no rosters to look at.',
};

interface Note {
  text: string;
  tone: 'invalid' | 'question' | 'error';
}

export function FixGame() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardVisible();
  const dockRoom = keyboardUp ? 0 : DOCK_SPACE + Math.max(insets.bottom, 10);
  const { muted, fixLevel: level } = useSettings();
  const { streak } = useFixScore(level);

  // The trade as it was dealt, and as the player has changed it so far.
  const [question, setQuestion] = useState<FixQuestion | null>(null);
  const [current, setCurrent] = useState<Evaluation | null>(null);
  const [tries, setTries] = useState(0);
  const [outcome, setOutcome] = useState<'fixed' | 'gaveUp' | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  // Whether this trade's rosters have been asked for. Counted like a hint.
  const [peeked, setPeeked] = useState(false);
  const [cheers, setCheers] = useState(0);
  const [misses, setMisses] = useState(0);

  // Trades already checked, so saying one again isn't another try.
  const tried = useRef(new Set<string>());
  // The last "who did you mean?" that hasn't been answered yet.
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
      const fresh = await fixPuzzle(level);
      tried.current = new Set([keyOf(fresh.proposal)]);
      pending.current = undefined;
      setQuestion(fresh);
      setCurrent(fresh);
      setTries(0);
      setOutcome(null);
      setNote(null);
      setTyped('');
      setPeeked(false);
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

  const submit = async (text: string) => {
    const said = text.trim();
    if (!said || !question || !current || outcome) return;
    stopSpeaking();
    setBusy(true);
    try {
      const result = await talk(said, current.proposal, pending.current);
      pending.current = result.status === 'clarify' ? result.pending : undefined;
      if (result.status === 'clarify') return tell({ text: result.reply, tone: 'question' });
      settle(result);
    } catch (e) {
      tell({ text: e instanceof Error ? e.message : 'Something went wrong.', tone: 'error' }, false);
    } finally {
      setBusy(false);
    }
  };

  /** A change made by tapping a player: checked as it stands, with nothing to understand first. */
  const change = async (proposal: TradeProposal) => {
    if (!question || !current || outcome || busy) return;
    stopSpeaking();
    pending.current = undefined;
    setBusy(true);
    try {
      settle(await validate(proposal));
    } catch (e) {
      tell({ text: e instanceof Error ? e.message : 'Something went wrong.', tone: 'error' }, false);
    } finally {
      setBusy(false);
    }
  };

  /** Takes a checked trade as the player's next version, and scores it. */
  const settle = (result: Evaluation) => {
    if (!question || !current) return;
    const { keep, changes } = question.puzzle;
    if (!keeps(result.proposal, keep)) {
      return tell({
        text: `That takes ${keep.name} out of the deal. He has to stay in it, going to the ${keep.toName}.`,
        tone: 'question',
      });
    }
    const key = keyOf(result.proposal);
    if (key === keyOf(current.proposal)) {
      return tell({ text: "That leaves the trade as it is. Try adding, removing or swapping a player.", tone: 'question' });
    }
    // Each different trade checked is one try.
    const count = tried.current.has(key) ? tries : tries + 1;
    tried.current.add(key);
    setTries(count);
    setCurrent(result);

    if (result.result.valid) {
      const now = recordFix(level, count, changes, peeked);
      setOutcome('fixed');
      setNote(null);
      setCheers((n) => n + 1);
      mark(isMilestone(now) ? 'milestone' : 'right');
      if (!muted) void say(`Fixed in ${count} ${count === 1 ? 'try' : 'tries'}. The trade is legal now.`);
    } else {
      setMisses((n) => n + 1);
      mark('wrong');
      const why = result.result.issues.find((issue) => issue.severity === 'violation')?.message;
      // The reasons are on the card; only the verdict is said aloud.
      tell({ text: `Still not legal.${why ? ` ${why}` : ''}`, tone: 'invalid' }, false);
      if (!muted) void say('Still not legal.');
    }
    // A fix is shown from the top; a miss leaves the page where the player was choosing.
    if (result.result.valid) setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: true }), 100);
  };

  /** Puts a player into the deal, going to the other team. */
  const addPlayer = (teamId: string, playerId: string) => {
    const other = question?.puzzle.rosters.find((r) => r.teamId !== teamId);
    if (!current || !other) return;
    void change({
      ...current.proposal,
      transfers: [...current.proposal.transfers, { from: teamId, to: other.teamId, asset: { kind: 'player', playerId } }],
    });
  };

  const removePlayer = (playerId: string) => {
    if (!current) return;
    void change({
      ...current.proposal,
      transfers: current.proposal.transfers.filter((t) => !(t.asset.kind === 'player' && t.asset.playerId === playerId)),
    });
  };

  const mic = useMic({
    onText: (text) => void submit(text),
    onProblem: (message) => tell({ text: message, tone: 'error' }, false),
  });

  const sendTyped = () => {
    const text = typed;
    setTyped('');
    void submit(text);
  };

  /** Back to the trade as it was dealt. The tries made so far still count. */
  const startOver = () => {
    if (!question) return;
    stopSpeaking();
    pending.current = undefined;
    setCurrent(question);
    setNote(null);
  };

  const giveUp = () => {
    if (!question || outcome) return;
    stopSpeaking();
    mic.cancel();
    recordGiveUp(level);
    setCurrent(question);
    setOutcome('gaveUp');
    setNote(null);
    mark('wrong');
  };

  const keep = question?.puzzle.keep;
  const result = current?.result;
  const violations = result?.issues.filter((i) => i.severity === 'violation') ?? [];
  const changed = question !== null && current !== null && keyOf(current.proposal) !== keyOf(question.proposal);
  const stars = fixStars(tries, question?.puzzle.changes);
  const rosters = question?.puzzle.rosters ?? [];
  // Rookie shows the rosters from the start, at no cost; Hall of Famer never does.
  const rostersOpen = level === 'rookie' || (peeked && level !== 'hof');
  const inDeal = new Set(current?.proposal.transfers.map((t) => (t.asset.kind === 'player' ? t.asset.playerId : '')));
  /** The id of a player shown in the trade, found by his team and name. */
  const idOf = (teamId: string, name: string) =>
    rosters.find((r) => r.teamId === teamId)?.players.find((p) => p.name === name)?.id;
  const milestone = outcome === 'fixed' && isMilestone(streak);

  return (
    <SafeAreaView style={[styles.safe, { paddingBottom: dockRoom }]} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <KeyboardAvoidingView style={styles.container} behavior="padding">
        {/* While typing, the keyboard takes half the screen: the title, tabs and score step aside so the card and the text box both fit. */}
        {!keyboardUp && (
          <>
            <View style={styles.header}>
              <View style={styles.headerText}>
                <SplitText text="Fix the trade" by="letter" style={styles.title} stagger={30} />
                <Text style={styles.subtitle}>This trade breaks the rules. Change it until it is legal.</Text>
              </View>
              <HowToPlay game="fix" />
            </View>
            <GameSwitch />
            <LevelPicker level={level} onChange={(next) => setSetting('fixLevel', next)} about={ABOUT} />
            <FixScoreboard level={level} />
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
          ) : !question || !current || !result || !keep ? (
            <View style={styles.waiting}>
              <ActivityIndicator color={theme.accent} />
            </View>
          ) : (
            <Appear key={keyOf(question.proposal)}>
              <Reveal flip={cheers} shake={misses} strength={2} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.cardLabel}>{changed ? 'YOUR VERSION' : 'THE TRADE'}</Text>
                  <View style={styles.cardHeaderRight}>
                    {tries > 0 && (
                      <Text style={styles.tries}>
                        {tries} {tries === 1 ? 'try' : 'tries'}
                      </Text>
                    )}
                    <Pop trigger={current}>
                      <View style={[styles.pill, result.valid ? styles.pillValid : styles.pillInvalid]}>
                        {result.valid ? <CheckCircle2 size={14} color="#fff" /> : <XCircle size={14} color="#fff" />}
                        <Text style={styles.pillText}>{result.valid ? 'LEGAL' : 'NOT LEGAL'}</Text>
                      </View>
                    </Pop>
                  </View>
                </View>

                {current.trade.map((leg) => (
                  <View key={`${leg.from}-${leg.to}`} style={styles.leg}>
                    <View style={styles.legHeader}>
                      <Text style={styles.legTeam}>{leg.fromName}</Text>
                      <ArrowRight size={15} color={theme.accent} />
                      <Text style={styles.legTeam}>{leg.toName}</Text>
                    </View>
                    {leg.assets.map((asset, i) => {
                      const locked = leg.from === keep.from && leg.to === keep.to && asset.label === keep.name;
                      const id = idOf(leg.from, asset.label);
                      return (
                        <View key={i} style={styles.assetRow}>
                          <View style={styles.assetLabel}>
                            <Text style={styles.assetName}>{asset.label}</Text>
                            {locked && <Lock size={12} color={theme.accent} />}
                          </View>
                          {asset.detail ? <Text style={styles.assetDetail}>{asset.detail}</Text> : null}
                          {outcome === null && !locked && id && (
                            <TouchableOpacity
                              style={styles.remove}
                              onPress={() => removePlayer(id)}
                              disabled={busy}
                              accessibilityRole="button"
                              accessibilityLabel={`Take ${asset.label} out of the trade`}
                              hitSlop={8}
                            >
                              <X size={14} color={COLORS.textMuted} />
                            </TouchableOpacity>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ))}

                {outcome === null && (
                  <View style={[styles.rule, { borderColor: theme.accentDark, backgroundColor: theme.accentSoft }]}>
                    <Lock size={13} color={theme.accent} />
                    <Text style={styles.ruleText}>
                      <Text style={styles.strong}>{keep.name}</Text> has to stay in the deal, going to the {keep.toName}.
                      Anything else can change. It can be done in {question.puzzle.changes}{' '}
                      {question.puzzle.changes === 1 ? 'change' : 'changes'}.
                    </Text>
                  </View>
                )}

                {outcome === 'fixed' && (
                  <>
                    <View>
                      <Confetti
                        trigger={cheers}
                        colors={[theme.accent, theme.second, '#ffffff', COLORS.success]}
                        count={milestone ? 90 : 30 + stars * 10}
                      />
                    </View>
                    <Pop trigger={cheers}>
                      <View style={[styles.verdict, styles.verdictRight]}>
                        <CheckCircle2 size={20} color={COLORS.success} />
                        <View style={styles.verdictText}>
                          <Text style={styles.verdictTitle}>Fixed</Text>
                          <View
                            style={styles.stars}
                            accessible
                            accessibilityLabel={`${stars} of 3 stars`}
                          >
                            {[1, 2, 3].map((n) => (
                              <Star key={n} size={16} color={n <= stars ? GOLD : COLORS.cardBorder} fill={n <= stars ? GOLD : 'none'} />
                            ))}
                            <Text style={styles.body}>
                              {'  '}In {tries} {tries === 1 ? 'try' : 'tries'}.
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
                    </Pop>
                  </>
                )}

                {outcome === 'gaveUp' && (
                  <View style={[styles.verdict, styles.verdictWrong]}>
                    <Wrench size={20} color={COLORS.danger} />
                    <View style={styles.verdictText}>
                      <Text style={styles.verdictTitle}>Here is how</Text>
                      <Text style={styles.body}>
                        {question.puzzle.fixes.length === 1 ? 'This change makes it legal.' : 'Any one of these makes it legal.'}
                      </Text>
                    </View>
                  </View>
                )}

                {outcome === 'gaveUp' && (
                  <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: COLORS.success }]}>
                      {question.puzzle.fixes.length === 1 ? 'THE FIX' : 'WAYS TO FIX IT'}
                    </Text>
                    {question.puzzle.fixes.map((fix, i) => (
                      <Text key={i} style={styles.bullet}>
                        • {fix}
                      </Text>
                    ))}
                  </View>
                )}

                {violations.length > 0 && (
                  <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: COLORS.danger }]}>WHY IT FAILS</Text>
                    {violations.map((issue, i) => (
                      <Text key={i} style={styles.bullet}>
                        • {issue.message}
                      </Text>
                    ))}
                  </View>
                )}

                {outcome === 'fixed' && (current.why?.length ?? 0) > 0 && (
                  <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: COLORS.success }]}>WHY IT WORKS NOW</Text>
                    {current.why!.map((reason, i) => (
                      <Text key={i} style={styles.bullet}>
                        • {reason}
                      </Text>
                    ))}
                  </View>
                )}

                {outcome === null && rosters.length > 0 && !rostersOpen && level !== 'hof' && (
                  <TouchableOpacity
                    style={styles.peek}
                    onPress={() => {
                      setPeeked(true);
                      recordPeek(level);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Show both rosters. Counts as a hint"
                  >
                    <Users size={15} color={COLORS.warning} />
                    <Text style={styles.peekText}>Show rosters</Text>
                  </TouchableOpacity>
                )}

                {outcome === null && rosters.length > 0 && rostersOpen && (
                  <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: theme.accent }]}>TAP A PLAYER TO ADD HIM</Text>
                    {rosters.map((roster) => {
                      const other = rosters.find((r) => r.teamId !== roster.teamId);
                      return (
                        <View key={roster.teamId} style={styles.roster}>
                          <Text style={styles.legTeam}>
                            {roster.name} can send
                          </Text>
                          <View style={styles.chips}>
                            {roster.players
                              .filter((player) => !inDeal.has(player.id))
                              .map((player) => (
                                <TouchableOpacity
                                  key={player.id}
                                  style={styles.chip}
                                  onPress={() => addPlayer(roster.teamId, player.id)}
                                  disabled={busy}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Add ${player.name}, ${millions(player.salary)}, going to the ${other?.name ?? 'other team'}`}
                                >
                                  <Plus size={12} color={theme.accent} />
                                  <Text style={styles.chipName}>{player.name}</Text>
                                  <Text style={styles.chipPay}>{millions(player.salary)}</Text>
                                </TouchableOpacity>
                              ))}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                <CapPicture result={result} trade={current.trade} />
              </Reveal>
            </Appear>
          )}

          {busy && (
            <View style={styles.busy}>
              <ActivityIndicator color={theme.accent} />
              <Text style={styles.busyText}>Checking the CBA…</Text>
            </View>
          )}
        </AccentScroll>

        {/* CONTROLS: always in reach, so nothing has to be scrolled to. */}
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
              style={[styles.next, { backgroundColor: theme.accent }, loading && { opacity: 0.6 }]}
              onPress={next}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel="Next trade"
            >
              <Text style={[styles.nextText, { color: theme.onAccent }]}>Next trade</Text>
              <ArrowRight size={18} color={theme.onAccent} />
            </PressScale>
          ) : (
            question && (
              <>
                <View style={styles.actions}>
                  {changed && (
                    <TouchableOpacity
                      style={styles.action}
                      onPress={startOver}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel="Start over from the trade as it was"
                    >
                      <RotateCcw size={14} color={COLORS.text} />
                      <Text style={styles.actionText}>Start over</Text>
                    </TouchableOpacity>
                  )}
                  <View style={styles.spacer} />
                  <TouchableOpacity
                    style={styles.action}
                    onPress={giveUp}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel="Give up and show a fix"
                  >
                    <Wrench size={14} color={COLORS.text} />
                    <Text style={styles.actionText}>Show a fix</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.dockRow}>
                  <TextInput
                    style={styles.input}
                    value={typed}
                    onChangeText={setTyped}
                    placeholder='"Add…", "remove…" or "swap… for…"'
                    placeholderTextColor={COLORS.textMuted}
                    returnKeyType="send"
                    onSubmitEditing={sendTyped}
                    editable={!busy}
                    accessibilityLabel="Type a change to the trade"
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
                        accessibilityLabel="Say a change to the trade"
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
  // Takes the room the button leaves, so it is never pushed off a narrow screen.
  headerText: { flex: 1, minWidth: 0 },
  title: { fontSize: 30, fontWeight: '700', color: COLORS.text, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },

  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 16 },
  waiting: { paddingTop: 60, alignItems: 'center' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 16,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  cardHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5 },
  tries: { fontSize: 12, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },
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
  body: { fontSize: 14, color: COLORS.text, lineHeight: 20 },
  strong: { fontWeight: '800' },

  leg: { marginBottom: 12 },
  legHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  legTeam: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  assetRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 3, minHeight: 26 },
  assetLabel: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  remove: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  peek: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 8, paddingRight: 8, marginTop: 4 },
  peekText: { fontSize: 13, fontWeight: '600', color: COLORS.warning },
  roster: { marginBottom: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.bg,
  },
  chipName: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  chipPay: { fontSize: 12, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },
  assetName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  assetDetail: { fontSize: 13, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },

  rule: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  ruleText: { flex: 1, fontSize: 13, color: COLORS.text, lineHeight: 18 },

  section: { marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  sectionTitle: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.8, marginBottom: 6 },
  bullet: { fontSize: 13, color: COLORS.text, lineHeight: 19, marginBottom: 4 },

  verdict: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 4,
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
  },
  nextText: { fontSize: 15, fontWeight: '700' },
});

const toneStyles = StyleSheet.create({
  invalid: { borderLeftColor: COLORS.danger },
  question: { borderLeftColor: COLORS.warning },
  error: { borderLeftColor: COLORS.textMuted },
});
