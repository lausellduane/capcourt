import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowUpDown, Gavel, Wrench, Zap } from 'lucide-react-native';
import { useTheme } from './favorite';
import { setSetting, useSettings } from './settings';
import type { Settings } from './settings';
import { COLORS } from './theme';

// The short name fits four across on a phone; the title above the tabs gives the full one.
const GAMES: { id: Settings['game']; name: string; short: string; Icon: typeof Gavel }[] = [
  { id: 'guess', name: 'Guess the verdict', short: 'Verdict', Icon: Gavel },
  { id: 'blitz', name: 'Blitz', short: 'Blitz', Icon: Zap },
  { id: 'fix', name: 'Fix the trade', short: 'Fix', Icon: Wrench },
  { id: 'higher', name: 'Higher or lower', short: 'Hi-Lo', Icon: ArrowUpDown },
];

/** The games on the Play tab, side by side; the one chosen is remembered. */
export function GameSwitch() {
  const theme = useTheme();
  const { game } = useSettings();
  return (
    <View style={styles.row} accessibilityRole="tablist" accessibilityLabel="Game">
      {GAMES.map(({ id, name, short, Icon }) => {
        const chosen = id === game;
        return (
          <TouchableOpacity
            key={id}
            style={[styles.game, chosen && { borderBottomColor: theme.accent }]}
            onPress={() => setSetting('game', id)}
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
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginBottom: 12, borderBottomWidth: 1, borderBottomColor: COLORS.cardBorder },
  game: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    minHeight: 44,
    // Sits over the row's own line, so the chosen game's underline replaces it.
    marginBottom: -1,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  name: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
});
