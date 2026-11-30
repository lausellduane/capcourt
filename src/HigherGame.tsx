/**
 * Higher or lower: one player's salary is shown, and the player calls
 * whether the next man earns more or less. The run lasts until a wrong call.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowDown, ArrowRight, ArrowUp, CheckCircle2, Flame, XCircle } from 'lucide-react-native';
import { millions } from '../server/src/capView';
import { AccentScroll } from './AccentScroll';
import { higherDeck } from './api';
import type { HigherPlayer } from './api';
import { DOCK_SPACE } from './Dock';
import { useTheme } from './favorite';
import { mark } from './feedback';
import { Appear, Aurora, Confetti, Pop, PressScale, Reveal, SplitText } from './flair';
import { GameSwitch } from './GameSwitch';
import { recordHigher, useHigherScore } from './higher';
import { HowToPlay } from './HowToPlay';
import { LevelPicker } from './LevelPicker';
import type { LevelId } from './levelScores';
import { setSetting, useSettings } from './settings';
import { isMilestone } from './quiz';
import { HigherScoreboard } from './Scoreboard';
import { COLORS, CONTENT_WIDTH } from './theme';

/** How long a right answer is shown before the next player comes up. */
const PAUSE = 1100;

const ABOUT: Record<LevelId, string> = {
  rookie: 'Pairs far apart in pay.',
  pro: 'Closer pairs, but never a coin toss.',
  allstar: 'Often only a few million apart.',
  hof: 'Paid almost the same. Good luck.',
};

