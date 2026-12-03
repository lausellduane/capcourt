import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CheckCircle2, Flame, Lightbulb, Trophy, XCircle } from 'lucide-react-native';
import { useTheme } from './favorite';
import { Pop } from './flair';
import type { LevelId } from '../server/src/levels';
import { useFixScore } from './fix';
import { useGmScore } from './gm';
import { useRoomScore } from './room';
import { useWhoScore } from './who';
import { useHigherScore } from './higher';
import { useQuizScore } from './quiz';
import { useStats } from './stats';
import { COLORS } from './theme';

interface StripProps {
  streak: number;
  best: number;
  good: number;
  bad: number;
  /** What the good ones are called, as in "60% legal". */
  goodWord: string;
  /** Read out in place of the numbers. */
  spoken: string;
  /** Hints used, where the game has them. */
  hints?: number;
}

/** A row of score: the current streak, the best one, and the totals. */
function ScoreStrip({ streak, best, good, bad, goodWord, spoken, hints }: StripProps) {
  const theme = useTheme();
  const hot = streak > 0;
  const total = good + bad;
  return (
    <View style={styles.board} accessible accessibilityLabel={spoken}>
      {/* The streak jumps each time it changes. */}
      <Pop trigger={streak}>
        <View style={[styles.streak, hot && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]}>
          <Flame size={15} color={hot ? theme.accent : COLORS.textMuted} fill={hot ? theme.accent : 'none'} />
          <Text style={[styles.streakNumber, hot && { color: theme.accent }]}>{streak}</Text>
          <Text style={styles.label}>streak</Text>
        </View>
      </Pop>

      <View style={styles.item}>
        <Trophy size={14} color={COLORS.textMuted} />
        <Text style={styles.number}>{best}</Text>
        <Text style={styles.label}>best</Text>
      </View>

      {hints !== undefined && (
        <View style={styles.item}>
          <Lightbulb size={14} color={COLORS.warning} />
          <Text style={styles.number}>{hints}</Text>
          <Text style={styles.label}>{hints === 1 ? 'hint' : 'hints'}</Text>
        </View>
      )}

      <View style={styles.spacer} />

      <View style={styles.item}>
        <CheckCircle2 size={14} color={COLORS.success} />
        <Text style={styles.number}>{good}</Text>
      </View>
      <View style={styles.item}>
        <XCircle size={14} color={COLORS.danger} />
        <Text style={styles.number}>{bad}</Text>
      </View>
      {total > 0 && (
        <Text style={styles.label}>
          {Math.round((good / total) * 100)}% {goodWord}
        </Text>
      )}
    </View>
  );
}

/** The score for trades the user proposes: legal ones in a row, and the totals. */
export function Scoreboard() {
  const stats = useStats();
  return (
    <ScoreStrip
      streak={stats.streak}
      best={stats.best}
      good={stats.legal}
      bad={stats.illegal}
      goodWord="legal"
      spoken={`Streak ${stats.streak} legal in a row. Best ${stats.best}. ${stats.legal} legal and ${stats.illegal} not legal so far.`}
    />
  );
}

/** The score in the guessing game: right calls in a row, and the totals. */
export function QuizScoreboard({ level }: { level: LevelId }) {
  const score = useQuizScore(level);
  return (
    <ScoreStrip
      streak={score.streak}
      best={score.best}
      good={score.right}
      bad={score.wrong}
      goodWord="right"
      hints={score.hints}
      spoken={`Streak ${score.streak} right in a row. Best ${score.best}. ${score.right} right and ${score.wrong} wrong so far. ${score.hints} hints used.`}
    />
  );
}

/** The score in the fixing game: trades fixed in a row, and the totals. */
export function FixScoreboard({ level }: { level: LevelId }) {
  const score = useFixScore(level);
  return (
    <ScoreStrip
      streak={score.streak}
      best={score.best}
      good={score.fixed}
      bad={score.gaveUp}
      goodWord="fixed"
      hints={score.peeks}
      spoken={`Streak ${score.streak} fixed in a row. Best ${score.best}. ${score.fixed} fixed and ${score.gaveUp} given up so far. Rosters shown ${score.peeks} times.`}
    />
  );
}

/** The score in the higher-or-lower game: the run going on, the best one, and the totals. */
export function HigherScoreboard({ level }: { level: LevelId }) {
  const score = useHigherScore(level);
  return (
    <ScoreStrip
      streak={score.streak}
      best={score.best}
      good={score.right}
      bad={score.wrong}
      goodWord="right"
      spoken={`Run of ${score.streak} right. Best ${score.best}. ${score.right} right and ${score.wrong} wrong so far.`}
    />
  );
}

/** The score in Who is it?: players named in a row, and the totals. */
export function WhoScoreboard({ level }: { level: LevelId }) {
  const score = useWhoScore(level);
  return (
    <ScoreStrip
      streak={score.streak}
      best={score.best}
      good={score.right}
      bad={score.wrong}
      goodWord="named"
      spoken={`Streak ${score.streak} named in a row. Best ${score.best}. ${score.right} named and ${score.wrong} given up so far. ${score.points} points.`}
    />
  );
}

/** The score in Cap Room: good boards in a row, and the totals. */
export function RoomScoreboard({ level }: { level: LevelId }) {
  const score = useRoomScore(level);
  return (
    <ScoreStrip
      streak={score.streak}
      best={score.best}
      good={score.good}
      bad={score.bad}
      goodWord="good"
      spoken={`Streak ${score.streak} good boards in a row. Best ${score.best}. ${score.good} good and ${score.bad} poor or busted so far. ${score.stars} stars.`}
    />
  );
}

/** The score in GM mode: missions done in a row, and the totals. */
export function GmScoreboard({ level }: { level: LevelId }) {
  const score = useGmScore(level);
  return (
    <ScoreStrip
      streak={score.streak}
      best={score.best}
      good={score.won}
      bad={score.lost}
      goodWord="done"
      hints={level === 'hof' ? undefined : score.hints}
      spoken={`Streak ${score.streak} missions in a row. Best ${score.best}. ${score.won} done and ${score.lost} lost so far.`}
    />
  );
}

const styles = StyleSheet.create({
  board: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingBottom: 12 },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  streakNumber: { fontSize: 15, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  item: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  number: { fontSize: 14, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  label: { fontSize: 12, color: COLORS.textMuted },
  spacer: { flex: 1 },
});
