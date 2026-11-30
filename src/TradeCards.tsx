/**
 * Saved trades as collectible-style cards in a swipeable carousel. Each card
 * is split in the colours of the teams involved and shows the whole trade
 * and its actions, with a small verdict mark in the bottom corner.
 */
import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollViewOffset,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Polygon, Rect, Stop } from 'react-native-svg';
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Trash2,
  XCircle,
} from 'lucide-react-native';
import type { Theme } from './favorite';
import { PressScale } from './flair';
import type { SavedTrade } from './saved';
import { TEAMS } from './teams';
import { COLORS } from './theme';

const CARD_RATIO = 1.42;
const MAX_CARD_WIDTH = 330;
const SUCCESS = '#22c55e';
const DANGER = '#ef4444';

const colorOf = (teamId: string) => TEAMS.find((t) => t.id === teamId)?.accent ?? COLORS.textMuted;
const savedOn = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** The teams in a trade, in the order they first appear. */
const teamsIn = (trade: SavedTrade) => [...new Set(trade.trade.flatMap((leg) => [leg.from, leg.to]))];

/** Slanted bands, one per team, under a shade that keeps the text readable. */
function CardArt({ id, colors, width, height }: { id: string; colors: string[]; width: number; height: number }) {
  const n = Math.max(colors.length, 1);
  const slant = width * 0.14;
  // Where band k starts, at the top and at the bottom of the card.
  const top = (k: number) => (k === 0 ? 0 : k === n ? width : (k * width) / n + slant);
  const bottom = (k: number) => (k === 0 ? 0 : k === n ? width : (k * width) / n - slant);
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={`shade${id}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#000" stopOpacity={0.18} />
          <Stop offset="0.3" stopColor="#000" stopOpacity={0.62} />
          <Stop offset="1" stopColor="#000" stopOpacity={0.86} />
        </LinearGradient>
      </Defs>
      {colors.map((color, k) => (
        <Polygon
          key={k}
          points={`${top(k)},0 ${top(k + 1)},0 ${bottom(k + 1)},${height} ${bottom(k)},${height}`}
          fill={color}
        />
      ))}
      <Rect width={width} height={height} fill={`url(#shade${id})`} />
    </Svg>
  );
}

interface CardProps {
  trade: SavedTrade;
  index: number;
  width: number;
  height: number;
  page: number;
  /** Height of the carousel, so the card sits in the middle of it. */
  pageHeight: number;
  scrollX: SharedValue<number>;
  theme: Theme;
  onOpen: () => void;
  onRemove: () => void;
}

function TradeCard({ trade, index, width, height, page, pageHeight, scrollX, theme, onOpen, onRemove }: CardProps) {
  // Cards beside the current one sit back a little.
  const carousel = useAnimatedStyle(() => {
    const at = [(index - 1) * page, index * page, (index + 1) * page];
    return {
      opacity: interpolate(scrollX.value, at, [0.45, 1, 0.45], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(scrollX.value, at, [0.86, 1, 0.86], Extrapolation.CLAMP) }],
    };
  });

  const teams = teamsIn(trade);
  const verdict = trade.valid ? SUCCESS : DANGER;

  return (
    <View style={{ width: page, height: pageHeight, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[styles.card, { width, height }, carousel]}>
        <CardArt id={trade.id.replace(/[^a-zA-Z0-9]/g, '')} colors={teams.map(colorOf)} width={width} height={height} />
        <View style={styles.content}>
          <View
            style={styles.teamRow}
            accessible
            accessibilityRole="header"
            accessibilityLabel={`${teams.join(' and ')} trade, ${trade.valid ? 'legal' : 'not legal'}`}
          >
            {teams.map((team, i) => (
              <React.Fragment key={team}>
                {i > 0 && <ArrowLeftRight size={20} color="rgba(255,255,255,0.85)" />}
                <Text style={[styles.teamCode, teams.length > 2 && styles.teamCodeSmall]}>{team}</Text>
              </React.Fragment>
            ))}
          </View>

          {/* Every asset in the trade; a long one scrolls inside the card. */}
          <ScrollView style={styles.legs} contentContainerStyle={styles.legsContent} nestedScrollEnabled>
            {trade.trade.map((leg) => (
              <View key={`${leg.from}-${leg.to}`} style={styles.leg}>
                <View style={styles.legHeader}>
                  <View style={[styles.dot, { backgroundColor: colorOf(leg.from) }]} />
                  <Text style={styles.legTeam}>{leg.fromName}</Text>
                  <ArrowRight size={13} color="rgba(255,255,255,0.7)" />
                  <Text style={styles.legTeam}>{leg.toName}</Text>
                </View>
                {leg.assets.map((asset, i) => (
                  <View key={i} style={styles.assetRow}>
                    <Text style={styles.assetName} numberOfLines={1}>
                      {asset.label}
                    </Text>
                    {asset.detail ? <Text style={styles.assetDetail}>{asset.detail}</Text> : null}
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>

          <View style={styles.actions}>
            <View style={styles.footnote}>
              {/* The verdict from when it was saved; opening the trade checks it again. */}
              <View style={styles.verdict}>
                {trade.valid ? <CheckCircle2 size={13} color={verdict} /> : <XCircle size={13} color={verdict} />}
                <Text style={[styles.verdictText, { color: verdict }]}>{trade.valid ? 'Legal' : 'Not legal'}</Text>
              </View>
              <Text style={styles.savedOn}>Saved {savedOn(trade.savedAt)}</Text>
            </View>
            <View style={styles.buttons}>
              <TouchableOpacity
                style={styles.removeButton}
                onPress={onRemove}
                accessibilityRole="button"
                accessibilityLabel="Remove this saved trade"
              >
                <Trash2 size={18} color="rgba(255,255,255,0.8)" />
              </TouchableOpacity>
              <PressScale
                style={[styles.openButton, { backgroundColor: theme.accent }]}
                onPress={onOpen}
                accessibilityRole="button"
                accessibilityLabel="Open this trade"
              >
                <Text style={[styles.openText, { color: theme.onAccent }]}>Open</Text>
              </PressScale>
            </View>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

function Dot({ index, page, scrollX, color }: { index: number; page: number; scrollX: SharedValue<number>; color: string }) {
  const style = useAnimatedStyle(() => {
    const at = [(index - 1) * page, index * page, (index + 1) * page];
    return {
      width: interpolate(scrollX.value, at, [6, 20, 6], Extrapolation.CLAMP),
      opacity: interpolate(scrollX.value, at, [0.35, 1, 0.35], Extrapolation.CLAMP),
    };
  });
  return <Animated.View style={[styles.pageDot, { backgroundColor: color }, style]} />;
}

interface CarouselProps {
  trades: SavedTrade[];
  theme: Theme;
  onOpen: (trade: SavedTrade) => void;
  onRemove: (trade: SavedTrade) => void;
}

export function TradeCarousel({ trades, theme, onOpen, onRemove }: CarouselProps) {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollX = useScrollViewOffset(scrollRef);
  const [area, setArea] = useState({ width: 0, height: 0 });
  const position = useRef(0);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width !== area.width || height !== area.height) setArea({ width, height });
  };

  // As large as the space allows, keeping the card's proportions.
  const dotsRoom = 34;
  const room = Math.max(area.height - dotsRoom, 0);
  let cardWidth = Math.min(area.width - 56, MAX_CARD_WIDTH);
  let cardHeight = cardWidth * CARD_RATIO;
  if (cardHeight > room) {
    cardHeight = room;
    cardWidth = cardHeight / CARD_RATIO;
  }
  const ready = area.width > 0 && cardWidth > 80;

  const step = (by: number) => {
    const current = Math.round(scrollX.value / Math.max(area.width, 1));
    const next = Math.min(Math.max(current + by, 0), trades.length - 1);
    position.current = next;
    scrollRef.current?.scrollTo({ x: next * area.width, animated: true });
  };

  return (
    <View style={styles.carousel} onLayout={onLayout}>
      {ready && (
        <>
          <Animated.ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            style={{ height: room, flexGrow: 0 }}
          >
            {trades.map((trade, index) => (
              <TradeCard
                key={trade.id}
                trade={trade}
                index={index}
                width={cardWidth}
                height={cardHeight}
                page={area.width}
                pageHeight={room}
                scrollX={scrollX}
                theme={theme}
                onOpen={() => onOpen(trade)}
                onRemove={() => onRemove(trade)}
              />
            ))}
          </Animated.ScrollView>

          {/* A phone swipes; the arrows are for a mouse, and need room beside the card. */}
          {trades.length > 1 && area.width - cardWidth >= 120 && (
            <>
              <TouchableOpacity
                style={[styles.arrow, { left: 0, top: room / 2 - 20 }]}
                onPress={() => step(-1)}
                accessibilityRole="button"
                accessibilityLabel="Previous trade"
              >
                <ChevronLeft size={22} color={COLORS.text} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.arrow, { right: 0, top: room / 2 - 20 }]}
                onPress={() => step(1)}
                accessibilityRole="button"
                accessibilityLabel="Next trade"
              >
                <ChevronRight size={22} color={COLORS.text} />
              </TouchableOpacity>
            </>
          )}

          <View style={[styles.dots, { height: dotsRoom }]}>
            {trades.length > 1 &&
              trades.length <= 12 &&
              trades.map((trade, index) => (
                <Dot key={trade.id} index={index} page={area.width} scrollX={scrollX} color={theme.accent} />
              ))}
            {trades.length > 12 && <Text style={styles.count}>{trades.length} saved trades</Text>}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  carousel: { flex: 1 },
  card: {
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: COLORS.card,
  },
  content: { flex: 1, padding: 18 },
  teamRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 14 },
  teamCode: { color: '#fff', fontSize: 38, fontWeight: '800', letterSpacing: -1 },
  teamCodeSmall: { fontSize: 27 },
  legs: { flex: 1 },
  legsContent: { paddingBottom: 4 },
  leg: { marginBottom: 12 },
  legHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 5 },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)' },
  legTeam: { fontSize: 11, fontWeight: '700', color: 'rgba(255,255,255,0.75)', letterSpacing: 0.3 },
  assetRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 3 },
  assetName: { flex: 1, fontSize: 15, fontWeight: '700', color: '#fff' },
  assetDetail: { fontSize: 12, color: 'rgba(255,255,255,0.75)', fontVariant: ['tabular-nums'] },

  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.18)',
  },
  footnote: { gap: 3 },
  verdict: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verdictText: { fontSize: 12, fontWeight: '700' },
  savedOn: { color: 'rgba(255,255,255,0.65)', fontSize: 11 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  openButton: { borderRadius: 999, paddingHorizontal: 20, paddingVertical: 8 },
  openText: { fontSize: 14, fontWeight: '700' },
  removeButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },

  arrow: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(20,20,22,0.8)',
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  dots: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  pageDot: { height: 6, borderRadius: 3 },
  count: { color: COLORS.textMuted, fontSize: 12 },
});
