/**
 * Sharing a solved daily challenge as a picture: a card with who went where,
 * the stars earned and the run of days, and never the trade that did it, so
 * it gives nothing away to someone who hasn't played yet.
 *
 * The card is drawn twice, as the trade card is: as a view the phone takes a
 * picture of, and on a canvas for a browser. If the look changes in one,
 * change it in the other.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Image, Modal, Platform, Pressable, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Polygon, Rect } from 'react-native-svg';
import { ArrowRight, Copy, Download, Flame, Image as ImageIcon, Share2, Star, X } from 'lucide-react-native';
import { starsFor } from './daily';
import type { DailyChallenge } from './daily';
import { useTheme } from './favorite';
import { INNER_C, LOGO_GOLD, LOGO_WHITE, Logo, OUTER_C } from './Logo';
import { canCopy, canShareWebImage, copyWebImage, downloadWebImage } from './share';
import { loadImageModules } from './shareImage';
import { colorOf } from './TradeCards';
import { COLORS, CONTENT_WIDTH } from './theme';

export interface DailyResult {
  challenge: DailyChallenge;
  /** How many tries it took. */
  tries: number;
  /** Days solved in a row, this one included. */
  streak: number;
}

export const shortDate = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const triesText = (tries: number) => `Solved in ${tries} ${tries === 1 ? 'try' : 'tries'}`;

/** The result in words, for where a picture can't go. */
export const resultText = ({ challenge, tries, streak }: DailyResult) =>
  [
    `Cap Court daily challenge, ${shortDate(challenge.date)}`,
    `Got ${challenge.player.name} to the ${challenge.to.name} legally in ${tries} ${tries === 1 ? 'try' : 'tries'}. ${'★'.repeat(starsFor(tries))}${'☆'.repeat(3 - starsFor(tries))}`,
    streak > 1 ? `${streak} days in a row.` : '',
  ]
    .filter(Boolean)
    .join('\n');

// ---- The card's measurements, shared by both drawings ----

const WIDTH = 330;
const ART = 92;
const PAD = 14;
const LEAN = WIDTH * 0.05;
const FOOTER = 46;
const DARK = '#101013';
const GOLD = '#f59e0b';
const SHADE = 'rgba(0,0,0,0.5)';
const SITE = 'capcourt.app';

// ---- As a view, for the phone to take a picture of ----

export const DailyCard = React.forwardRef<View, DailyResult & { onHeight?: (height: number) => void }>(function DailyCard(
  { challenge, tries, streak, onHeight },
  ref,
) {
  const mid = WIDTH / 2;
  return (
    // Not collapsable, so there is a real native view to take the picture of.
    <View ref={ref} collapsable={false} style={styles.card} onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}>
      <View style={styles.art}>
        <Svg width={WIDTH} height={ART} style={StyleSheet.absoluteFill}>
          <Polygon points={`0,0 ${mid + LEAN},0 ${mid - LEAN},${ART} 0,${ART}`} fill={colorOf(challenge.from.id)} />
          <Polygon points={`${mid + LEAN},0 ${WIDTH},0 ${WIDTH},${ART} ${mid - LEAN},${ART}`} fill={colorOf(challenge.to.id)} />
          <Rect x={0} y={0} width={WIDTH} height={ART} fill={SHADE} />
        </Svg>
        <View style={styles.side}>
          <Text style={styles.team}>{challenge.from.id}</Text>
          <Text style={styles.teamLabel}>FROM</Text>
        </View>
        <View style={styles.arrow}>
          <ArrowRight size={22} color="#fff" />
        </View>
        <View style={[styles.side, styles.sideRight]}>
          <Text style={styles.team}>{challenge.to.id}</Text>
          <Text style={styles.teamLabel}>TO</Text>
        </View>
      </View>

      <View style={styles.body}>
        <Text style={styles.kicker}>DAILY CHALLENGE · {shortDate(challenge.date).toUpperCase()}</Text>
        <Text style={styles.player} numberOfLines={1}>
          {challenge.player.name}
        </Text>
        <Text style={styles.goal} numberOfLines={1}>
          to the {challenge.to.name}, in a legal trade
        </Text>
        <View style={styles.resultRow}>
          {[1, 2, 3].map((n) => {
            const lit = n <= starsFor(tries);
            return <Star key={n} size={20} color={lit ? GOLD : '#3f3f46'} fill={lit ? GOLD : 'none'} />;
          })}
          <Text style={styles.tries}>{triesText(tries)}</Text>
        </View>
        {streak > 1 && (
          <View style={styles.streakRow}>
            <Flame size={14} color={GOLD} fill={GOLD} />
            <Text style={styles.streak}>{streak} days in a row</Text>
          </View>
        )}
      </View>

      <View style={styles.footer}>
        <Text style={styles.site}>{SITE}</Text>
        <View style={styles.brand}>
          <Logo size={20} />
          <Text style={styles.wordmark}>Cap Court</Text>
        </View>
      </View>
    </View>
  );
});

