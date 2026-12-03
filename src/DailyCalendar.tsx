/**
 * The calendar: by month, which days the daily challenge was solved, tried
 * or missed and which days the games were played, and, for any day tapped,
 * what the challenge was and how every game went.
 */
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowUpDown, Briefcase, ChevronLeft, Swords, UserSearch, ChevronRight, Flame, Gavel, Mic, Star, Trophy, Wallet, Wrench, X, Zap } from 'lucide-react-native';
import { starsFor, today, useDaily } from './daily';
import type { DayRecord } from './daily';
import { playedAny, useDays } from './days';
import { useTheme } from './favorite';
import { COLORS, CONTENT_WIDTH } from './theme';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const GOLD = '#f59e0b';

const pad = (n: number) => String(n).padStart(2, '0');
const dateOf = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;

type Status = 'solved' | 'tried' | 'seen' | 'none';
const statusOf = (record: DayRecord | undefined): Status =>
  !record ? 'none' : record.solvedIn !== null ? 'solved' : record.tries > 0 ? 'tried' : 'seen';

function Stars({ count, size = 14 }: { count: number; size?: number }) {
  return (
    <View style={styles.stars}>
      {[1, 2, 3].map((n) => (
        <Star key={n} size={size} color={n <= count ? GOLD : COLORS.cardBorder} fill={n <= count ? GOLD : 'none'} />
      ))}
    </View>
  );
}

