/**
 * A scrolling area whose scroll thumb is in the team colour. In a browser the
 * page's own scrollbar is styled (see the layout); a phone's can't be, so
 * there it is hidden and one is drawn here: it shows while the list moves
 * and fades out a moment after, as a phone's own does.
 */
import React, { forwardRef } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewProps } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useTheme } from './favorite';

const THUMB_WIDTH = 4;
/**
 * The pages keep this much empty space either side of their content. The
 * scrolling area reaches out into it, so the scrollbar sits in that margin
 * beside the cards and not on top of their edge.
 */
const GUTTER = 18;
/** The width the layout gives a browser's scrollbar, which takes its room out of the content. */
export const WEB_SCROLLBAR = 10;
/** Marks these lists in the page, so the layout's stylesheet can find them. */
export const SCROLL_AREA_ID = 'accent-scroll';
const SHORTEST_THUMB = 36;
/** How long the thumb stays after the list stops moving. */
const LINGER_MS = 700;

export const AccentScroll = forwardRef<ScrollView, ScrollViewProps>(function AccentScroll(
  { style, contentContainerStyle, onScroll, onLayout, onContentSizeChange, children, ...rest },
  ref,
) {
  const theme = useTheme();
  const offset = useSharedValue(0);
  const frame = useSharedValue(0);
  const content = useSharedValue(0);
  const shown = useSharedValue(0);

  const thumb = useAnimatedStyle(() => {
    const scrollable = content.value - frame.value;
    // Nothing to show when everything fits.
    if (frame.value <= 0 || scrollable <= 1) return { opacity: 0, height: 0, transform: [{ translateY: 0 }] };
    const height = Math.max(SHORTEST_THUMB, (frame.value * frame.value) / content.value);
    const travelled = Math.min(1, Math.max(0, offset.value / scrollable));
    return { opacity: shown.value, height, transform: [{ translateY: travelled * (frame.value - height) }] };
  });

  if (Platform.OS === 'web') {
    return (
      <ScrollView
        ref={ref}
        testID={SCROLL_AREA_ID}
        style={[style, styles.reach]}
        contentContainerStyle={[styles.insetWeb, contentContainerStyle]}
        onScroll={onScroll}
        onLayout={onLayout}
        onContentSizeChange={onContentSizeChange}
        {...rest}
      >
        {children}
      </ScrollView>
    );
  }

  const moved = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.value = event.nativeEvent.contentOffset.y;
    shown.value = 1;
    shown.value = withDelay(LINGER_MS, withTiming(0, { duration: 350 }));
    onScroll?.(event);
  };

  return (
    // The list's own style (its size in the page) goes on the wrapper; the list fills it.
    <View style={[styles.wrap, style, styles.reach]}>
      <ScrollView
        ref={ref}
        style={styles.fill}
        contentContainerStyle={[styles.inset, contentContainerStyle]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={moved}
        onLayout={(event) => {
          frame.value = event.nativeEvent.layout.height;
          onLayout?.(event);
        }}
        onContentSizeChange={(width, height) => {
          content.value = height;
          onContentSizeChange?.(width, height);
        }}
        {...rest}
      >
        {children}
      </ScrollView>
      <Animated.View pointerEvents="none" style={[styles.thumb, { backgroundColor: theme.accent }, thumb]} />
    </View>
  );
});

const styles = StyleSheet.create({
  // What a ScrollView does by default: take the room there is.
  wrap: { flexGrow: 1, flexShrink: 1 },
  fill: { flex: 1 },
  reach: { marginHorizontal: -GUTTER },
  inset: { paddingHorizontal: GUTTER },
  // The browser's scrollbar already fills part of the right-hand margin; its room is always kept, so the cards line up with the header whether or not there is anything to scroll.
  insetWeb: { paddingLeft: GUTTER, paddingRight: GUTTER - WEB_SCROLLBAR },
  thumb: { position: 'absolute', top: 0, right: (GUTTER - THUMB_WIDTH) / 2, width: THUMB_WIDTH, borderRadius: THUMB_WIDTH / 2 },
});
