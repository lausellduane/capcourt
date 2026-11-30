import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, CheckCircle2, Trash2, XCircle } from 'lucide-react-native';
import { openSaved, removeTrade, useSavedTrades } from '../saved';
import type { SavedTrade } from '../saved';
import { DOCK_SPACE } from '../Dock';
import { useTheme } from '../favorite';
import { Appear, Aurora, PressScale, SplitText } from '../flair';
import { COLORS, CONTENT_WIDTH } from '../theme';

const savedOn = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export default function SavedTradesScreen() {
  const trades = useSavedTrades();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const open = (trade: SavedTrade) => {
    openSaved(trade);
    router.navigate('/');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <View style={styles.container}>
        <View style={styles.header}>
          <SplitText text="Saved trades" by="letter" style={styles.title} stagger={30} />
          <Text style={styles.subtitle}>Kept on this device. Open one to check it again.</Text>
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingBottom: DOCK_SPACE + Math.max(insets.bottom, 10) + 12 }]}>
          {trades.length === 0 && (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No saved trades yet</Text>
              <Text style={styles.emptyText}>Tap the bookmark on a trade to keep it here.</Text>
            </View>
          )}

          {trades.map((saved, i) => (
            <Appear key={saved.id} style={styles.card} delay={Math.min(i, 6) * 70}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardLabel}>SAVED {savedOn(saved.savedAt).toUpperCase()}</Text>
                <View style={[styles.pill, saved.valid ? styles.pillValid : styles.pillInvalid]}>
                  {saved.valid ? <CheckCircle2 size={14} color="#fff" /> : <XCircle size={14} color="#fff" />}
                  <Text style={styles.pillText}>{saved.valid ? 'LEGAL' : 'NOT LEGAL'}</Text>
                </View>
              </View>

              {saved.trade.map((leg) => (
                <View key={`${leg.from}-${leg.to}`} style={styles.leg}>
                  <View style={styles.legHeader}>
                    <Text style={styles.legTeam}>{leg.fromName}</Text>
                    <ArrowRight size={15} color={theme.accent} />
                    <Text style={styles.legTeam}>{leg.toName}</Text>
                  </View>
                  {leg.assets.map((asset, i) => (
                    <View key={i} style={styles.assetRow}>
                      <Text style={styles.assetName}>{asset.label}</Text>
                      {asset.detail ? <Text style={styles.assetDetail}>{asset.detail}</Text> : null}
                    </View>
                  ))}
                </View>
              ))}

              <View style={styles.actions}>
                <PressScale
                  style={[styles.openButton, { backgroundColor: theme.accent }]}
                  onPress={() => open(saved)}
                  accessibilityRole="button"
                  accessibilityLabel="Open this trade"
                >
                  <Text style={[styles.openText, { color: theme.onAccent }]}>Open</Text>
                </PressScale>
                <TouchableOpacity
                  style={styles.removeButton}
                  onPress={() => removeTrade(saved.id)}
                  accessibilityRole="button"
                  accessibilityLabel="Remove this saved trade"
                >
                  <Trash2 size={16} color={COLORS.textMuted} />
                  <Text style={styles.removeText}>Remove</Text>
                </TouchableOpacity>
              </View>
            </Appear>
          ))}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  // Centred column on wide screens; full width on a phone.
  container: { flex: 1, paddingHorizontal: 18, width: '100%', maxWidth: CONTENT_WIDTH, alignSelf: 'center' },
  header: { paddingTop: 18, paddingBottom: 14 },
  title: { fontSize: 30, fontWeight: '700', color: COLORS.text, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },

  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 20 },

  empty: { alignItems: 'center', paddingTop: 70, gap: 8 },
  emptyTitle: { fontSize: 20, fontWeight: '700', color: COLORS.text },
  emptyText: { fontSize: 15, color: COLORS.textMuted, textAlign: 'center' },

  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 16,
    marginBottom: 12,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  cardLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillValid: { backgroundColor: '#052e16', borderColor: '#166534' },
  pillInvalid: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  pillText: { fontSize: 11, fontWeight: '700', color: '#fff', letterSpacing: 0.5 },

  leg: { marginBottom: 12 },
  legHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  legTeam: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  assetRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  assetName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  assetDetail: { fontSize: 13, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },

  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.cardBorder,
  },
  openButton: { backgroundColor: COLORS.heat, borderRadius: 999, paddingHorizontal: 22, paddingVertical: 9 },
  openText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  removeButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 9 },
  removeText: { color: COLORS.textMuted, fontSize: 14 },
});
