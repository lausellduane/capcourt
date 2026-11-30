import React from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight } from 'lucide-react-native';
import { DOCK_SPACE } from '../Dock';
import { openTeamPicker, useTheme } from '../favorite';
import { Aurora, SplitText } from '../flair';
import { setSetting, useSettings } from '../settings';
import { COLORS, CONTENT_WIDTH } from '../theme';

export default function SettingsScreen() {
  const theme = useTheme();
  const settings = useSettings();
  const insets = useSafeAreaInsets();
  const dockRoom = DOCK_SPACE + Math.max(insets.bottom, 10);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <View style={styles.container}>
        <View style={styles.header}>
          <SplitText text="Settings" by="letter" style={styles.title} stagger={30} />
          <Text style={styles.subtitle}>Kept on this device.</Text>
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: dockRoom + 12 }}>
          <Text style={styles.group}>SAVED TRADES</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.label} nativeID="cap-on-saved">
                  Cap picture on saved trades
                </Text>
                <Text style={styles.hint}>
                  Each team's payroll against the cap, tax and aprons, as it stood when the trade was saved.
                </Text>
              </View>
              <Switch
                value={settings.capOnSaved}
                onValueChange={(on) => setSetting('capOnSaved', on)}
                trackColor={{ false: COLORS.cardBorder, true: theme.accentDark }}
                thumbColor={settings.capOnSaved ? theme.accent : COLORS.textMuted}
                accessibilityLabel="Cap picture on saved trades"
                aria-labelledby="cap-on-saved"
              />
            </View>
          </View>

          <Text style={styles.group}>LOOK</Text>
          <View style={styles.card}>
            <TouchableOpacity style={styles.row} onPress={openTeamPicker} accessibilityRole="button">
              <View style={styles.rowText}>
                <Text style={styles.label}>Favorite team</Text>
                <Text style={styles.hint}>{theme.team ? theme.team.name : 'None: the default colors'}</Text>
              </View>
              <ChevronRight size={20} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>
        </ScrollView>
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

  group: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5, marginTop: 10, marginBottom: 8 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginBottom: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
  rowText: { flex: 1, minWidth: 0 },
  label: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  hint: { fontSize: 13, color: COLORS.textMuted, lineHeight: 18, marginTop: 3 },
});
