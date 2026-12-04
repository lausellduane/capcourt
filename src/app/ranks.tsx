/**
 * The leaderboards: each game's best scores from everyone who has joined on
 * this server. Joining takes only a name; until then nothing is sent, and
 * the boards can still be read.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { RefreshCw, Trophy, UserRound } from 'lucide-react-native';
import { BOARDS } from '../../server/src/boardTypes';
import type { BoardView } from '../../server/src/boardTypes';
import { LEVELS } from '../../server/src/levels';
import type { LevelId } from '../../server/src/levels';
import { AccentScroll } from '../AccentScroll';
import { boardView } from '../api';
import { boardPlayer, joinBoard, leaveBoard, reportTitle, useBoardName } from '../board';
import { reportAllBests } from '../boardSync';
import { titleNow } from '../career';
import { TITLES } from '../rewards';
import { today } from '../daily';
import { DOCK_SPACE, useKeyboardVisible } from '../Dock';
import { useTheme } from '../favorite';
import { Appear, Aurora, PressScale, SplitText } from '../flair';
import { LevelPicker } from '../LevelPicker';
import { COLORS, CONTENT_WIDTH } from '../theme';

const SHORT: Record<string, string> = {
  daily: 'Daily',
  dailySolved: 'Days solved',
  blitz: 'Blitz',
  higher: 'Hi-Lo',
  guess: 'Verdict',
  fix: 'Fix',
  who: 'Who is it?',
  gm: 'GM mode',
  room: 'Cap Room',
};

const WHAT: Record<string, string> = {
  daily: "Fewest tries on today's challenge. Level on tries, whoever solved it first.",
  dailySolved: 'Most daily challenges solved since joining.',
  blitz: 'Most points in one 60-second round.',
  higher: 'Longest run of right calls.',
  guess: 'Longest streak of right verdicts.',
  fix: 'Longest streak of trades fixed.',
  who: 'Longest streak of players named.',
  gm: 'Longest streak of missions done.',
  room: 'Longest streak of boards with two stars or more.',
};

const LEVEL_ABOUT = Object.fromEntries(LEVELS.map((level) => [level.id, `Scores made on ${level.name}.`])) as Record<
  LevelId,
  string
>;

const MEDAL = ['#f59e0b', '#cbd5e1', '#d97706'];

export default function RanksScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardVisible();
  const dockRoom = keyboardUp ? 0 : DOCK_SPACE + Math.max(insets.bottom, 10);
  const { name, loaded } = useBoardName();

  const [boardId, setBoardId] = useState('daily');
  const [level, setLevel] = useState<LevelId>('pro');
  const [view, setView] = useState<BoardView | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Joining, renaming and leaving.
  const [typed, setTyped] = useState('');
  const [editing, setEditing] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);

  const board = BOARDS.find((option) => option.id === boardId) ?? BOARDS[0];
  // Counts the requests, so a slow answer for a board since left is dropped.
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setLoading(true);
    try {
      const fresh = await boardView(board.id, board.byLevel ? level : null, board.id === 'daily' ? today() : null, boardPlayer());
      if (mine !== asked.current) return;
      setView(fresh);
      setError('');
    } catch (e) {
      if (mine !== asked.current) return;
      setView(null);
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      if (mine === asked.current) setLoading(false);
    }
    // `name` is here so the list is asked for again, with this player marked, right after joining.
  }, [board.byLevel, board.id, level, name]);

  useEffect(() => {
    setView(null);
    void load();
  }, [load]);
  // The tab stays alive in the background: coming back to it shows what has changed since.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const join = async () => {
    if (working) return;
    setWorking(true);
    setProblem('');
    try {
      const first = name === null;
      await joinBoard(typed);
      // Scores made before joining count too.
      if (first) reportAllBests();
      if (first) reportTitle(titleNow());
      setTyped('');
      setEditing(false);
      // A moment for those reports to land before the list is asked for again.
      setTimeout(() => void load(), 600);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setWorking(false);
    }
  };

  const leave = async () => {
    if (working) return;
    setWorking(true);
    setProblem('');
    try {
      await leaveBoard();
      setConfirmLeave(false);
      setEditing(false);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setWorking(false);
    }
  };

  const nameForm = (label: string) => (
    <>
      <TextInput
        style={styles.input}
        value={typed}
        onChangeText={(text) => {
          setTyped(text);
          setProblem('');
        }}
        placeholder="A name, 3 to 16 characters"
        placeholderTextColor={COLORS.textMuted}
        maxLength={16}
        autoCorrect={false}
        autoCapitalize="words"
        returnKeyType="done"
        onSubmitEditing={join}
        accessibilityLabel="Your name on the leaderboard"
      />
      <PressScale
        style={[styles.primary, { backgroundColor: theme.accent }, (working || typed.trim().length < 3) && { opacity: 0.5 }]}
        onPress={join}
        disabled={working || typed.trim().length < 3}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Text style={[styles.primaryText, { color: theme.onAccent }]}>{label}</Text>
      </PressScale>
    </>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <View style={styles.container}>
        <View style={styles.header}>
          <SplitText text="Leaderboard" by="letter" style={styles.title} stagger={30} />
          <Text style={styles.subtitle}>The best scores from everyone who has joined.</Text>
        </View>

        <AccentScroll contentContainerStyle={{ paddingBottom: dockRoom + 16 }} keyboardShouldPersistTaps="handled">
          {/* WHO YOU ARE ON THE BOARDS */}
          {loaded && name === null && (
            <View style={styles.card}>
              <Text style={styles.cardLabel}>JOIN IN</Text>
              <Text style={styles.body}>
                Pick a name and your best scores go on the boards. Only the name, your job title and those scores are
                sent: no email, no account. Leave whenever you like and they are deleted.
              </Text>
              {nameForm('Join the leaderboard')}
              {problem ? (
                <Text style={styles.problem} accessibilityLiveRegion="polite">
                  {problem}
                </Text>
              ) : null}
            </View>
          )}
          {loaded && name !== null && (
            <View style={styles.card}>
              <View style={styles.me}>
                <UserRound size={18} color={theme.accent} />
                <View style={styles.meText}>
                  <Text style={styles.meLabel}>Playing as</Text>
                  <Text style={styles.meName}>{name}</Text>
                </View>
                <TouchableOpacity
                  style={styles.small}
                  onPress={() => {
                    setEditing(!editing);
                    setConfirmLeave(false);
                    setTyped('');
                    setProblem('');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={editing ? 'Cancel' : 'Change your name or leave the leaderboard'}
                >
                  <Text style={styles.smallText}>{editing ? 'Cancel' : 'Change'}</Text>
                </TouchableOpacity>
              </View>
              {editing && (
                <>
                  {nameForm('Change name')}
                  {confirmLeave ? (
                    <View style={styles.confirm}>
                      <Text style={styles.body}>
                        Leaving deletes your name and every score of yours from the boards. Scores on this phone stay.
                      </Text>
                      <View style={styles.confirmRow}>
                        <TouchableOpacity
                          style={[styles.small, styles.danger]}
                          onPress={leave}
                          disabled={working}
                          accessibilityRole="button"
                          accessibilityLabel="Yes, leave the leaderboard and delete my scores from it"
                        >
                          <Text style={[styles.smallText, { color: COLORS.danger }]}>Yes, leave</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.small}
                          onPress={() => setConfirmLeave(false)}
                          accessibilityRole="button"
                          accessibilityLabel="Stay on the leaderboard"
                        >
                          <Text style={styles.smallText}>Stay</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={styles.leave}
                      onPress={() => setConfirmLeave(true)}
                      accessibilityRole="button"
                      accessibilityLabel="Leave the leaderboard"
                    >
                      <Text style={styles.leaveText}>Leave the leaderboard</Text>
                    </TouchableOpacity>
                  )}
                  {problem ? (
                    <Text style={styles.problem} accessibilityLiveRegion="polite">
                      {problem}
                    </Text>
                  ) : null}
                </>
              )}
            </View>
          )}

          {/* WHICH BOARD */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.boards}
            accessibilityRole="tablist"
            accessibilityLabel="Board"
          >
            {BOARDS.map((option) => {
              const chosen = option.id === board.id;
              return (
                <TouchableOpacity
                  key={option.id}
                  style={[styles.board, chosen && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]}
                  onPress={() => setBoardId(option.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: chosen }}
                  accessibilityLabel={option.name}
                >
                  <Text style={[styles.boardText, chosen && { color: theme.accent }]}>{SHORT[option.id] ?? option.name}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          {board.byLevel && <LevelPicker level={level} onChange={setLevel} about={LEVEL_ABOUT} />}

          {/* THE BOARD */}
          <View style={styles.card}>
            <View style={styles.listHead}>
              <View style={styles.listTitle}>
                <Text style={styles.cardLabel}>{board.name.toUpperCase()}</Text>
                <Text style={styles.what}>{WHAT[board.id]}</Text>
              </View>
              <TouchableOpacity
                style={styles.refresh}
                onPress={() => void load()}
                disabled={loading}
                accessibilityRole="button"
                accessibilityLabel="Refresh the board"
                hitSlop={6}
              >
                {loading ? <ActivityIndicator size="small" color={theme.accent} /> : <RefreshCw size={16} color={COLORS.text} />}
              </TouchableOpacity>
            </View>

            {error ? (
              <Text style={styles.body}>{error}</Text>
            ) : !view ? (
              <View style={styles.waiting}>
                <ActivityIndicator color={theme.accent} />
              </View>
            ) : view.players === 0 ? (
              <View style={styles.empty}>
                <Trophy size={22} color={COLORS.textMuted} />
                <Text style={styles.body}>Nobody is on this board yet. {name ? 'Be the first.' : 'Join and be the first.'}</Text>
              </View>
            ) : (
              <Appear key={`${board.id}-${level}`}>
                {[...view.top, ...(view.you ? [view.you] : [])].map((row, i) => (
                  <View key={i}>
                    {/* A gap in the ranks before the player's own row, when it is below the ones shown. */}
                    {view.you === row && <Text style={styles.gap}>···</Text>}
                    <View
                      style={[styles.row, row.you && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]}
                      accessible
                      accessibilityLabel={`Rank ${row.rank}: ${row.name}${row.you ? ', you' : ''}, ${(TITLES[row.title] ?? TITLES[0]).name}, ${board.unit(row.value)}`}
                    >
                      <Text style={[styles.rank, row.rank <= 3 && { color: MEDAL[row.rank - 1] }]}>{row.rank}</Text>
                      <View style={styles.who}>
                        <Text style={[styles.name, row.you && { color: theme.accent }]} numberOfLines={1}>
                          {row.name}
                          {row.you ? ' (you)' : ''}
                        </Text>
                        <Text style={styles.jobTitle} numberOfLines={1}>
                          {(TITLES[row.title] ?? TITLES[0]).short}
                        </Text>
                      </View>
                      <Text style={styles.value}>{board.unit(row.value)}</Text>
                    </View>
                  </View>
                ))}
                <Text style={styles.count}>
                  {view.players} {view.players === 1 ? 'player' : 'players'} on this board
                </Text>
              </Appear>
            )}
          </View>
        </AccentScroll>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  container: { flex: 1, paddingHorizontal: 18, width: '100%', maxWidth: CONTENT_WIDTH, alignSelf: 'center' },
  header: { paddingTop: 18, paddingBottom: 14 },
  title: { fontSize: 30, fontWeight: '700', color: COLORS.text, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },

  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 16,
    marginBottom: 12,
  },
  cardLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5 },
  body: { fontSize: 14, color: COLORS.textMuted, lineHeight: 20, marginTop: 8 },
  problem: { fontSize: 13, color: COLORS.danger, lineHeight: 18, marginTop: 8 },
  input: {
    height: 50,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    color: COLORS.text,
    fontSize: 16,
    marginTop: 12,
  },
  primary: { alignItems: 'center', justifyContent: 'center', paddingVertical: 13, borderRadius: 999, marginTop: 10 },
  primaryText: { fontSize: 15, fontWeight: '700' },

  me: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  meText: { flex: 1, minWidth: 0 },
  meLabel: { fontSize: 11, color: COLORS.textMuted },
  meName: { fontSize: 17, fontWeight: '700', color: COLORS.text },
  small: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  smallText: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  danger: { borderColor: '#7f2a2a' },
  leave: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 4 },
  leaveText: { fontSize: 13, fontWeight: '600', color: COLORS.textMuted, textDecorationLine: 'underline' },
  confirm: { marginTop: 4 },
  confirmRow: { flexDirection: 'row', gap: 8, marginTop: 10 },

  boards: { marginBottom: 10 },
  board: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 14,
    marginRight: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  boardText: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },

  listHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 10 },
  listTitle: { flex: 1 },
  what: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17, marginTop: 3 },
  refresh: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waiting: { paddingVertical: 28, alignItems: 'center' },
  empty: { alignItems: 'center', paddingVertical: 18, gap: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  rank: { width: 26, fontSize: 15, fontWeight: '800', color: COLORS.textMuted, fontVariant: ['tabular-nums'] },
  who: { flex: 1, minWidth: 0, paddingVertical: 5 },
  name: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  jobTitle: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  value: { fontSize: 14, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  gap: { textAlign: 'center', color: COLORS.textMuted, fontSize: 14, lineHeight: 16 },
  count: { fontSize: 12, color: COLORS.textMuted, marginTop: 10 },
});
