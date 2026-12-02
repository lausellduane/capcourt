/**
 * Challenge a friend: ten trades to call legal or not, and a code that lets
 * a friend play the same ten against the score. The app only hands over the
 * message with the code; where it is sent is up to the player.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, CheckCircle2, Share2, Swords, Timer, Trophy, XCircle } from 'lucide-react-native';
import { LEVELS } from '../server/src/levels';
import { AccentScroll } from './AccentScroll';
import { track } from './analytics';
import { challengeTrades } from './api';
import type { Evaluation } from './api';
import {
  CHALLENGE_SIZE,
  challengeCode,
  clock,
  newChallenge,
  outcomeOf,
  readChallenge,
  recordChallenge,
  useChallengeScore,
} from './challenge';
import type { Challenge, Outcome } from './challenge';
import { DOCK_SPACE, useKeyboardVisible } from './Dock';
import { useTheme } from './favorite';
import { mark } from './feedback';
import { Appear, Aurora, Confetti, Flash, PressScale, Reveal, SplitText } from './flair';
import { GameSwitch } from './GameSwitch';
import { HowToPlay } from './HowToPlay';
import { LevelPicker } from './LevelPicker';
import type { LevelId } from './levelScores';
import { setSetting, useSettings } from './settings';
import { COLORS, CONTENT_WIDTH } from './theme';
import { TeamsBefore, TradeLegs } from './TradeView';

const ABOUT: Record<LevelId, string> = {
  rookie: 'Ten trades, one player each way, never close.',
  pro: 'Ten trades: some easy, some close.',
  allstar: 'Ten bigger trades decided by a few million.',
  hof: 'Ten trades with three teams and razor margins.',
};

interface Miss {
  trade: Evaluation;
  calledLegal: boolean;
}

const inShort = (trade: Evaluation) =>
  trade.trade.map((leg) => `${leg.assets.map((a) => a.label).join(', ')} to the ${leg.toName}`).join('; ');

const reasonFor = (trade: Evaluation) =>
  trade.result.valid
    ? (trade.why?.[0] ?? 'Nothing in the rules stops it.')
    : (trade.result.issues.find((i) => i.severity === 'violation')?.message ?? 'It breaks the rules.');

export function ChallengeGame() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardVisible();
  const dockRoom = keyboardUp ? 0 : DOCK_SPACE + Math.max(insets.bottom, 10);
  const level = useSettings().challengeLevel;
  const record = useChallengeScore();

  const [phase, setPhase] = useState<'home' | 'loading' | 'playing' | 'done'>('home');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [trades, setTrades] = useState<Evaluation[]>([]);
  // Which of the ten is on show.
  const [at, setAt] = useState(0);
  const [right, setRight] = useState(0);
  const [misses, setMisses] = useState<Miss[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | undefined>(undefined);
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [cheers, setCheers] = useState(0);

  const started = useRef(0);
  const counts = useRef({ right: 0 });

  // The clock counts up while the ten are being called.
  useEffect(() => {
    if (phase !== 'playing') return;
    const tick = setInterval(() => setSeconds((Date.now() - started.current) / 1000), 250);
    return () => clearInterval(tick);
  }, [phase]);

  const begin = useCallback(async (next: Challenge) => {
    setPhase('loading');
    setError('');
    setNote('');
    try {
      const dealt = await challengeTrades(next.level, next.seed, next.day);
      if (dealt.length === 0) throw new Error('That challenge has no trades in it.');
      counts.current = { right: 0 };
      setChallenge(next);
      setTrades(dealt);
      setAt(0);
      setRight(0);
      setMisses([]);
      setSeconds(0);
      setOutcome(undefined);
      started.current = Date.now();
      setPhase('playing');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
      setPhase('home');
    }
  }, []);

  const startNew = () => void begin(newChallenge(level));

  const startTheirs = () => {
    const theirs = readChallenge(pasted);
    if (!theirs) {
      setError("There is no challenge code in that. A code looks like P-K7Q2M-9A-8-52.");
      return;
    }
    setPasted('');
    void begin(theirs);
  };

  const answer = (legal: boolean) => {
    const trade = trades[at];
    if (phase !== 'playing' || !trade || !challenge) return;
    const correct = legal === trade.result.valid;
    if (correct) {
      counts.current.right++;
      setRight(counts.current.right);
    } else {
      setMisses((now) => [...now, { trade, calledLegal: legal }]);
    }
    if (at + 1 < trades.length) {
      mark(correct ? 'right' : 'wrong');
      setAt(at + 1);
      return;
    }
    // The last one: the clock stops and the result is settled.
    const took = (Date.now() - started.current) / 1000;
    const result = challenge.toBeat && outcomeOf({ right: counts.current.right, seconds: took }, challenge.toBeat);
    setSeconds(took);
    setOutcome(result);
    recordChallenge(counts.current.right, result);
    setPhase('done');
    if (result === 'won' || (!result && counts.current.right === trades.length)) setCheers((n) => n + 1);
    mark(result === 'won' ? 'milestone' : result === 'lost' ? 'wrong' : 'right');
  };

  const code = challenge ? challengeCode(challenge, right, seconds) : '';
  const levelName = LEVELS.find((option) => option.id === challenge?.level)?.name ?? '';

  const share = async () => {
    // That the share menu was opened, not what was shared or with whom.
    track('challenge_share_opened', { answering: Boolean(challenge?.toBeat) });
    const message = [
      `Cap Court challenge (${levelName}): I called ${right} of ${trades.length} trades right in ${clock(seconds)}.`,
      `Play the same ten and beat me. Code: ${code}`,
    ].join('\n');
    try {
      if (Platform.OS !== 'web') {
        await Share.share({ message });
      } else if (typeof navigator.share === 'function') {
        await navigator.share({ text: message });
      } else {
        await navigator.clipboard.writeText(message);
        setNote('Copied. Paste it to your friend.');
      }
    } catch {
      // Closing the share menu without choosing is not an error.
    }
  };

  const trade = trades[at];

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <KeyboardAvoidingView style={styles.container} behavior="padding">
        {/* While typing, the keyboard takes half the screen: the title, tabs and score step aside so the card and the text box both fit. */}
        {!keyboardUp && (
          <>
            <View style={styles.header}>
              <View style={styles.headerText}>
                <SplitText text="Challenge" by="letter" style={styles.title} stagger={30} />
                <Text style={styles.subtitle}>Call ten trades, then dare a friend to beat you.</Text>
              </View>
              <HowToPlay game="challenge" />
            </View>
            <GameSwitch />
          </>
        )}

        {/* The round so far, or the record between rounds. */}
        <View style={styles.board} accessible accessibilityLabel={
          phase === 'playing'
            ? `Trade ${at + 1} of ${trades.length}. ${right} right. ${Math.round(seconds)} seconds.`
            : `${record.won} won, ${record.lost} lost, ${record.tied} tied.`
        }>
          {phase === 'playing' ? (
            <>
              <Text style={styles.progress}>
                {at + 1} of {trades.length}
              </Text>
              <View style={styles.spacer} />
              <View style={styles.item}>
                <CheckCircle2 size={14} color={COLORS.success} />
                <Text style={styles.number}>{right}</Text>
              </View>
              <View style={styles.item}>
                <Timer size={14} color={theme.accent} />
                <Text style={styles.number}>{clock(seconds)}</Text>
              </View>
            </>
          ) : (
            <>
              <View style={styles.item}>
                <Trophy size={14} color={theme.accent} />
                <Text style={styles.number}>{record.won}</Text>
                <Text style={styles.label}>won</Text>
              </View>
              <View style={styles.item}>
                <Text style={styles.number}>{record.lost}</Text>
                <Text style={styles.label}>lost</Text>
              </View>
              <View style={styles.item}>
                <Text style={styles.number}>{record.tied}</Text>
                <Text style={styles.label}>tied</Text>
              </View>
              <View style={styles.spacer} />
              {record.played > 0 && <Text style={styles.label}>best {record.best} of {CHALLENGE_SIZE}</Text>}
            </>
          )}
        </View>

        <AccentScroll contentContainerStyle={{ paddingBottom: dockRoom + 12 }} keyboardShouldPersistTaps="handled">
          {phase === 'loading' && (
            <View style={styles.waiting}>
              <ActivityIndicator color={theme.accent} />
            </View>
          )}

          {phase === 'home' && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardLabel}>START ONE</Text>
                <LevelPicker level={level} onChange={(to) => setSetting('challengeLevel', to)} about={ABOUT} />
                <PressScale
                  style={[styles.next, { backgroundColor: theme.accent }]}
                  onPress={startNew}
                  accessibilityRole="button"
                  accessibilityLabel="Start a new challenge"
                >
                  <Swords size={18} color={theme.onAccent} />
                  <Text style={[styles.nextText, { color: theme.onAccent }]}>Start a challenge</Text>
                </PressScale>
              </View>

              <View style={[styles.card, styles.second]}>
                <Text style={styles.cardLabel}>TAKE ONE ON</Text>
                <Text style={styles.body}>Paste the message a friend sent you, or type the code in it.</Text>
                <TextInput
                  style={styles.input}
                  value={pasted}
                  onChangeText={(text) => {
                    setPasted(text);
                    setError('');
                  }}
                  placeholder="P-K7Q2M-9A-8-52"
                  placeholderTextColor={COLORS.textMuted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  returnKeyType="go"
                  onSubmitEditing={startTheirs}
                  accessibilityLabel="A friend's challenge code"
                />
                <PressScale
                  style={[styles.next, styles.outlined, { borderColor: theme.accentDark, backgroundColor: theme.accentSoft }, !pasted.trim() && { opacity: 0.5 }]}
                  onPress={startTheirs}
                  disabled={!pasted.trim()}
                  accessibilityRole="button"
                  accessibilityLabel="Play their challenge"
                >
                  <Text style={[styles.nextText, { color: theme.accent }]}>Play their challenge</Text>
                  <ArrowRight size={18} color={theme.accent} />
                </PressScale>
              </View>
              {error ? (
                <Text style={styles.error} accessibilityLiveRegion="polite">
                  {error}
                </Text>
              ) : null}
            </>
          )}

          {phase === 'playing' && trade && challenge && (
            <>
              {challenge.toBeat && (
                <Text style={styles.toBeat}>
                  To beat: {challenge.toBeat.right} of {CHALLENGE_SIZE} in {clock(challenge.toBeat.seconds)}
                </Text>
              )}
              <Appear key={at}>
                <Reveal flip={0} shake={misses.length} strength={2} style={styles.card}>
                  <Flash trigger={misses.length} color={COLORS.danger} />
                  <TradeLegs trade={trade.trade} />
                  <View style={styles.section}>
                    <TeamsBefore trade={trade} />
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
            </>
          )}

          {phase === 'done' && challenge && (
            <Appear style={styles.card}>
              <View style={styles.centered}>
                <Confetti trigger={cheers} colors={[theme.accent, theme.second, '#ffffff', COLORS.success]} count={90} />
                <Text style={styles.cardLabel}>
                  {outcome === 'won' ? 'YOU WIN' : outcome === 'lost' ? 'THEY WIN' : outcome === 'tied' ? 'A TIE' : 'YOUR SCORE'}
                </Text>
                <Text style={styles.final} accessibilityLiveRegion="polite">
                  {right}
                  <Text style={styles.outOf}> of {trades.length}</Text>
                </Text>
                <Text style={styles.body}>
                  in {clock(seconds)} · {levelName}
                </Text>
                {challenge.toBeat && (
                  <Text style={styles.body}>
                    They got {challenge.toBeat.right} of {CHALLENGE_SIZE} in {clock(challenge.toBeat.seconds)}.
                    {outcome === 'won' && right === challenge.toBeat.right ? ' Level on trades; you were faster.' : ''}
                    {outcome === 'lost' && right === challenge.toBeat.right ? ' Level on trades; they were faster.' : ''}
                  </Text>
                )}
              </View>

              <PressScale
                style={[styles.next, { backgroundColor: theme.accent }]}
                onPress={share}
                accessibilityRole="button"
                accessibilityLabel={challenge.toBeat ? 'Share your result' : 'Share this challenge with a friend'}
              >
                <Share2 size={18} color={theme.onAccent} />
                <Text style={[styles.nextText, { color: theme.onAccent }]}>
                  {challenge.toBeat ? 'Send your result back' : 'Challenge a friend'}
                </Text>
              </PressScale>
              <Text style={styles.code} selectable accessibilityLabel={`Your code is ${code.split('').join(' ')}`}>
                Code: {code}
              </Text>
              {note ? <Text style={styles.codeNote}>{note}</Text> : null}

              <TouchableOpacity
                style={styles.again}
                onPress={() => setPhase('home')}
                accessibilityRole="button"
                accessibilityLabel="Back to start another challenge"
              >
                <Text style={styles.againText}>Another challenge</Text>
              </TouchableOpacity>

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

  board: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12, minHeight: 34 },
  progress: { fontSize: 18, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  spacer: { flex: 1 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  number: { fontSize: 15, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  label: { fontSize: 12, color: COLORS.textMuted },

  waiting: { paddingTop: 60, alignItems: 'center' },
  card: { backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.cardBorder, padding: 16 },
  second: { marginTop: 12 },
  centered: { alignItems: 'center', gap: 4 },
  cardLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5, marginBottom: 12 },
  body: { fontSize: 14, color: COLORS.textMuted, lineHeight: 20 },
  error: { fontSize: 13, color: COLORS.danger, lineHeight: 18, marginTop: 10 },
  toBeat: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted, marginBottom: 8, fontVariant: ['tabular-nums'] },
  input: {
    height: 50,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    color: COLORS.text,
    fontSize: 16,
    marginTop: 10,
    letterSpacing: 0.5,
  },

  section: { marginTop: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  sectionTitle: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.8, marginBottom: 8 },
  detail: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17 },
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

  final: { fontSize: 56, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'], lineHeight: 62 },
  outOf: { fontSize: 22, fontWeight: '700', color: COLORS.textMuted },
  next: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 999,
    marginTop: 12,
    alignSelf: 'stretch',
  },
  outlined: { borderWidth: 1 },
  nextText: { fontSize: 15, fontWeight: '700' },
  code: { fontSize: 14, fontWeight: '700', color: COLORS.text, textAlign: 'center', marginTop: 10, letterSpacing: 0.5 },
  codeNote: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center', marginTop: 4 },
  again: { alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  againText: { fontSize: 14, fontWeight: '600', color: COLORS.textMuted },
  miss: { marginBottom: 10 },
  missTrade: { fontSize: 13, fontWeight: '600', color: COLORS.text, lineHeight: 18, marginBottom: 2 },
});
