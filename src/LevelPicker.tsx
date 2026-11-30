import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Flame } from 'lucide-react-native';
import { LEVELS } from '../server/src/levels';
import type { LevelId } from '../server/src/levels';
import { useTheme } from './favorite';
import { COLORS } from './theme';

const HOT = '#ef4444';

interface Props {
  level: LevelId;
  onChange: (level: LevelId) => void;
  /** What each level means in this game, in a line. */
  about: Record<LevelId, string>;
  /** Set while a round is going on, when the level can't change under it. */
  disabled?: boolean;
}

/** The four difficulty buttons, with a line on what the chosen one means. */
export function LevelPicker({ level, onChange, about, disabled }: Props) {
  const theme = useTheme();
  const current = LEVELS.find((option) => option.id === level) ?? LEVELS[1];
  return (
    <>
      <View style={[styles.levels, disabled && styles.off]} accessibilityRole="radiogroup" accessibilityLabel="Difficulty">
        {LEVELS.map((option) => {
          const chosen = option.id === level;
          const hot = option.id === 'hof';
          return (
            <TouchableOpacity
              key={option.id}
              style={[
                styles.level,
                chosen && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark },
                hot && styles.levelHot,
                hot && chosen && styles.levelHotChosen,
              ]}
              onPress={() => onChange(option.id)}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityState={{ checked: chosen, disabled }}
              accessibilityLabel={`${option.name}. ${about[option.id]}`}
            >
              {hot && <Flame size={13} color={chosen ? '#fff' : HOT} fill={chosen ? '#fff' : 'none'} />}
              <Text
                style={[styles.levelText, chosen && { color: theme.accent }, hot && { color: chosen ? '#fff' : HOT }]}
                numberOfLines={1}
              >
                {option.short}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={styles.about}>
        {current.short === current.name ? '' : `${current.name}: `}
        {about[level]}
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  levels: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  off: { opacity: 0.5 },
  level: {
    flex: 1,
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  levelText: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  levelHot: { borderColor: '#7f1d1d', backgroundColor: '#1f0a0a' },
  levelHotChosen: { borderColor: HOT, backgroundColor: '#b91c1c' },
  about: { fontSize: 12, color: COLORS.textMuted, marginBottom: 10, minHeight: 16 },
});
