/**
 * Who is it? A player is described a clue at a time, and the player of the
 * game says or types his name. The fewer clues it takes, the more points.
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
import { ArrowRight, CheckCircle2, Flag, Flame, Lightbulb, Mic, Send, Square, XCircle } from 'lucide-react-native';
import { millions } from '../server/src/capView';
import type { WhoPuzzle } from '../server/src/gamePuzzles';
import { AccentScroll } from './AccentScroll';
import { whoGuess, whoPuzzle } from './api';
import { DOCK_SPACE, useKeyboardVisible } from './Dock';
import { useTheme } from './favorite';
import { mark } from './feedback';
import { Appear, Aurora, Confetti, Pop, PressScale, PulseRings, Reveal, SplitText } from './flair';
import { GameSwitch } from './GameSwitch';
import { HowToPlay } from './HowToPlay';
import { LevelPicker } from './LevelPicker';
import type { LevelId } from './levelScores';
import { useMic } from './mic';
import { isMilestone } from './quiz';
import { WhoScoreboard } from './Scoreboard';
import { setSetting, useSettings } from './settings';
import { COLORS, CONTENT_WIDTH } from './theme';
import { say, stopSpeaking } from './voice';
import { recordGivenUp, recordNamed, useWhoScore, whoPoints } from './who';

const ABOUT: Record<LevelId, string> = {
  rookie: 'Only the best-paid stars.',
  pro: 'Starters and stars.',
  allstar: 'Rotation players too.',
  hof: 'Anyone on a standard contract.',
};

interface Note {
  text: string;
  tone: 'wrong' | 'unclear' | 'error';
}

export function WhoGame() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardVisible();
  const dockRoom = keyboardUp ? 0 : DOCK_SPACE + Math.max(insets.bottom, 10);
  const { muted, whoLevel: level } = useSettings();
  const { streak } = useWhoScore(level);

  const [puzzle, setPuzzle] = useState<WhoPuzzle | null>(null);
  // How many of his clues are showing.
  const [shown, setShown] = useState(1);
  const [outcome, setOutcome] = useState<'named' | 'gaveUp' | 'missed' | null>(null);
  const [earned, setEarned] = useState(0);
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const [cheers, setCheers] = useState(0);
  const [misses, setMisses] = useState(0);
  const scrollRef = useRef<ScrollView>(null);

  const next = useCallback(async () => {
    stopSpeaking();
    setLoading(true);
    setError('');
    try {
      const fresh = await whoPuzzle(level);
      setPuzzle(fresh);
      setShown(1);
      setOutcome(null);
      setEarned(0);
      setNote(null);
      setTyped('');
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

  /** Shows the next clue, and says it. Returns false when there are no more. */
  const reveal = (aloud: string) => {
    if (!puzzle || shown >= puzzle.clues.length) {
      if (aloud && !muted) void say(aloud);
      return false;
    }
    const clue = puzzle.clues[shown];
    setShown(shown + 1);
    if (!muted) void say(`${aloud} ${clue}`.trim());
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    return true;
  };

  const guess = async (text: string) => {
    const said = text.trim();
    if (!said || !puzzle || outcome) return;
    stopSpeaking();
    setBusy(true);
    try {
      const answer = await whoGuess(puzzle.id, said);
      if (answer.result === 'right') {
        const points = whoPoints(shown, puzzle.clues.length);
        const run = recordNamed(level, points, shown === 1);
        setEarned(points);
        setOutcome('named');
        setNote(null);
        setCheers((n) => n + 1);
        mark(isMilestone(run) ? 'milestone' : 'right');
        if (!muted) void say(`Yes, ${puzzle.answer.name}. ${points} ${points === 1 ? 'point' : 'points'}.`);
      } else if (answer.result === 'wrong') {
        setMisses((n) => n + 1);
        mark('wrong');
        if (shown >= puzzle.clues.length) {
          // A wrong name with every clue showing ends the round: there is nothing left to go on,
          // and guessing until one lands would not be naming him.
          recordGivenUp(level);
          setOutcome('missed');
          setNote(null);
          if (!muted) void say(`Not ${answer.heard}. It was ${puzzle.answer.name}.`);
        } else {
          const last = shown + 1 >= puzzle.clues.length;
          reveal(`Not ${answer.heard}.`);
          setNote({
            text: last
              ? `Not ${answer.heard}. Here is the last clue: one more guess.`
              : `Not ${answer.heard}. Here is another clue.`,
            tone: 'wrong',
          });
        }
      } else {
        setNote({ text: answer.say, tone: 'unclear' });
        if (!muted) void say(answer.say);
      }
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : 'Something went wrong.', tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const mic = useMic({
    onText: (text) => void guess(text),
    onProblem: (message) => setNote({ text: message, tone: 'error' }),
  });

  const sendTyped = () => {
    const text = typed;
    setTyped('');
    void guess(text);
  };

  const giveUp = () => {
    if (!puzzle || outcome) return;
    stopSpeaking();
    mic.cancel();
    recordGivenUp(level);
    setOutcome('gaveUp');
    setNote(null);
    mark('wrong');
  };

  const total = puzzle?.clues.length ?? 0;
  const worth = puzzle ? whoPoints(shown, total) : 0;
  const milestone = outcome === 'named' && isMilestone(streak);

  return (
    <SafeAreaView style={[styles.safe, { paddingBottom: dockRoom }]} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <KeyboardAvoidingView style={styles.container} behavior="padding">
        {/* While typing, the keyboard takes half the screen: the title, tabs and score step aside so the card and the text box both fit. */}
        {!keyboardUp && (
          <>
            <View style={styles.header}>
              <View style={styles.headerText}>
                <SplitText text="Who is it?" by="letter" style={styles.title} stagger={30} />
                <Text style={styles.subtitle}>Name the player in as few clues as you can.</Text>
              </View>
              <HowToPlay game="who" />
            </View>
            <GameSwitch />
            <LevelPicker level={level} onChange={(to) => setSetting('whoLevel', to)} about={ABOUT} />
            <WhoScoreboard level={level} />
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
          ) : !puzzle ? (
            <View style={styles.waiting}>
              <ActivityIndicator color={theme.accent} />
            </View>
          ) : (
            <Appear key={puzzle.id}>
              <Reveal flip={cheers} shake={misses} strength={2} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.cardLabel}>
                    {outcome ? 'THE CLUES' : `CLUE ${shown} OF ${total}`}
                  </Text>
                  {!outcome && (
                    <Pop trigger={worth}>
                      <View style={[styles.worth, { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]}>
                        <Text style={[styles.worthText, { color: theme.accent }]}>
                          worth {worth} {worth === 1 ? 'point' : 'points'}
                        </Text>
                      </View>
                    </Pop>
                  )}
                </View>

                {puzzle.clues.slice(0, outcome ? total : shown).map((clue, i) => (
                  <Appear key={i} style={styles.clue}>
                    <Text style={[styles.clueNumber, i >= shown && styles.unused]}>{i + 1}</Text>
                    <Text style={[styles.clueText, i >= shown && styles.unused]}>{clue}</Text>
                  </Appear>
                ))}

                {outcome && (
                  <>
                    {outcome === 'named' && (
                      <View>
                        <Confetti
                          trigger={cheers}
                          colors={[theme.accent, theme.second, '#ffffff', COLORS.success]}
                          count={milestone ? 100 : 30 + earned * 10}
                        />
                      </View>
                    )}
                    <View style={[styles.verdict, outcome === 'named' ? styles.verdictRight : styles.verdictWrong]}>
                      {outcome === 'named' ? (
                        <CheckCircle2 size={20} color={COLORS.success} />
                      ) : (
                        <XCircle size={20} color={COLORS.danger} />
                      )}
                      <View style={styles.verdictText}>
                        <Text style={styles.answer} accessibilityLiveRegion="polite">
                          {puzzle.answer.name}
                        </Text>
                        <Text style={styles.body}>
                          {puzzle.answer.team} · {millions(puzzle.answer.salary)}
                        </Text>
                        <Text style={styles.body}>
                          {outcome === 'named'
                            ? `Named on clue ${shown}: ${earned} ${earned === 1 ? 'point' : 'points'}.`
                            : outcome === 'missed'
                              ? 'Out of clues and out of guesses. No points this time.'
                              : 'No points this time.'}
                        </Text>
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
              </Reveal>
            </Appear>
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
              style={[styles.next, { backgroundColor: theme.accent }, loading && { opacity: 0.6 }]}
              onPress={next}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel="Next player"
            >
              <Text style={[styles.nextText, { color: theme.onAccent }]}>Next player</Text>
              <ArrowRight size={18} color={theme.onAccent} />
            </PressScale>
          ) : (
            puzzle && (
              <>
                <View style={styles.actions}>
                  {shown < total && (
                    <TouchableOpacity
                      style={styles.action}
                      onPress={() => {
                        stopSpeaking();
                        setNote(null);
                        reveal('');
                      }}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel={`Show the next clue. Naming him would then be worth ${worth - 1} ${worth - 1 === 1 ? 'point' : 'points'}`}
                    >
                      <Lightbulb size={14} color={COLORS.warning} />
                      <Text style={[styles.actionText, { color: COLORS.warning }]}>Next clue</Text>
                    </TouchableOpacity>
                  )}
                  <View style={styles.spacer} />
                  <TouchableOpacity
                    style={styles.action}
                    onPress={giveUp}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel="Give up and see who it is"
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
                    placeholder="Say or type his name"
                    placeholderTextColor={COLORS.textMuted}
                    returnKeyType="send"
                    onSubmitEditing={sendTyped}
                    editable={!busy}
                    autoCorrect={false}
                    accessibilityLabel="Type the player's name"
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
                        accessibilityLabel="Say his name"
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
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 },
  cardLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5 },
  worth: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  worthText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  clue: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  clueNumber: { width: 16, fontSize: 14, fontWeight: '800', color: COLORS.textMuted, lineHeight: 21 },
  clueText: { flex: 1, fontSize: 15, color: COLORS.text, lineHeight: 21 },
  // Clues he was named without needing.
  unused: { opacity: 0.45 },
  body: { fontSize: 14, color: COLORS.text, lineHeight: 20 },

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
  answer: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  milestone: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  milestoneText: { fontSize: 13, fontWeight: '800' },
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
  wrong: { borderLeftColor: COLORS.danger },
  unclear: { borderLeftColor: COLORS.warning },
  error: { borderLeftColor: COLORS.textMuted },
});
