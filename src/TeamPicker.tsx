import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AccentScroll } from './AccentScroll';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Check, X } from 'lucide-react-native';
import { chooseTeam, closeTeamPicker, themeFor, useTeamPicker } from './favorite';
import { Appear, Aurora, PressScale, SplitText } from './flair';
import { TEAMS } from './teams';
import { COLORS, CONTENT_WIDTH } from './theme';

/** Full-screen choice of favourite team: shown on first use, and again when changing it. */
export function TeamPicker() {
  const { firstUse, teamId } = useTeamPicker();
  const current = themeFor(teamId);

  return (
    <SafeAreaView style={styles.safe}>
      <Aurora accent={current.accent} second={current.second} />
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <SplitText text={firstUse ? 'Pick your team' : 'Change your team'} style={styles.title} />
            <Text style={styles.subtitle}>
              Cap Court will wear its colors.{firstUse ? ' You can change it any time.' : ''}
            </Text>
          </View>
          {!firstUse && (
            <TouchableOpacity
              style={styles.close}
              onPress={closeTeamPicker}
              accessibilityRole="button"
              accessibilityLabel="Close without changing"
            >
              <X size={20} color={COLORS.text} />
            </TouchableOpacity>
          )}
        </View>

        <AccentScroll style={styles.scroll} contentContainerStyle={styles.grid}>
          {TEAMS.map((team, i) => {
            const selected = team.id === teamId;
            return (
              <Appear key={team.id} style={styles.cell} delay={Math.min(i, 12) * 25}>
                <PressScale
                  style={[styles.team, selected && { borderColor: team.accent }]}
                  onPress={() => chooseTeam(team.id)}
                  accessibilityRole="button"
                  accessibilityLabel={team.name}
                  accessibilityState={{ selected }}
                >
                  <View style={[styles.swatch, { backgroundColor: team.accent }]}>
                    <View style={[styles.swatchHalf, { backgroundColor: team.second }]} />
                  </View>
                  <Text style={styles.teamName} numberOfLines={2}>
                    {team.name}
                  </Text>
                  {selected && <Check size={16} color={team.accent} />}
                </PressScale>
              </Appear>
            );
          })}
        </AccentScroll>

        <TouchableOpacity
          style={styles.skip}
          onPress={() => chooseTeam(null)}
          accessibilityRole="button"
          accessibilityLabel={firstUse ? 'Skip and use the default colors' : 'Use the default colors'}
        >
          <Text style={styles.skipText}>{firstUse ? 'Skip for now' : 'Use the default colors'}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  container: { flex: 1, paddingHorizontal: 18, width: '100%', maxWidth: CONTENT_WIDTH, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingTop: 16, paddingBottom: 14, gap: 12 },
  headerText: { flex: 1 },
  title: { fontSize: 30, fontWeight: '700', color: COLORS.text, letterSpacing: -0.5 },
  subtitle: { fontSize: 14, color: COLORS.textMuted, marginTop: 4 },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },

  scroll: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, paddingBottom: 12 },
  cell: { width: '50%', padding: 5 },
  team: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 60,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  swatch: { width: 28, height: 28, borderRadius: 14, overflow: 'hidden', flexDirection: 'row' },
  swatchHalf: { width: 14, height: 28, marginLeft: 14 },
  teamName: { flex: 1, color: COLORS.text, fontSize: 14, fontWeight: '600', lineHeight: 18 },

  skip: { alignItems: 'center', paddingVertical: 16 },
  skipText: { color: COLORS.textMuted, fontSize: 15, fontWeight: '600' },
});