export function HigherGame() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const dockRoom = DOCK_SPACE + Math.max(insets.bottom, 10);
  const level = useSettings().higherLevel;
  const { streak, best } = useHigherScore(level);

  // The players still to come; the first two are the pair on show.
  const [deck, setDeck] = useState<HigherPlayer[]>([]);
  const [guess, setGuess] = useState<'higher' | 'lower' | null>(null);
  // How long the run that just ended was.
  const [ended, setEnded] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [cheers, setCheers] = useState(0);
  const [misses, setMisses] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const streakRef = useRef(streak);
  streakRef.current = streak;

  /** More players: a fresh run, or added behind the man now on show. */
  const deal = useCallback(async (keep?: HigherPlayer) => {
    setLoading(true);
    setError('');
    try {
      // The server measures the first of them against the man kept.
      const fresh = await higherDeck(level, keep?.salary);
      setDeck(keep ? [keep, ...fresh.filter((p) => p.id !== keep.id)] : fresh);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }, [level]);

  // A new run at the start, and whenever the level changes.
  useEffect(() => {
    setGuess(null);
    setEnded(null);
    setDeck([]);
    void deal();
    return () => clearTimeout(timer.current);
  }, [deal]);

  const [known, hidden] = deck;

  const answer = (call: 'higher' | 'lower') => {
    if (!known || !hidden || guess !== null) return;
    setGuess(call);
    const right = (hidden.salary > known.salary) === (call === 'higher');
    const was = streakRef.current;
    const now = recordHigher(level, right);
    if (!right) {
      setMisses((n) => n + 1);
      setEnded(was);
      mark('wrong');
      return;
    }
    setCheers((n) => n + 1);
    mark(isMilestone(now) ? 'milestone' : 'right');
    // The man just revealed becomes the one to beat.
    timer.current = setTimeout(() => {
      setGuess(null);
      if (deck.length <= 2) void deal(hidden);
      else setDeck(deck.slice(1));
    }, PAUSE);
  };

  const again = () => {
    setGuess(null);
    setEnded(null);
    void deal();
  };

  const answered = guess !== null;
  const right = answered && known && hidden ? (hidden.salary > known.salary) === (guess === 'higher') : false;
  const milestone = right && isMilestone(streak);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <SplitText text="Higher or lower" by="letter" style={styles.title} stagger={30} />
            <Text style={styles.subtitle}>Who is paid more this season? Keep the run going.</Text>
          </View>
          <HowToPlay game="higher" />
        </View>
        <GameSwitch />
        <LevelPicker level={level} onChange={(next) => setSetting('higherLevel', next)} about={ABOUT} />
        <HigherScoreboard level={level} />

        <AccentScroll contentContainerStyle={{ paddingBottom: dockRoom + 12 }}>
          {error ? (
            <View style={styles.card}>
              <Text style={styles.body}>{error}</Text>
              <TouchableOpacity style={styles.retry} onPress={() => deal()} accessibilityRole="button">
                <Text style={styles.retryText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : !known || !hidden ? (
            <View style={styles.waiting}>
              <ActivityIndicator color={theme.accent} />
            </View>
          ) : (
            <>
              <Appear key={known.id} style={styles.card}>
                <Text style={styles.name}>{known.name}</Text>
                <Text style={styles.team}>{known.team}</Text>
                <Text style={styles.pay}>{millions(known.salary)}</Text>
              </Appear>

              <View style={styles.versus}>
                <View style={styles.line} />
                <Text style={styles.versusText}>DOES THE NEXT PLAYER EARN MORE OR LESS?</Text>
                <View style={styles.line} />
              </View>

              <Appear key={hidden.id}>
                <Reveal flip={cheers + misses} shake={misses} strength={2} style={styles.card}>
                  <Text style={styles.name}>{hidden.name}</Text>
                  <Text style={styles.team}>{hidden.team}</Text>

                  {!answered ? (
                    <>
                      <Text style={[styles.pay, styles.payHidden]} accessibilityLabel="Salary hidden">
                        $ ? M
                      </Text>
                      <View style={styles.choices}>
                        <PressScale
                          style={[styles.choice, styles.higher]}
                          onPress={() => answer('higher')}
                          accessibilityRole="button"
                          accessibilityLabel={`Higher: ${hidden.name} earns more than ${known.name}`}
                        >
                          <ArrowUp size={18} color="#fff" />
                          <Text style={styles.choiceText}>Higher</Text>
                        </PressScale>
                        <PressScale
                          style={[styles.choice, styles.lower]}
                          onPress={() => answer('lower')}
                          accessibilityRole="button"
                          accessibilityLabel={`Lower: ${hidden.name} earns less than ${known.name}`}
                        >
                          <ArrowDown size={18} color="#fff" />
                          <Text style={styles.choiceText}>Lower</Text>
                        </PressScale>
                      </View>
                    </>
                  ) : (
                    <>
                      <Pop trigger={hidden.id}>
                        <Text style={[styles.pay, { color: right ? COLORS.success : COLORS.danger }]}>
                          {millions(hidden.salary)}
                        </Text>
                      </Pop>
                      {right && (
                        <View>
                          <Confetti
                            trigger={cheers}
                            colors={[theme.accent, theme.second, '#ffffff', COLORS.success]}
                            count={milestone ? 90 : Math.min(18 + streak * 4, 50)}
                          />
                        </View>
                      )}
                      <View style={[styles.verdict, right ? styles.verdictRight : styles.verdictWrong]}>
                        {right ? <CheckCircle2 size={20} color={COLORS.success} /> : <XCircle size={20} color={COLORS.danger} />}
                        <View style={styles.verdictText}>
                          <Text style={styles.verdictTitle} accessibilityLiveRegion="polite">
                            {right ? (hidden.salary > known.salary ? 'Higher it is' : 'Lower it is') : 'Run over'}
                          </Text>
                          <Text style={styles.body}>
                            {hidden.name} earns {millions(Math.abs(hidden.salary - known.salary))}{' '}
                            {hidden.salary > known.salary ? 'more' : 'less'} than {known.name}.
                          </Text>
                          {milestone && (
                            <View style={styles.milestone}>
                              <Flame size={14} color={theme.accent} fill={theme.accent} />
                              <Text style={[styles.milestoneText, { color: theme.accent }]}>{streak} in a row</Text>
                            </View>
                          )}
                          {!right && ended !== null && (
                            <Text style={styles.body}>
                              You got {ended} in a row.{ended > 0 && ended >= best ? ' That is your best run.' : ` Your best is ${best}.`}
                            </Text>
                          )}
                        </View>
                      </View>
                      {!right && (
                        <PressScale
                          style={[styles.next, { backgroundColor: theme.accent }, loading && { opacity: 0.6 }]}
                          onPress={again}
                          disabled={loading}
                          accessibilityRole="button"
                          accessibilityLabel="Play again"
                        >
                          <Text style={[styles.nextText, { color: theme.onAccent }]}>Play again</Text>
                          <ArrowRight size={18} color={theme.onAccent} />
                        </PressScale>
                      )}
                    </>
                  )}
                </Reveal>
              </Appear>
            </>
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

  waiting: { paddingTop: 60, alignItems: 'center' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 16,
    alignItems: 'center',
  },
  name: { fontSize: 22, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  team: { fontSize: 13, color: COLORS.textMuted, marginTop: 2, textAlign: 'center' },
  pay: { fontSize: 34, fontWeight: '800', color: COLORS.text, marginTop: 10, fontVariant: ['tabular-nums'] },
  payHidden: { color: COLORS.textMuted },
  body: { fontSize: 14, color: COLORS.text, lineHeight: 20 },

  versus: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 12 },
  line: { flex: 1, height: 1, backgroundColor: COLORS.cardBorder },
  versusText: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.2 },

  choices: { flexDirection: 'row', gap: 10, marginTop: 14, alignSelf: 'stretch' },
  choice: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  higher: { backgroundColor: '#052e16', borderColor: '#166534' },
  lower: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  choiceText: { fontSize: 16, fontWeight: '700', color: '#fff' },

  verdict: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 12,
    alignSelf: 'stretch',
  },
  verdictRight: { backgroundColor: '#052e16', borderColor: '#166534' },
  verdictWrong: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  verdictText: { flex: 1 },
  verdictTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginBottom: 1 },
  milestone: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  milestoneText: { fontSize: 13, fontWeight: '800' },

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
  retry: { marginTop: 12, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: COLORS.cardBorder },
  retryText: { fontSize: 14, fontWeight: '600', color: COLORS.text },
});
