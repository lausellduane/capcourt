import React, { useEffect, useRef, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Copy, Download, Image as ImageIcon, Share2, X } from 'lucide-react-native';
import { renderCardImage } from './cardImage';
import type { CardImage } from './cardImage';
import type { Theme } from './favorite';
import { fillCapPictures, useSavedTrades } from './saved';
import type { SavedTrade } from './saved';
import { useSettings } from './settings';
import {
  canCopy,
  canShareImage,
  canShareWebImage,
  copyWebImage,
  downloadWebImage,
  copyText,
  hasShareSheet,
  openShareSheet,
  shareImage,
  shareImageTo,
  shareTargets,
  shareText,
  shareTo,
  shareWebImage,
  shareWebImageTo,
} from './share';
import { SHARE_CARD_WIDTH, ShareCard } from './TradeCards';
import { COLORS, CONTENT_WIDTH } from './theme';

interface Props {
  /** The trade being shared; null keeps the sheet closed. */
  trade: SavedTrade | null;
  theme: Theme;
  onClose: () => void;
}

/** A sheet from the bottom of the screen: where to share a saved trade. */
export function ShareSheet({ trade: opened, theme, onClose }: Props) {
  const insets = useSafeAreaInsets();
  // The copy in the saved list, which gains its cap picture if it was saved before those were kept.
  const saved = useSavedTrades();
  const trade = opened ? (saved.find((t) => t.id === opened.id) ?? opened) : opened;
  const { capOnShare } = useSettings();
  const needsCap = capOnShare && trade !== null && !trade.cap;
  useEffect(() => {
    if (needsCap) void fillCapPictures();
  }, [needsCap]);
  const [note, setNote] = useState<string>();
  useEffect(() => setNote(undefined), [trade]);
  const card = useRef<View>(null);
  const withImage = canShareImage();
  // The picture is made from the full-size card; it is only drawn smaller here.
  const PREVIEW = 0.5;
  // The card is as tall as its trade; the preview's frame follows once it is measured.
  const [cardHeight, setCardHeight] = useState(300);

  // In a browser the picture is drawn when the sheet opens, so it is ready the moment a button is pressed.
  const [webImage, setWebImage] = useState<CardImage | null>(null);
  useEffect(() => {
    let current = true;
    let made: CardImage | null = null;
    setWebImage(null);
    if (trade) {
      void renderCardImage(trade, capOnShare).then((image) => {
        made = image;
        if (current) setWebImage(image);
        else if (image) URL.revokeObjectURL(image.url);
      });
    }
    return () => {
      current = false;
      if (made) URL.revokeObjectURL(made.url);
    };
  }, [trade, capOnShare]);

  return (
    <Modal visible={trade !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close sharing" />
      {trade && (
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 14 }]}>
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">
              Share this trade
            </Text>
            <TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
              <X size={18} color={COLORS.text} />
            </TouchableOpacity>
          </View>

          {/* What will be posted, so there are no surprises. */}
          {withImage ? (
            <View
              style={[
                styles.imagePreview,
                { width: SHARE_CARD_WIDTH * PREVIEW, height: cardHeight * PREVIEW },
              ]}
            >
              <View style={{ transform: [{ scale: PREVIEW }], transformOrigin: 'top left' }}>
                <ShareCard ref={card} trade={trade} withCap={capOnShare} onHeight={setCardHeight} />
              </View>
            </View>
          ) : webImage ? (
            <Image
              source={{ uri: webImage.url }}
              style={[styles.imagePreview, { width: webImage.width * PREVIEW, height: webImage.height * PREVIEW }]}
              accessibilityLabel="The picture that will be shared"
            />
          ) : (
            <ScrollView style={styles.preview} contentContainerStyle={styles.previewContent}>
              <Text style={styles.previewText} selectable>
                {shareText(trade)}
              </Text>
            </ScrollView>
          )}

          <View style={styles.grid}>
            {shareTargets().map((target) => (
              <TouchableOpacity
                key={target.id}
                style={styles.target}
                onPress={async () =>
                  // Where a picture can be made, every network gets the picture; otherwise the text.
                  setNote(
                    withImage
                      ? await shareImageTo(target, card.current, trade)
                      : webImage
                        ? await shareWebImageTo(target, webImage)
                        : await shareTo(target, trade),
                  )
                }
                accessibilityRole="button"
                accessibilityLabel={`Share to ${target.name}`}
              >
                <View style={[styles.tile, { backgroundColor: target.color }]}>
                  <Text style={styles.mark}>{target.mark}</Text>
                </View>
                <Text style={styles.targetName} numberOfLines={1}>
                  {target.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {note ? <Text style={styles.note}>{note}</Text> : null}

          <View style={styles.actions}>
            {withImage && (
              <TouchableOpacity
                style={[styles.wide, styles.main, { backgroundColor: theme.accent }]}
                onPress={async () => setNote(await shareImage(card.current, trade))}
                accessibilityRole="button"
                accessibilityLabel="Share as a picture"
              >
                <ImageIcon size={17} color={theme.onAccent} />
                <Text numberOfLines={1} style={[styles.wideText, { color: theme.onAccent }]}>Share picture</Text>
              </TouchableOpacity>
            )}
            {webImage && canShareWebImage(webImage.blob) && (
              <TouchableOpacity
                style={[styles.wide, styles.main, { backgroundColor: theme.accent }]}
                onPress={() => shareWebImage(webImage.blob, trade)}
                accessibilityRole="button"
                accessibilityLabel="Share as a picture"
              >
                <ImageIcon size={17} color={theme.onAccent} />
                <Text numberOfLines={1} style={[styles.wideText, { color: theme.onAccent }]}>Share picture</Text>
              </TouchableOpacity>
            )}
            {webImage && (
              <TouchableOpacity
                style={[styles.wide, canShareWebImage(webImage.blob) ? styles.wideQuiet : [styles.main, { backgroundColor: theme.accent }]]}
                onPress={async () =>
                  setNote((await copyWebImage(webImage.blob)) ? 'Picture copied.' : "This browser couldn't copy the picture.")
                }
                accessibilityRole="button"
                accessibilityLabel="Copy the picture"
              >
                <Copy size={16} color={canShareWebImage(webImage.blob) ? COLORS.text : theme.onAccent} />
                <Text numberOfLines={1} style={[styles.wideText, { color: canShareWebImage(webImage.blob) ? COLORS.text : theme.onAccent }]}>
                  {canShareWebImage(webImage.blob) ? 'Copy image' : 'Copy picture'}
                </Text>
              </TouchableOpacity>
            )}
            {webImage && (
              <TouchableOpacity
                style={[styles.wide, styles.wideQuiet]}
                onPress={() => downloadWebImage(webImage.url)}
                accessibilityRole="button"
                accessibilityLabel="Download the picture"
              >
                <Download size={16} color={COLORS.text} />
                <Text numberOfLines={1} style={[styles.wideText, { color: COLORS.text }]}>Download</Text>
              </TouchableOpacity>
            )}
            {hasShareSheet() && !webImage && (
              <TouchableOpacity
                style={[styles.wide, withImage ? styles.wideQuiet : [styles.main, { backgroundColor: theme.accent }]]}
                onPress={() => openShareSheet(trade)}
                accessibilityRole="button"
                accessibilityLabel={withImage ? 'Share as text' : 'More apps'}
              >
                <Share2 size={16} color={withImage ? COLORS.text : theme.onAccent} />
                <Text numberOfLines={1} style={[styles.wideText, { color: withImage ? COLORS.text : theme.onAccent }]}>
                  {withImage ? 'Share text' : 'More apps'}
                </Text>
              </TouchableOpacity>
            )}
            {canCopy() && (
              <TouchableOpacity
                style={[styles.wide, styles.wideQuiet]}
                onPress={async () => setNote((await copyText(trade)) ? 'Text copied.' : "Couldn't copy the text.")}
                accessibilityRole="button"
                accessibilityLabel="Copy the text"
              >
                <Copy size={16} color={COLORS.text} />
                <Text numberOfLines={1} style={[styles.wideText, { color: COLORS.text }]}>Copy text</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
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

  preview: {
    maxHeight: 132,
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginBottom: 14,
  },
  previewContent: { padding: 12 },
  imagePreview: { alignSelf: 'center', overflow: 'hidden', borderRadius: 10, marginBottom: 14 },
  previewText: { color: COLORS.textMuted, fontSize: 13, lineHeight: 19 },

  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  target: { width: '20%', minWidth: 62, alignItems: 'center', paddingVertical: 8, gap: 6 },
  tile: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  mark: { color: '#fff', fontSize: 17, fontWeight: '800' },
  targetName: { color: COLORS.textMuted, fontSize: 11 },

  note: { color: COLORS.text, fontSize: 13, textAlign: 'center', marginTop: 8 },

  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  wide: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 46,
    paddingHorizontal: 4,
    borderRadius: 23,
  },
  // The one thing most people came to do: a row of its own, above the rest.
  main: { flexBasis: '100%', gap: 8 },
  wideQuiet: { backgroundColor: COLORS.bg, borderWidth: 1, borderColor: COLORS.cardBorder },
  wideText: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
});
