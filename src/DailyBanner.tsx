/**
 * Today's challenge on the Trade tab: who to get to which team, how the
 * tries are going, and, once it is solved, the result to share.
 */
import React, { useState } from 'react';
import { Platform, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CalendarDays, CalendarRange, CheckCircle2, ChevronDown, ChevronUp, Flame, Lock, Share2, Star } from 'lucide-react-native';
import { ZONE_NAME, millions } from '../server/src/capView';
import { starsFor, useDaily } from './daily';
import type { DailyChallenge } from './daily';
import { DailyCalendar } from './DailyCalendar';
import { useTheme } from './favorite';
import { Confetti } from './flair';
import { COLORS } from './theme';

const shortDate = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const resultText = (challenge: DailyChallenge, tries: number, streak: number) =>
  [
    `TradeMic daily challenge, ${shortDate(challenge.date)}`,
    `Got ${challenge.player.name} to the ${challenge.to.name} legally in ${tries} ${tries === 1 ? 'try' : 'tries'}. ${'★'.repeat(starsFor(tries))}${'☆'.repeat(3 - starsFor(tries))}`,
    streak > 1 ? `${streak} days in a row.` : '',
  ]
    .filter(Boolean)
    .join('\n');

interface Props {
  /** Shown small, as one line, to leave room for the conversation. */
  compact: boolean;
}

export function DailyBanner({ compact }: Props) {
  const theme = useTheme();
  const daily = useDaily();
  const [open, setOpen] = useState<boolean | null>(null);
  const [note, setNote] = useState('');
  const [calendar, setCalendar] = useState(false);
  const { challenge } = daily;
  if (!challenge) return null;

  // Open by default until there is a conversation to make room for; a tap overrides either way.
  const expanded = open ?? !compact;
  const solved = daily.solvedIn !== null;

  const share = async () => {
    const message = resultText(challenge, daily.solvedIn ?? daily.tries, daily.streak);
    try {
      if (Platform.OS !== 'web') {
        await Share.share({ message });
      } else if (typeof navigator.share === 'function') {
        await navigator.share({ text: message });
      } else {
        await navigator.clipboard.writeText(message);
        setNote('Copied. Paste it anywhere.');
      }
    } catch {
      // Closing the share menu without choosing is not an error.
    }
  };

  return (
    <View style={[styles.banner, { borderColor: solved ? '#166534' : theme.accentDark }]}>
      <Confetti trigger={daily.cheers} colors={[theme.accent, theme.second, '#ffffff', COLORS.success]} count={90} />

      <View style={styles.headRow}>
      <TouchableOpacity
        style={styles.head}
        onPress={() => setOpen(!expanded)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`Daily challenge: get ${challenge.player.name} to the ${challenge.to.name}. ${
          solved ? `Solved in ${daily.solvedIn} tries.` : `${daily.tries} tries so far.`
        }`}
      >
        {solved ? <CheckCircle2 size={16} color={COLORS.success} /> : <CalendarDays size={16} color={theme.accent} />}
        <Text style={styles.label}>DAILY · {shortDate(challenge.date).toUpperCase()}</Text>
        {!expanded && (
          <Text style={styles.summary} numberOfLines={1}>
            {challenge.player.name} → {challenge.to.id}
          </Text>
        )}
        <View style={styles.spacer} />
        {daily.streak > 0 && (
          <View style={styles.streak}>
            <Flame size={13} color={theme.accent} fill={theme.accent} />
            <Text style={[styles.streakText, { color: theme.accent }]}>{daily.streak}</Text>
          </View>
        )}
        {!solved && daily.tries > 0 && (
          <Text style={styles.tries}>
            {daily.tries} {daily.tries === 1 ? 'try' : 'tries'}
          </Text>
        )}
        {expanded ? <ChevronUp size={16} color={COLORS.textMuted} /> : <ChevronDown size={16} color={COLORS.textMuted} />}
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.calendar}
        onPress={() => setCalendar(true)}
        accessibilityRole="button"
        accessibilityLabel="See past daily challenges"
        hitSlop={4}
      >
        <CalendarRange size={17} color={COLORS.text} />
      </TouchableOpacity>
      </View>
      <DailyCalendar visible={calendar} onClose={() => setCalendar(false)} />

      {expanded && (
        <View style={styles.body}>
          <Text style={styles.goal}>
            Get <Text style={styles.strong}>{challenge.player.name}</Text> ({millions(challenge.player.salary)}) from the{' '}
            {challenge.from.name} to the <Text style={styles.strong}>{challenge.to.name}</Text> in a legal trade.
          </Text>

          {solved ? (
            <View style={styles.result}>
              <View style={styles.stars}>
                {[1, 2, 3].map((n) => {
                  const lit = n <= starsFor(daily.solvedIn!);
                  return <Star key={n} size={18} color={lit ? '#f59e0b' : COLORS.cardBorder} fill={lit ? '#f59e0b' : 'none'} />;
                })}
              </View>
              <Text style={styles.resultText}>
                Solved in {daily.solvedIn} {daily.solvedIn === 1 ? 'try' : 'tries'}. A new one tomorrow.
              </Text>
              <TouchableOpacity
                style={[styles.share, { borderColor: theme.accentDark, backgroundColor: theme.accentSoft }]}
                onPress={share}
                accessibilityRole="button"
                accessibilityLabel="Share your result"
              >
                <Share2 size={14} color={theme.accent} />
                <Text style={[styles.shareText, { color: theme.accent }]}>Share</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {challenge.before.map((team) => (
                <View key={team.teamId} style={styles.team}>
                  <Text style={styles.teamLine}>
                    <Text style={styles.teamName}>{team.name}</Text> · {ZONE_NAME[team.zone]} · {team.standing}
                    {team.players !== undefined ? ` · ${team.players} players` : ''}
                  </Text>
                  {team.hardCap && (
                    <View style={styles.hardCap}>
                      <Lock size={11} color={COLORS.textMuted} />
                      <Text style={styles.teamLine}>
                        Hard-capped at the {team.hardCap.level} apron: {millions(team.hardCap.room)} of room
                      </Text>
                    </View>
                  )}
                </View>
              ))}
              <Text style={styles.how}>
                Say or type a trade that does it. Fewer tries, more stars. There {challenge.ways === 1 ? 'is' : 'are'} at
                least {challenge.ways} {challenge.ways === 1 ? 'way' : 'ways'}.
              </Text>
            </>
          )}
          {note ? <Text style={styles.how}>{note}</Text> : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderWidth: 1, borderRadius: 14, backgroundColor: COLORS.card, marginBottom: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center' },
  head: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 8, paddingVertical: 10, minHeight: 44 },
  calendar: {
    width: 36,
    height: 36,
    marginRight: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 11, fontWeight: '800', color: COLORS.text, letterSpacing: 1.2 },
  summary: { flexShrink: 1, fontSize: 13, color: COLORS.textMuted },
  spacer: { flex: 1 },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  streakText: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tries: { fontSize: 12, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },

  body: { paddingHorizontal: 12, paddingBottom: 12, gap: 8 },
  goal: { fontSize: 15, color: COLORS.text, lineHeight: 21 },
  strong: { fontWeight: '800' },
  team: { gap: 1 },
  teamLine: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17, flexShrink: 1 },
  teamName: { fontWeight: '700', color: COLORS.text },
  hardCap: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  how: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17 },

  result: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  stars: { flexDirection: 'row', gap: 2 },
  resultText: { flex: 1, minWidth: 140, fontSize: 13, color: COLORS.text },
  share: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  shareText: { fontSize: 13, fontWeight: '700' },
});
