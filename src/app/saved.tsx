import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AccentScroll } from '../AccentScroll';
import { useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, GalleryHorizontal, List, Share2, Trash2 } from 'lucide-react-native';
import { fillCapPictures, openSaved, removeTrade, useSavedTrades } from '../saved';
import type { SavedTrade } from '../saved';
import { CapPicture } from '../CapPicture';
import { DOCK_SPACE } from '../Dock';
import { useTheme } from '../favorite';
import { Appear, Aurora, PressScale, SplitText } from '../flair';
import { COLORS, CONTENT_WIDTH } from '../theme';
import { useSettings } from '../settings';
import { ShareSheet } from '../ShareSheet';
import { TradeCarousel } from '../TradeCards';

const savedOn = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export default function SavedTradesScreen() {
  const trades = useSavedTrades();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  // Cards to flick through, or a plain list when there are many to scan.
  const [view, setView] = useState<'cards' | 'list'>('cards');
  const [sharing, setSharing] = useState<SavedTrade | null>(null);
  const dockRoom = DOCK_SPACE + Math.max(insets.bottom, 10);
  const { capOnSaved } = useSettings();

  // Trades saved before the cap picture existed get theirs the first time it is wanted.
  const missingCap = trades.some((t) => !t.cap);
  useEffect(() => {
    if (capOnSaved && missingCap) void fillCapPictures();
  }, [capOnSaved, missingCap]);

  const open = (trade: SavedTrade) => {
    openSaved(trade);
    router.navigate('/');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <SplitText text="Saved trades" by="letter" style={styles.title} stagger={30} />
            <Text style={styles.subtitle}>Kept on this device. Open one to check it again.</Text>
          </View>
          {trades.length > 0 && (
            <TouchableOpacity
              style={styles.iconButton}
              onPress={() => setView(view === 'cards' ? 'list' : 'cards')}
              accessibilityRole="button"
              accessibilityLabel={view === 'cards' ? 'Show as a list' : 'Show as cards'}
            >
              {view === 'cards' ? (
                <List size={20} color={COLORS.text} />
              ) : (
                <GalleryHorizontal size={20} color={COLORS.text} />
              )}
            </TouchableOpacity>
          )}
        </View>

        {view === 'cards' && trades.length > 0 ? (
          <View style={{ flex: 1, paddingBottom: dockRoom }}>
            <TradeCarousel trades={trades} theme={theme} showCap={capOnSaved} onOpen={open} onRemove={(t) => removeTrade(t.id)} onShare={setSharing} />
          </View>
        ) : (

        <AccentScroll style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingBottom: dockRoom + 12 }]}>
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

              {capOnSaved && saved.cap && (
                <CapPicture result={saved.cap} trade={saved.trade} title="CAP PICTURE WHEN SAVED" style={styles.cap} />
              )}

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
                  onPress={() => setSharing(saved)}
                  accessibilityRole="button"
                  accessibilityLabel="Share this trade"
                >
                  <Share2 size={16} color={COLORS.textMuted} />
                  <Text style={styles.removeText}>Share</Text>
                </TouchableOpacity>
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
        </AccentScroll>
        )}
      </View>
      <ShareSheet trade={sharing} theme={theme} onClose={() => setSharing(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  // Centred column on wide screens; full width on a phone.
  container: { flex: 1, paddingHorizontal: 18, width: '100%', maxWidth: CONTENT_WIDTH, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingTop: 18, paddingBottom: 14 },
  headerText: { flex: 1, minWidth: 0 },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginLeft: 12,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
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

  leg: { marginBottom: 12 },
  legHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  legTeam: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  assetRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  assetName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  assetDetail: { fontSize: 13, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },

  cap: { paddingTop: 12, paddingBottom: 12, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },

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
