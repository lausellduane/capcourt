/**
 * Cap Room: some cap room, some open roster spots, and a board of players
 * whose pay is hidden. The player of the game fills the spots, trying to
 * spend as much of the room as possible without going over it.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, Check, CheckCircle2, Flame, Star, XCircle } from 'lucide-react-native';
import { millions } from '../server/src/capView';
import type { RoomBoard, RoomPlayer } from '../server/src/room';
import { AccentScroll } from './AccentScroll';
import { roomBoard } from './api';
import { DOCK_SPACE } from './Dock';
import { useTheme } from './favorite';
import { mark } from './feedback';
import { Appear, Aurora, Confetti, Pop, PressScale, Reveal, SplitText } from './flair';
import { GameSwitch } from './GameSwitch';
import { HowToPlay } from './HowToPlay';
import { LevelPicker } from './LevelPicker';
import type { LevelId } from './levelScores';
import { isMilestone } from './quiz';
import { recordRoom, roomStars, useRoomScore } from './room';
import { RoomScoreboard } from './Scoreboard';
import { setSetting, useSettings } from './settings';
import { COLORS, CONTENT_WIDTH } from './theme';

const ABOUT: Record<LevelId, string> = {
  rookie: 'Two spots, six players, and a pay range for each.',
  pro: 'Three spots, eight players, and a rough price for each.',
  allstar: 'Three spots, ten players. Names and teams only.',
  hof: 'Four spots, twelve players, almost no room to spare.',
};

/** The pay ranges Rookie shows, by where each starts. */
const RANGES = [0, 5, 10, 15, 20, 30, 40, 50];

/** What is told about a player's pay before the board is signed. */
function hintFor(player: RoomPlayer, level: LevelId): string {
  const m = player.salary / 1_000_000;
  if (level === 'rookie') {
    const at = RANGES.filter((from) => m >= from).length - 1;
    if (at === 0) return `Under $${RANGES[1]}M`;
    return at === RANGES.length - 1 ? `$${RANGES[at]}M or more` : `$${RANGES[at]}M to $${RANGES[at + 1]}M`;
  }
  if (level === 'pro') return m >= 32 ? '$$$$' : m >= 18 ? '$$$' : m >= 8 ? '$$' : '$';
  return '';
}