// ---- On a canvas, for a browser ----

export interface DailyImage {
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** Draws the card. Resolves null off the web or if the browser can't. */
export async function renderDailyImage({ challenge, tries, streak }: DailyResult): Promise<DailyImage | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const SCALE = 3;
  const bodyHeight = PAD + 14 + 6 + 26 + 2 + 18 + 12 + 22 + (streak > 1 ? 8 + 18 : 0) + PAD;
  const height = ART + bodyHeight + FOOTER;
  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  ctx.scale(SCALE, SCALE);
  const spaced = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  const text = (value: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left', spacing = 0) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    spaced.letterSpacing = `${spacing}px`;
    ctx.fillText(value, x, y);
  };

  ctx.fillStyle = DARK;
  ctx.fillRect(0, 0, WIDTH, height);

  // The two teams, split on a lean, under a shade so white reads on any colour.
  const mid = WIDTH / 2;
  const half = (points: [number, number][], color: string) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  half([[0, 0], [mid + LEAN, 0], [mid - LEAN, ART], [0, ART]], colorOf(challenge.from.id));
  half([[mid + LEAN, 0], [WIDTH, 0], [WIDTH, ART], [mid - LEAN, ART]], colorOf(challenge.to.id));
  ctx.fillStyle = SHADE;
  ctx.fillRect(0, 0, WIDTH, ART);
  text(challenge.from.id, PAD, 40, `800 34px ${FONT}`, '#fff', 'left', -1);
  text('FROM', PAD, 66, `700 10px ${FONT}`, 'rgba(255,255,255,0.7)', 'left', 1.2);
  text(challenge.to.id, WIDTH - PAD, 40, `800 34px ${FONT}`, '#fff', 'right', -1);
  text('TO', WIDTH - PAD, 66, `700 10px ${FONT}`, 'rgba(255,255,255,0.7)', 'right', 1.2);
  // The arrow between them.
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(mid - 8, ART / 2);
  ctx.lineTo(mid + 8, ART / 2);
  ctx.moveTo(mid + 2, ART / 2 - 6);
  ctx.lineTo(mid + 8, ART / 2);
  ctx.lineTo(mid + 2, ART / 2 + 6);
  ctx.stroke();

  let y = ART + PAD;
  text(`DAILY CHALLENGE · ${shortDate(challenge.date).toUpperCase()}`, PAD, y + 7, `700 10px ${FONT}`, 'rgba(255,255,255,0.6)', 'left', 1.2);
  y += 14 + 6;
  text(challenge.player.name, PAD, y + 13, `800 21px ${FONT}`, '#fff', 'left', -0.3);
  y += 26 + 2;
  text(`to the ${challenge.to.name}, in a legal trade`, PAD, y + 9, `400 13px ${FONT}`, 'rgba(255,255,255,0.75)');
  y += 18 + 12;
  const stars = starsFor(tries);
  for (let n = 0; n < 3; n++) text(n < stars ? '★' : '☆', PAD + n * 23, y + 11, `400 22px ${FONT}`, n < stars ? GOLD : '#52525b');
  text(triesText(tries), PAD + 3 * 23 + 6, y + 11, `700 14px ${FONT}`, '#fff');
  y += 22;
  if (streak > 1) {
    y += 8;
    text(`${streak} days in a row`, PAD, y + 9, `700 13px ${FONT}`, GOLD);
  }