export function DailyCalendar({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  const daily = useDaily();
  const tallies = useDays();
  const now = today();
  const [nowYear, nowMonth] = now.split('-').map(Number);

  // The month on show, and the day whose details are below it.
  const [month, setMonth] = useState({ year: nowYear, month: nowMonth - 1 });
  const [picked, setPicked] = useState(now);
  // Each time it opens, it opens on today.
  useEffect(() => {
    if (visible) {
      setMonth({ year: nowYear, month: nowMonth - 1 });
      setPicked(now);
    }
  }, [now, nowMonth, nowYear, visible]);

  const first = new Date(month.year, month.month, 1);
  const days = new Date(month.year, month.month + 1, 0).getDate();
  // Blank cells before the 1st, then the days, in rows of seven.
  const cells: (number | null)[] = [...Array<null>(first.getDay()).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);

  const step = (by: number) => {
    const next = new Date(month.year, month.month + by, 1);
    setMonth({ year: next.getFullYear(), month: next.getMonth() });
  };
  const atThisMonth = month.year === nowYear && month.month === nowMonth - 1;

  const inMonth = Object.entries(daily.history).filter(([date]) => date.startsWith(`${month.year}-${pad(month.month + 1)}-`));
  const solvedInMonth = inMonth.filter(([, record]) => record.solvedIn !== null).length;

  const record = daily.history[picked];
  const games = tallies[picked];
  // What the other games came to that day, a line for each one played.
  const count = (n: number, one: string, many = one) => `${n} ${n === 1 ? one : many}`;
  const gameLines = !games
    ? []
    : [
        games.legal + games.illegal > 0 && {
          Icon: Mic,
          name: 'Your trades',
          text: `${count(games.legal, 'legal')}, ${count(games.illegal, 'not legal')}`,
        },
        games.right + games.wrong > 0 && {
          Icon: Gavel,
          name: 'Guess the verdict',
          text: `${count(games.right, 'right')}, ${count(games.wrong, 'wrong')}`,
        },
        games.fixed + games.gaveUp > 0 && {
          Icon: Wrench,
          name: 'Fix the trade',
          text: `${count(games.fixed, 'fixed')}, ${count(games.gaveUp, 'given up')}`,
        },
        (games.blitzRight ?? 0) + (games.blitzWrong ?? 0) > 0 && {
          Icon: Zap,
          name: 'Blitz',
          text: `${count(games.blitzRight ?? 0, 'right')}, ${count(games.blitzWrong ?? 0, 'wrong')}`,
        },
        (games.whoRight ?? 0) + (games.whoWrong ?? 0) > 0 && {
          Icon: UserSearch,
          name: 'Who is it?',
          text: `${count(games.whoRight ?? 0, 'named')}, ${count(games.whoWrong ?? 0, 'given up')}`,
        },
        (games.challengeWon ?? 0) + (games.challengeLost ?? 0) + (games.challengeTied ?? 0) + (games.challengeSolo ?? 0) > 0 && {
          Icon: Swords,
          name: 'Challenges',
          text:
            (games.challengeWon ?? 0) + (games.challengeLost ?? 0) + (games.challengeTied ?? 0) > 0
              ? `${count(games.challengeWon ?? 0, 'won')}, ${count(games.challengeLost ?? 0, 'lost')}${
                  games.challengeTied ? `, ${count(games.challengeTied, 'tied')}` : ''
                }${games.challengeSolo ? ` · ${count(games.challengeSolo, 'started')}` : ''}`
              : count(games.challengeSolo ?? 0, 'started'),
        },
        (games.gmWon ?? 0) + (games.gmLost ?? 0) > 0 && {
          Icon: Briefcase,
          name: 'GM mode',
          text: `${count(games.gmWon ?? 0, 'done')}, ${count(games.gmLost ?? 0, 'lost')}`,
        },
        (games.roomStars ?? 0) + (games.roomBust ?? 0) > 0 && {
          Icon: Wallet,
          name: 'Cap Room',
          text: `${count(games.roomStars ?? 0, 'star', 'stars')}, ${count(games.roomBust ?? 0, 'bust', 'busts')}`,
        },
        (games.higherRight ?? 0) + (games.higherWrong ?? 0) > 0 && {
          Icon: ArrowUpDown,
          name: 'Higher or lower',
          text: `${count(games.higherRight ?? 0, 'right')}, ${count(games.higherWrong ?? 0, 'wrong')}`,
        },
      ].filter((line) => line !== false);
  const status = statusOf(record);
  const [py, pm, pd] = picked.split('-').map(Number);
  const pickedLabel = new Date(py, pm - 1, pd).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close the calendar">
        {/* Taps on the sheet itself don't close it. */}
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.top}>
            <Text style={styles.title}>Calendar</Text>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
              <X size={22} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={styles.totals}>
            <View style={styles.total}>
              <Flame size={15} color={theme.accent} fill={daily.streak > 0 ? theme.accent : 'none'} />
              <Text style={styles.totalNumber}>{daily.streak}</Text>
              <Text style={styles.totalLabel}>in a row</Text>
            </View>
            <View style={styles.total}>
              <Trophy size={14} color={COLORS.textMuted} />
              <Text style={styles.totalNumber}>{daily.bestStreak}</Text>
              <Text style={styles.totalLabel}>best</Text>
            </View>
            <View style={styles.total}>
              <Star size={14} color={GOLD} fill={GOLD} />
              <Text style={styles.totalNumber}>{daily.solved}</Text>
              <Text style={styles.totalLabel}>solved</Text>
            </View>
          </View>

          <View style={styles.monthRow}>
            <TouchableOpacity style={styles.arrow} onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel="Previous month">
              <ChevronLeft size={20} color={COLORS.text} />
            </TouchableOpacity>
            <View style={styles.monthText}>
              <Text style={styles.monthName}>{first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</Text>
              <Text style={styles.monthCount}>
                {solvedInMonth} solved{inMonth.length > solvedInMonth ? ` of ${inMonth.length} seen` : ''}
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.arrow, atThisMonth && styles.arrowOff]}
              onPress={() => step(1)}
              disabled={atThisMonth}
              accessibilityRole="button"
              accessibilityLabel="Next month"
            >
              <ChevronRight size={20} color={COLORS.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.week}>
            {WEEKDAYS.map((day, i) => (
              <Text key={i} style={styles.weekday}>
                {day}
              </Text>
            ))}
          </View>
          <View style={styles.grid}>
            {cells.map((day, i) => {
              if (day === null) return <View key={i} style={styles.cell} />;
              const date = dateOf(month.year, month.month, day);
              const dayStatus = statusOf(daily.history[date]);
              const played = playedAny(tallies[date]);
              const isToday = date === now;
              const future = date > now;
              const chosen = date === picked;
              return (
                <View key={i} style={styles.cell}>
                  <TouchableOpacity
                    style={[
                      styles.day,
                      dayStatus === 'solved' && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark },
                      dayStatus === 'tried' && styles.dayTried,
                      isToday && { borderColor: theme.accent },
                      chosen && styles.dayChosen,
                    ]}
                    onPress={() => setPicked(date)}
                    disabled={future}
                    accessibilityRole="button"
                    accessibilityState={{ selected: chosen }}
                    accessibilityLabel={`${first.toLocaleDateString('en-US', { month: 'long' })} ${day}: ${
                      future
                        ? 'not yet'
                        : dayStatus === 'solved'
                          ? 'daily challenge solved'
                          : dayStatus === 'tried'
                            ? 'daily challenge tried, not solved'
                            : 'daily challenge not played'
                    }${played ? ', games played' : ''}`}
                  >
                    <Text
                      style={[
                        styles.dayNumber,
                        dayStatus === 'solved' && { color: theme.accent },
                        (future || dayStatus === 'none') && !isToday && !played && styles.dayNumberDim,
                      ]}
                    >
                      {day}
                    </Text>
                    {dayStatus === 'solved' && (
                      <View style={styles.pips}>
                        {Array.from({ length: starsFor(daily.history[date].solvedIn!) }, (_, n) => (
                          <View key={n} style={styles.pip} />
                        ))}
                      </View>
                    )}
                    {dayStatus === 'tried' && <View style={[styles.pip, styles.pipTried]} />}
                    {played && <View style={styles.playedDot} />}
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>

          <View style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={[styles.legendSwatch, { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]} />
              <Text style={styles.legendText}>Solved (dots are stars)</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendSwatch, styles.dayTried]} />
              <Text style={styles.legendText}>Tried</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.legendDot} />
              <Text style={styles.legendText}>Games played</Text>
            </View>
          </View>

          <View style={styles.detail}>
            <Text style={styles.detailDate}>{pickedLabel.toUpperCase()}</Text>
            {record ? (
              <>
                <Text style={styles.detailGoal}>
                  Get <Text style={styles.strong}>{record.player}</Text> from the {record.from} to the{' '}
                  <Text style={styles.strong}>{record.to}</Text>.
                </Text>
                {status === 'solved' ? (
                  <View style={styles.detailResult}>
                    <Stars count={starsFor(record.solvedIn!)} />
                    <Text style={styles.detailText}>
                      Solved in {record.solvedIn} {record.solvedIn === 1 ? 'try' : 'tries'}.
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.detailText}>
                    {status === 'tried'
                      ? `Not solved. ${record.tries} ${record.tries === 1 ? 'try' : 'tries'}${picked === now ? ' so far' : ''}.`
                      : picked === now
                        ? 'Not tried yet. It is waiting on the Trade tab.'
                        : 'Seen, but not tried.'}
                  </Text>
                )}
              </>
            ) : (
              <Text style={styles.detailText}>
                {picked === now ? "Today's challenge hasn't loaded." : 'No challenge played that day.'}
              </Text>
            )}
            {gameLines.map(({ Icon, name, text }) => (
              <View key={name} style={styles.game}>
                <Icon size={13} color={COLORS.textMuted} />
                <Text style={styles.gameName}>{name}</Text>
                <Text style={styles.gameText}>{text}</Text>
              </View>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // In the middle of the screen, with a margin all round on a phone.
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 18 },
  sheet: {
    width: '100%',
    maxWidth: Math.min(CONTENT_WIDTH, 480),
    backgroundColor: COLORS.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  title: { fontSize: 20, fontWeight: '700', color: COLORS.text },

  totals: { flexDirection: 'row', gap: 18, marginBottom: 14 },
  total: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  totalNumber: { fontSize: 15, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  totalLabel: { fontSize: 12, color: COLORS.textMuted },

  monthRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  monthText: { flex: 1, alignItems: 'center' },
  monthName: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  monthCount: { fontSize: 12, color: COLORS.textMuted, marginTop: 1 },
  arrow: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowOff: { opacity: 0.3 },

  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 11, fontWeight: '700', color: COLORS.textMuted, paddingVertical: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  // A seventh of the row each; the day itself is a square inside.
  cell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 3 },
  day: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayTried: { backgroundColor: '#2a2208', borderColor: '#5c4a12' },
  dayChosen: { borderColor: COLORS.text, borderWidth: 2 },
  dayNumber: { fontSize: 14, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  dayNumberDim: { color: '#55555c', fontWeight: '500' },
  pips: { flexDirection: 'row', gap: 2, marginTop: 2 },
  pip: { width: 4, height: 4, borderRadius: 2, backgroundColor: GOLD },
  pipTried: { backgroundColor: '#a16207', marginTop: 2 },

  // In the corner, clear of the star dots under the number.
  playedDot: { position: 'absolute', top: 4, right: 4, width: 5, height: 5, borderRadius: 3, backgroundColor: COLORS.text },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 4, marginTop: 8 },
  legendDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: COLORS.text, marginHorizontal: 3 },
  game: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gameName: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  gameText: { flex: 1, fontSize: 13, color: COLORS.textMuted, textAlign: 'right', fontVariant: ['tabular-nums'] },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendSwatch: { width: 12, height: 12, borderRadius: 4, borderWidth: 1 },
  legendText: { fontSize: 11, color: COLORS.textMuted },

  detail: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.cardBorder, gap: 6, minHeight: 92 },
  detailDate: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.8 },
  detailGoal: { fontSize: 15, color: COLORS.text, lineHeight: 21 },
  strong: { fontWeight: '800' },
  detailResult: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  detailText: { fontSize: 13, color: COLORS.textMuted, lineHeight: 18 },
  stars: { flexDirection: 'row', gap: 2 },
});