export function RoomGame() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const dockRoom = DOCK_SPACE + Math.max(insets.bottom, 10);
  const { roomLevel: level } = useSettings();
  const { streak } = useRoomScore(level);

  const [board, setBoard] = useState<RoomBoard | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  // Set once the board is signed: the stars it earned.
  const [stars, setStars] = useState<0 | 1 | 2 | 3 | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [cheers, setCheers] = useState(0);
  const [misses, setMisses] = useState(0);

  const next = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const fresh = await roomBoard(level);
      setBoard(fresh);
      setPicked([]);
      setStars(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }, [level]);

  useEffect(() => {
    void next();
  }, [next]);

  const signed = stars !== null;
  const full = board !== null && picked.length === board.spots;
  const spent = board ? board.players.filter((p) => picked.includes(p.id)).reduce((sum, p) => sum + p.salary, 0) : 0;

  const toggle = (id: string) => {
    if (!board || signed) return;
    // From the latest picks, not the ones this render saw: two quick taps must both count.
    setPicked((now) =>
      now.includes(id) ? now.filter((other) => other !== id) : now.length < board.spots ? [...now, id] : now,
    );
  };

  const sign = () => {
    if (!board || !full || signed) return;
    const earned = roomStars(spent, board.room, board.bestTotal);
    const run = recordRoom(level, earned);
    setStars(earned);
    if (earned >= 2) setCheers((n) => n + 1);
    else setMisses((n) => n + 1);
    mark(earned < 2 ? 'wrong' : earned === 3 || isMilestone(run) ? 'milestone' : 'right');
  };

  const bust = signed && board !== null && spent > board.room;
  const milestone = signed && stars! >= 2 && isMilestone(streak);
  const bestNames = board ? board.players.filter((p) => board.best.includes(p.id)).map((p) => p.name) : [];
  // Once signed, the board is in order of pay, so the answer can be read down it.
  const shown = board ? (signed ? [...board.players].sort((a, b) => b.salary - a.salary) : board.players) : [];

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <SplitText text="Cap Room" by="letter" style={styles.title} stagger={30} />
            <Text style={styles.subtitle}>Fill the spots. Spend the room. Don't go over.</Text>
          </View>
          <HowToPlay game="room" />
        </View>
        <GameSwitch />
        <LevelPicker level={level} onChange={(to) => setSetting('roomLevel', to)} about={ABOUT} />
        <RoomScoreboard level={level} />

        <AccentScroll contentContainerStyle={{ paddingBottom: dockRoom + 12 }}>
          {error ? (
            <View style={styles.card}>
              <Text style={styles.body}>{error}</Text>
              <TouchableOpacity style={styles.retry} onPress={next} accessibilityRole="button">
                <Text style={styles.retryText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : !board ? (
            <View style={styles.waiting}>
              <ActivityIndicator color={theme.accent} />
            </View>
          ) : (
            <Appear key={board.players.map((p) => p.id).join()}>
              <Reveal flip={cheers} shake={misses} strength={2} style={styles.card}>
                <View style={styles.budget} accessible accessibilityLabel={`${millions(board.room)} of cap room and ${board.spots} open spots.`}>
                  <View>
                    <Text style={styles.cardLabel}>CAP ROOM</Text>
                    <Text style={[styles.room, { color: theme.accent }]}>{millions(board.room)}</Text>
                  </View>
                  <View style={styles.spots}>
                    <Text style={styles.cardLabel}>OPEN SPOTS</Text>
                    <Pop trigger={picked.length}>
                      <Text style={styles.room}>
                        {signed ? board.spots : `${picked.length} of ${board.spots}`}
                      </Text>
                    </Pop>
                  </View>
                </View>

                <View style={styles.players} accessibilityLabel="Players on offer">
                  {shown.map((player) => {
                    const chosen = picked.includes(player.id);
                    const inBest = signed && board.best.includes(player.id);
                    const hint = hintFor(player, level);
                    return (
                      <TouchableOpacity
                        key={player.id}
                        style={[
                          styles.player,
                          chosen && { borderColor: theme.accent, backgroundColor: theme.accentSoft },
                          !signed && !chosen && full && styles.dim,
                        ]}
                        onPress={() => toggle(player.id)}
                        disabled={signed || (!chosen && full)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: chosen, disabled: signed }}
                        accessibilityLabel={
                          signed
                            ? `${player.name}, ${player.team}, ${millions(player.salary)}${chosen ? ', signed' : ''}${inBest ? ', in the best set' : ''}`
                            : `${player.name}, ${player.team}${hint ? `, ${hint}` : ''}`
                        }
                      >
                        <View style={[styles.box, chosen && { backgroundColor: theme.accent, borderColor: theme.accent }]}>
                          {chosen && <Check size={13} color={theme.onAccent} />}
                        </View>
                        <View style={styles.playerText}>
                          <Text style={styles.name} numberOfLines={1}>
                            {player.name}
                          </Text>
                          <Text style={styles.team} numberOfLines={1}>
                            {player.team}
                          </Text>
                        </View>
                        {signed ? (
                          <View style={styles.pay}>
                            <Text style={styles.salary}>{millions(player.salary)}</Text>
                            {inBest && <Text style={styles.bestTag}>BEST</Text>}
                          </View>
                        ) : hint ? (
                          <Text style={styles.hint}>{hint}</Text>
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {!signed ? (
                  <PressScale
                    style={[styles.next, { backgroundColor: theme.accent }, !full && { opacity: 0.45 }]}
                    onPress={sign}
                    disabled={!full}
                    accessibilityRole="button"
                    accessibilityLabel={full ? 'Sign them' : `Pick ${board.spots - picked.length} more`}
                  >
                    <Text style={[styles.nextText, { color: theme.onAccent }]}>
                      {full ? 'Sign them' : `Pick ${board.spots - picked.length} more`}
                    </Text>
                  </PressScale>
                ) : (
                  <>
                    {stars! >= 2 && (
                      <View>
                        <Confetti
                          trigger={cheers}
                          colors={[theme.accent, theme.second, '#ffffff', COLORS.success]}
                          count={milestone ? 100 : stars === 3 ? 70 : 30}
                        />
                      </View>
                    )}
                    <Pop trigger={board}>
                      <View style={[styles.verdict, stars! >= 2 ? styles.verdictRight : styles.verdictWrong]}>
                        {stars! >= 2 ? <CheckCircle2 size={20} color={COLORS.success} /> : <XCircle size={20} color={COLORS.danger} />}
                        <View style={styles.verdictText}>
                          <View style={styles.starRow} accessible accessibilityLabel={`${stars} of 3 stars`}>
                            {[1, 2, 3].map((n) => (
                              <Star key={n} size={17} color={n <= stars! ? COLORS.warning : '#4b4b55'} fill={n <= stars! ? COLORS.warning : 'none'} />
                            ))}
                            <Text style={styles.verdictTitle} accessibilityLiveRegion="polite">
                              {bust ? 'Bust' : stars === 3 ? 'The best there is' : stars === 2 ? 'Good use of the room' : 'Room left on the table'}
                            </Text>
                          </View>
                          <Text style={styles.body}>
                            {bust
                              ? `You spent ${millions(spent)}: ${millions(spent - board.room)} over the room.`
                              : `You spent ${millions(spent)} of ${millions(board.room)}, leaving ${millions(board.room - spent)}.`}
                          </Text>
                          {stars !== 3 && (
                            <Text style={styles.body}>
                              The best set was {bestNames.join(', ')}: {millions(board.bestTotal)}.
                            </Text>
                          )}
                          {milestone && (
                            <View style={styles.milestone}>
                              <Flame size={14} color={theme.accent} fill={theme.accent} />
                              <Text style={[styles.milestoneText, { color: theme.accent }]}>{streak} in a row</Text>
                            </View>
                          )}
                        </View>
                      </View>
                    </Pop>
                    <PressScale
                      style={[styles.next, { backgroundColor: theme.accent }, loading && { opacity: 0.6 }]}
                      onPress={next}
                      disabled={loading}
                      accessibilityRole="button"
                      accessibilityLabel="Next board"
                    >
                      <Text style={[styles.nextText, { color: theme.onAccent }]}>Next board</Text>
                      <ArrowRight size={18} color={theme.onAccent} />
                    </PressScale>
                  </>
                )}
              </Reveal>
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

  waiting: { paddingTop: 60, alignItems: 'center' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 16,
  },
  cardLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5, marginBottom: 2 },
  body: { fontSize: 14, color: COLORS.text, lineHeight: 20 },

  budget: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 14 },
  spots: { alignItems: 'flex-end' },
  room: { fontSize: 26, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },

  players: { gap: 8 },
  player: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 54,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: '#1b1b20',
  },
  dim: { opacity: 0.5 },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#4b4b55',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playerText: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  team: { fontSize: 12, color: COLORS.textMuted, marginTop: 1 },
  hint: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted, fontVariant: ['tabular-nums'] },
  pay: { alignItems: 'flex-end' },
  salary: { fontSize: 14, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  bestTag: { fontSize: 9, fontWeight: '800', color: COLORS.success, letterSpacing: 1, marginTop: 1 },

  verdict: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 14,
  },
  verdictRight: { backgroundColor: '#052e16', borderColor: '#166534' },
  verdictWrong: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  verdictText: { flex: 1, gap: 3 },
  starRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 3 },
  verdictTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginLeft: 6 },
  milestone: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  milestoneText: { fontSize: 13, fontWeight: '800' },

  next: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 999,
    marginTop: 14,
  },
  nextText: { fontSize: 15, fontWeight: '700' },
  retry: { alignSelf: 'flex-start', marginTop: 12, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: COLORS.cardBorder },
  retryText: { fontSize: 14, fontWeight: '600', color: COLORS.text },
});
