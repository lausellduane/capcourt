/**
 * Saved trades as collectible-style cards in a swipeable carousel. A card is
 * divided between the teams in the trade, each part in that team's colour and
 * listing what the team receives. Two teams split the card in half; three to
 * five share a grid. The card is only as tall as the trade needs.
 */
import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import Svg, { Polygon } from 'react-native-svg';
import { CheckCircle2, ChevronLeft, ChevronRight, Share2, Trash2, XCircle } from 'lucide-react-native';
import { CapPicture } from './CapPicture';
import type { Theme } from './favorite';
import { PressScale } from './flair';
import { Logo } from './Logo';
import type { SavedTrade } from './saved';
import { TEAMS } from './teams';
import { COLORS } from './theme';

const MAX_CARD_WIDTH = 330;
export const SHARE_CARD_WIDTH = MAX_CARD_WIDTH;
const SUCCESS = '#22c55e';
const DANGER = '#ef4444';
/** How dark the shade over a team's colour is, so white text reads on any of them. */
const SHADE = 'rgba(0,0,0,0.5)';
/** How far the seam between two halves leans, as a share of the card's width. */
const LEAN = 0.05;

export const colorOf = (teamId: string) => TEAMS.find((t) => t.id === teamId)?.accent ?? COLORS.textMuted;
const savedOn = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

interface Incoming {
  label: string;
  detail?: string;
  from: string;
}

export interface TeamSide {
  id: string;
  name: string;
  /** Everything this team receives in the trade. */
  gets: Incoming[];
}

/**
 * A draft pick's name as a card has room for it. Half a card is too narrow for
 * "2031 second-round pick" on two lines, and it was cut off with an ellipsis.
 */
const onCard = (label: string) => label.replace(/\bfirst-round pick$/, '1st-round pick').replace(/\bsecond-round pick$/, '2nd-round pick');

/** The trade from each team's point of view, in the order the teams first appear. */
export function sidesOf(trade: SavedTrade): TeamSide[] {
  const sides = new Map<string, TeamSide>();
  const side = (id: string, name: string) => {
    let s = sides.get(id);
    if (!s) sides.set(id, (s = { id, name, gets: [] }));
    return s;
  };
  for (const leg of trade.trade) {
    side(leg.from, leg.fromName);
    const to = side(leg.to, leg.toName);
    for (const asset of leg.assets) to.gets.push({ ...asset, label: onCard(asset.label), from: leg.from });
  }
  return [...sides.values()];
}