  // Footer: where to play, and whose card this is.
  const centre = height - FOOTER / 2;
  text(SITE, PAD, centre, `600 12px ${FONT}`, 'rgba(255,255,255,0.6)');
  const name = 'Cap Court';
  text(name, WIDTH - PAD, centre, `800 15px ${FONT}`, '#fff', 'right', -0.3);
  const nameWidth = ctx.measureText(name).width;
  if (typeof Path2D !== 'undefined') {
    ctx.save();
    ctx.translate(WIDTH - PAD - nameWidth - 6 - 20, centre - 10);
    ctx.scale(20 / 120, 20 / 120);
    ctx.translate(-6.5, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = LOGO_WHITE;
    ctx.lineWidth = 15;
    ctx.stroke(new Path2D(OUTER_C));
    ctx.strokeStyle = LOGO_GOLD;
    ctx.lineWidth = 13;
    ctx.stroke(new Path2D(INNER_C));
    ctx.restore();
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return { blob, url: URL.createObjectURL(blob), width: WIDTH, height };
}

// ---- The sheet: the card, and the ways to send it ----

interface SheetProps {
  /** The result to share, or null while the sheet is closed. */
  result: DailyResult | null;
  onClose: () => void;
}

const fileOf = (blob: Blob) => new File([blob], 'capcourt-daily.png', { type: 'image/png' });

export function DailyShareSheet({ result, onClose }: SheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const card = useRef<View>(null);
  const [note, setNote] = useState('');
  const modules = loadImageModules();

  // In a browser the picture is drawn when the sheet opens, so it is ready the moment a button is pressed.
  const [webImage, setWebImage] = useState<DailyImage | null>(null);
  useEffect(() => {
    let current = true;
    let made: DailyImage | null = null;
    setWebImage(null);
    setNote('');
    if (result) {
      void renderDailyImage(result).then((image) => {
        made = image;
        if (current) setWebImage(image);
        else if (image) URL.revokeObjectURL(image.url);
      });
    }
    return () => {
      current = false;
      if (made) URL.revokeObjectURL(made.url);
    };
  }, [result]);

  if (!result) return null;
  const words = resultText(result);
  const title = `Cap Court daily challenge, ${shortDate(result.challenge.date)}`;
  const webShare = webImage !== null && canShareWebImage(webImage.blob);

  const sharePicture = async () => {
    if (!modules || !card.current) return;
    try {
      const uri = await modules.captureRef(card.current, { format: 'png', quality: 1, result: 'tmpfile' });
      await modules.shareAsync(uri, { mimeType: 'image/png', dialogTitle: title });
    } catch {
      setNote("Couldn't make the picture. You can still share the text.");
    }
  };
  const shareWords = async () => {
    try {
      await Share.share({ message: words, title });
    } catch {
      // Closing the share menu without choosing is not an error.
    }
  };
  const shareWebPicture = async () => {
    if (!webImage) return;
    try {
      await navigator.share({ files: [fileOf(webImage.blob)], title });
    } catch {
      // Closing the menu without choosing is not an error worth reporting.
    }
  };
  const copyWords = async () => {
    try {
      await navigator.clipboard.writeText(words);
      setNote('Text copied.');
    } catch {
      setNote("Couldn't copy the text.");
    }
  };

  const main = (label: string, Icon: typeof Share2, onPress: () => void, hint: string) => (
    <TouchableOpacity
      style={[styles.action, styles.actionMain, { backgroundColor: theme.accent }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={hint}
    >
      <Icon size={17} color={theme.onAccent} />
      <Text numberOfLines={1} style={[styles.actionText, { color: theme.onAccent }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
  const quiet = (label: string, Icon: typeof Share2, onPress: () => void, hint: string) => (
    <TouchableOpacity style={[styles.action, styles.actionQuiet]} onPress={onPress} accessibilityRole="button" accessibilityLabel={hint}>
      <Icon size={16} color={COLORS.text} />
      <Text numberOfLines={1} style={[styles.actionText, { color: COLORS.text }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close sharing" />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">
            Share your result
          </Text>
          <TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
            <X size={18} color={COLORS.text} />
          </TouchableOpacity>
        </View>

        {/* What will be posted, so there are no surprises. It never shows the trade that solved it. */}
        {modules ? (
          <View style={styles.preview}>
            <DailyCard ref={card} {...result} />
          </View>
        ) : webImage ? (
          <Image
            source={{ uri: webImage.url }}
            style={[styles.preview, { width: webImage.width, height: webImage.height }]}
            accessibilityLabel="The picture that will be shared"
          />
        ) : (
          <Text style={styles.words}>{words}</Text>
        )}

        {note ? <Text style={styles.note}>{note}</Text> : null}

        <View style={styles.actions}>
          {modules ? (
            <>
              {main('Share picture', ImageIcon, sharePicture, 'Share as a picture')}
              {quiet('Share text', Share2, shareWords, 'Share as text')}
            </>
          ) : webImage ? (
            <>
              {webShare
                ? main('Share picture', ImageIcon, shareWebPicture, 'Share as a picture')
                : main(
                    'Copy picture',
                    Copy,
                    async () => setNote((await copyWebImage(webImage.blob)) ? 'Picture copied.' : "This browser couldn't copy the picture."),
                    'Copy the picture',
                  )}
              {webShare &&
                quiet(
                  'Copy image',
                  Copy,
                  async () => setNote((await copyWebImage(webImage.blob)) ? 'Picture copied.' : "This browser couldn't copy the picture."),
                  'Copy the picture',
                )}
              {quiet('Download', Download, () => downloadWebImage(webImage.url, 'capcourt-daily.png'), 'Download the picture')}
              {canCopy() && quiet('Copy text', Copy, copyWords, 'Copy the text')}
            </>
          ) : Platform.OS !== 'web' ? (
            main('Share text', Share2, shareWords, 'Share as text')
          ) : (
            canCopy() && main('Copy text', Copy, copyWords, 'Copy the text')
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: { width: WIDTH, backgroundColor: DARK, borderRadius: 16, overflow: 'hidden' },
  art: { height: ART, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: PAD },
  side: { justifyContent: 'center' },
  sideRight: { alignItems: 'flex-end' },
  team: { color: '#fff', fontSize: 34, fontWeight: '800', letterSpacing: -1, lineHeight: 38 },
  teamLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  arrow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },

  body: { padding: PAD },
  kicker: { color: 'rgba(255,255,255,0.6)', fontSize: 10, fontWeight: '700', letterSpacing: 1.2, marginBottom: 6 },
  player: { color: '#fff', fontSize: 21, fontWeight: '800', letterSpacing: -0.3, lineHeight: 26 },
  goal: { color: 'rgba(255,255,255,0.75)', fontSize: 13, lineHeight: 18, marginTop: 2 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 12 },
  tries: { color: '#fff', fontSize: 14, fontWeight: '700', marginLeft: 8 },
  streakRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 },
  streak: { color: GOLD, fontSize: 13, fontWeight: '700' },

  footer: {
    height: FOOTER,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: PAD,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  site: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '600' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  wordmark: { color: '#fff', fontSize: 15, fontWeight: '800', letterSpacing: -0.3 },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    width: '100%',
    maxWidth: CONTENT_WIDTH,
    alignSelf: 'center',
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: COLORS.cardBorder,
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  title: { color: COLORS.text, fontSize: 18, fontWeight: '700' },
  close: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  preview: { alignSelf: 'center', borderRadius: 16, overflow: 'hidden', maxWidth: '100%' },
  words: { color: COLORS.textMuted, fontSize: 14, lineHeight: 20 },
  note: { color: COLORS.text, fontSize: 13, textAlign: 'center', marginTop: 10 },

  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  action: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    paddingHorizontal: 6,
    borderRadius: 23,
  },
  // The one thing most people came to do: a row of its own, above the rest.
  actionMain: { flexBasis: '100%', gap: 8 },
  actionQuiet: { backgroundColor: COLORS.bg, borderWidth: 1, borderColor: COLORS.cardBorder },
  actionText: { fontSize: 13.5, fontWeight: '700', flexShrink: 1 },
});
