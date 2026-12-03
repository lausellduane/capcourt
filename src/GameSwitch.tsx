import React, { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowUpDown, Briefcase, Gavel, Swords, UserSearch, Wallet, Wrench, Zap } from 'lucide-react-native';
import { CareerBar } from './CareerBar';
import { useTheme } from './favorite';
import { setSetting, useSettings } from './settings';
import type { Settings } from './settings';
import { COLORS } from './theme';

// The short name keeps the row compact; the title above the tabs gives the full one.
export const GAMES: { id: Settings['game']; name: string; short: string; Icon: typeof Gavel }[] = [
  { id: 'guess', name: 'Guess the verdict', short: 'Verdict', Icon: Gavel },
  { id: 'blitz', name: 'Blitz', short: 'Blitz', Icon: Zap },
  { id: 'fix', name: 'Fix the trade', short: 'Fix', Icon: Wrench },
  { id: 'who', name: 'Who is it?', short: 'Who is it?', Icon: UserSearch },
  { id: 'higher', name: 'Higher or lower', short: 'Hi-Lo', Icon: ArrowUpDown },
  { id: 'room', name: 'Cap Room', short: 'Cap Room', Icon: Wallet },
  { id: 'gm', name: 'GM mode', short: 'GM mode', Icon: Briefcase },
  { id: 'challenge', name: 'Challenge a friend', short: 'Challenge', Icon: Swords },
];

/**
 * The games on the Play tab, in a row that scrolls sideways when they don't
 * all fit. The one chosen is remembered, and is brought into view.
 */
export function GameSwitch() {
  const theme = useTheme();
  const stored = useSettings().game;
  // A game remembered from an earlier version that is no longer here falls back to the first.
  const game = GAMES.some((option) => option.id === stored) ? stored : GAMES[0].id;
  const scroll = useRef<ScrollView>(null);
  // Where each tab starts, so the chosen one can be scrolled to.
  const starts = useRef<Record<string, number>>({});

  const show = (id: string, animated: boolean) => {
    const x = starts.current[id];
    if (x !== undefined) scroll.current?.scrollTo({ x: Math.max(0, x - 40), animated });
  };
  useEffect(() => show(game, true), [game]);

  return (
    <>
    <View style={styles.row}>
      <ScrollView
        ref={scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel="Game"
      >
        {GAMES.map(({ id, name, short, Icon }) => {
          const chosen = id === game;
          return (
            <TouchableOpacity
              key={id}
              style={[styles.game, chosen && { borderBottomColor: theme.accent }]}
              onPress={() => setSetting('game', id)}
              onLayout={(e) => {
                starts.current[id] = e.nativeEvent.layout.x;
                // Each game screen draws its own copy of the row, which starts at the left.
                if (chosen) show(id, false);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: chosen }}
              accessibilityLabel={name}
            >
              <Icon size={15} color={chosen ? theme.accent : COLORS.textMuted} />
              <Text style={[styles.name, chosen && { color: COLORS.text }]} numberOfLines={1}>
                {short}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
    {/* Every game earns towards the same career, so it is shown on all of them. */}
    <CareerBar />
    </>
  );
}

const styles = StyleSheet.create({
  row: { marginBottom: 10,borderBottomWidth: 1, borderBottomColor: COLORS.cardBorder },
  game: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  name: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
});