/** One team's part of the card: its code, then what it receives. */
function TeamCell({ side, showFrom, align }: { side: TeamSide; showFrom: boolean; align?: 'left' | 'right' }) {
  const right = align === 'right';
  return (
    <View style={[styles.cell, right && styles.cellRight, align === 'left' && styles.cellInnerRight, right && styles.cellInnerLeft]}>
      <Text style={styles.teamCode}>{side.id}</Text>
      <Text style={styles.receives}>RECEIVES</Text>
      {side.gets.length === 0 && <Text style={styles.nothing}>Nothing back</Text>}
      {side.gets.map((asset, i) => (
        <View key={i} style={[styles.asset, right && styles.assetRight]}>
          <Text style={[styles.assetName, right && styles.textRight]} numberOfLines={2}>
            {asset.label}
          </Text>
          {(asset.detail || showFrom) && (
            <Text style={[styles.assetDetail, right && styles.textRight]}>
              {[asset.detail, showFrom ? `from ${asset.from}` : undefined].filter(Boolean).join(' · ')}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

/** Two teams: the card split in half along a leaning seam, one team's colour on each side. */
function Halves({ sides, width }: { sides: TeamSide[]; width: number }) {
  const [height, setHeight] = useState(0);
  const lean = width * LEAN;
  const mid = width / 2;
  return (
    <View onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {height > 0 && (
        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          <Polygon points={`0,0 ${mid + lean},0 ${mid - lean},${height} 0,${height}`} fill={colorOf(sides[0].id)} />
          <Polygon
            points={`${mid + lean},0 ${width},0 ${width},${height} ${mid - lean},${height}`}
            fill={colorOf(sides[1].id)}
          />
        </Svg>
      )}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: SHADE }]} />
      <View style={styles.halves}>
        {/* Each half keeps clear of the seam. */}
        <View style={{ width: mid, paddingRight: lean + 6 }}>
          <TeamCell side={sides[0]} showFrom={false} align="left" />
        </View>
        <View style={{ width: mid, paddingLeft: lean + 6 }}>
          <TeamCell side={sides[1]} showFrom={false} align="right" />
        </View>
      </View>
    </View>
  );
}

/** Three or more teams: a grid two across; an odd team out takes a full row. */
function Grid({ sides }: { sides: TeamSide[] }) {
  const rows: TeamSide[][] = [];
  for (let i = 0; i < sides.length; i += 2) rows.push(sides.slice(i, i + 2));
  return (
    <View style={styles.grid}>
      {rows.map((row, r) => (
        <View key={r} style={styles.gridRow}>
          {row.map((side) => (
            <View key={side.id} style={[styles.gridCell, { backgroundColor: colorOf(side.id) }]}>
              <View style={[StyleSheet.absoluteFill, { backgroundColor: SHADE }]} />
              <TeamCell side={side} showFrom />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** The coloured part of the card, for any number of teams. */
function TradeArt({ trade, width }: { trade: SavedTrade; width: number }) {
  const sides = sidesOf(trade);
  return sides.length === 2 ? <Halves sides={sides} width={width} /> : <Grid sides={sides} />;
}

function Verdict({ trade, long }: { trade: SavedTrade; long?: boolean }) {
  const color = trade.valid ? SUCCESS : DANGER;
  return (
    <View style={styles.verdict}>
      {trade.valid ? <CheckCircle2 size={13} color={color} /> : <XCircle size={13} color={color} />}
      <Text style={[styles.verdictText, { color }]}>
        {trade.valid ? (long ? 'Legal under the CBA' : 'Legal') : long ? 'Not legal under the CBA' : 'Not legal'}
      </Text>
    </View>
  );
}

interface CardProps {
  trade: SavedTrade;
  index: number;
  width: number;
  page: number;
  /** Height of the carousel: the card sits in the middle of it and never grows past it. */
  pageHeight: number;
  scrollX: SharedValue<number>;
  theme: Theme;
  /** Show each team's cap picture under the trade. */
  showCap: boolean;
  onOpen: () => void;
  onRemove: () => void;
  onShare: () => void;
}

const FOOTER_HEIGHT = 62;

function TradeCard({ trade, index, width, page, pageHeight, scrollX, theme, showCap, onOpen, onRemove, onShare }: CardProps) {
  // Cards beside the current one sit back a little.
  const carousel = useAnimatedStyle(() => {
    const at = [(index - 1) * page, index * page, (index + 1) * page];
    return {
      opacity: interpolate(scrollX.value, at, [0.45, 1, 0.45], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(scrollX.value, at, [0.86, 1, 0.86], Extrapolation.CLAMP) }],
    };
  });

  return (
    <View style={{ width: page, height: pageHeight, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[styles.card, { width }, carousel]}>
        {/* A very large trade scrolls inside the card instead of running off the screen. */}
        <ScrollView style={{ flexGrow: 0, maxHeight: Math.max(pageHeight - FOOTER_HEIGHT - 8, 120) }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
          <TradeArt trade={trade} width={width - 2} />
          {showCap && trade.cap && (
            <CapPicture result={trade.cap} trade={trade.trade} title="CAP PICTURE WHEN SAVED" style={styles.cap} />
          )}
        </ScrollView>
        <View style={styles.footer}>
          <View style={styles.footnote}>
            <Verdict trade={trade} />
            <Text style={styles.savedOn}>Saved {savedOn(trade.savedAt)}</Text>
          </View>
          <View style={styles.buttons}>
            <TouchableOpacity
              style={styles.iconButton}
              onPress={onShare}
              accessibilityRole="button"
              accessibilityLabel="Share this trade"
            >
              <Share2 size={18} color="rgba(255,255,255,0.8)" />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconButton}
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
      </Animated.View>
    </View>
  );
}

interface ShareCardProps {
  trade: SavedTrade;
  /** Add the cap picture under the trade, when the trade has one. */
  withCap?: boolean;
  /** Called with the card's height once it is laid out, for sizing a preview. */
  onHeight?: (height: number) => void;
}

/**
 * The card as it is shared as an image: the same face at its natural height,
 * with the app's name where the buttons would be. Pass a ref to capture it.
 */
export const ShareCard = React.forwardRef<View, ShareCardProps>(function ShareCard({ trade, withCap, onHeight }, ref) {
  return (
    // Not collapsable, so there is a real native view to take the picture of.
    <View
      ref={ref}
      collapsable={false}
      style={[styles.card, styles.shareCard, { width: SHARE_CARD_WIDTH }]}
      onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}
    >
      <TradeArt trade={trade} width={SHARE_CARD_WIDTH} />
      {withCap && trade.cap && (
        <CapPicture result={trade.cap} trade={trade.trade} title="CAP PICTURE WHEN SAVED" style={styles.cap} />
      )}
      <View style={styles.footer}>
        <Verdict trade={trade} long />
        {/* The mark and the name, so a card passed around says where it came from. */}
        <View style={styles.brand}>
          <Logo size={BRAND_MARK} />
          <Text style={styles.wordmark}>Cap Court</Text>
        </View>
      </View>
    </View>
  );
});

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
  showCap: boolean;
  onOpen: (trade: SavedTrade) => void;
  onRemove: (trade: SavedTrade) => void;
  onShare: (trade: SavedTrade) => void;
}

export function TradeCarousel({ trades, theme, showCap, onOpen, onRemove, onShare }: CarouselProps) {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  // The list appears only after its space is measured, so its position is
  // followed with a scroll handler, which doesn't depend on when it mounts.
  const scrollX = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollX.value = event.contentOffset.x;
  });
  const [area, setArea] = useState({ width: 0, height: 0 });
  const position = useRef(0);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width !== area.width || height !== area.height) setArea({ width, height });
  };

  const dotsRoom = 34;
  const room = Math.max(area.height - dotsRoom, 0);
  const cardWidth = Math.min(area.width - 36, MAX_CARD_WIDTH);
  const ready = area.width > 0 && cardWidth > 120 && room > 160;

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
            onScroll={onScroll}
            style={{ height: room, flexGrow: 0 }}
          >
            {trades.map((trade, index) => (
              <TradeCard
                key={trade.id}
                trade={trade}
                index={index}
                width={cardWidth}
                page={area.width}
                pageHeight={room}
                scrollX={scrollX}
                theme={theme}
                showCap={showCap}
                onOpen={() => onOpen(trade)}
                onRemove={() => onRemove(trade)}
                onShare={() => onShare(trade)}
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

/** The logo beside the name on a shared card, and the space between them. The web picture draws the same. */
export const BRAND_MARK = 20;
export const BRAND_GAP = 6;

const styles = StyleSheet.create({
  carousel: { flex: 1 },
  card: {
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: '#101013',
  },
  // Square corners: a picture with rounded ones shows black wedges in some apps.
  shareCard: { borderRadius: 0, borderWidth: 0 },

  halves: { flexDirection: 'row' },
  grid: { gap: 2, backgroundColor: '#101013' },
  gridRow: { flexDirection: 'row', gap: 2 },
  gridCell: { flex: 1 },

  cell: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 16 },
  cellRight: { alignItems: 'flex-end' },
  // In a half, the seam already keeps the text clear on the inner side.
  cellInnerRight: { paddingRight: 0 },
  cellInnerLeft: { paddingLeft: 0 },
  teamCode: { color: '#fff', fontSize: 34, fontWeight: '800', letterSpacing: -1, lineHeight: 38 },
  receives: { color: 'rgba(255,255,255,0.65)', fontSize: 10, fontWeight: '700', letterSpacing: 1.2, marginBottom: 8 },
  nothing: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontStyle: 'italic' },
  asset: { marginBottom: 8, alignSelf: 'stretch' },
  assetRight: { alignItems: 'flex-end' },
  assetName: { color: '#fff', fontSize: 15, fontWeight: '700', lineHeight: 19 },
  assetDetail: { color: 'rgba(255,255,255,0.75)', fontSize: 12, fontVariant: ['tabular-nums'], marginTop: 1 },
  textRight: { textAlign: 'right' },

  cap: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 6 },

  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: FOOTER_HEIGHT - 12,
    backgroundColor: '#101013',
  },
  footnote: { gap: 3, flexShrink: 1, minWidth: 0 },
  verdict: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verdictText: { fontSize: 12, fontWeight: '700' },
  savedOn: { color: 'rgba(255,255,255,0.65)', fontSize: 11 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: BRAND_GAP, flexShrink: 0 },
  wordmark: { color: '#fff', fontSize: 15, fontWeight: '800', letterSpacing: -0.3 },
  buttons: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
  iconButton: { width: 34, height: 38, alignItems: 'center', justifyContent: 'center' },
  openButton: { borderRadius: 999, paddingHorizontal: 15, paddingVertical: 8, marginLeft: 2 },
  openText: { fontSize: 14, fontWeight: '700' },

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
