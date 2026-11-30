/**
 * A floating dock for the tabs, in the spirit of the React Bits Dock (which
 * is web-only): items swell as the pointer nears them, and the current tab
 * is filled with the team colour. Built on Reanimated so it runs on the phone too, where a
 * press takes the place of the hover.
 */
import React, { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ComponentProps } from 'react';
import type { Tabs } from 'expo-router/js-tabs';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './favorite';
import { COLORS } from './theme';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const ITEM = 50;
const GAP = 14;
const PANEL_PADDING = 9;
/** How much an item grows right under the pointer, and how far that reaches. */
const MAGNIFY = 1.42;
const REACH = 130;
const NO_POINTER = -1;

/** Room the screens leave at the bottom so nothing sits under the dock. */
export const DOCK_SPACE = ITEM + PANEL_PADDING * 2 + 14;

/** True while the on-screen keyboard is up; the dock steps aside for it. */
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return visible;
}

interface ItemProps {
  index: number;
  label: string;
  active: boolean;
  accent: string;
  /** Fill and outline of the current tab's tile. */
  fill: string;
  outline: string;
  pointerX: SharedValue<number>;
  icon: (color: string) => React.ReactNode;
  onPress: () => void;
}

function DockItem({ index, label, active, accent, fill, outline, pointerX, icon, onPress }: ItemProps) {
  const [hovered, setHovered] = useState(false);
  const pressed = useSharedValue(0);
  // The item's centre, measured from the left edge of the panel.
  const center = PANEL_PADDING + index * (ITEM + GAP) + ITEM / 2;

  const scale = useDerivedValue(() => {
    const resting = 1;
    const near =
      pointerX.value === NO_POINTER
        ? resting
        : Math.max(resting, interpolate(Math.abs(pointerX.value - center), [0, REACH], [MAGNIFY, 1], 'clamp'));
    return withSpring(near + pressed.value * 0.16, { damping: 14, stiffness: 240, mass: 0.6 });
  });
  const animated = useAnimatedStyle(() => ({
    // Grow upwards out of the dock, not in every direction.
    transform: [{ translateY: -((scale.value - 1) * ITEM) / 2 }, { scale: scale.value }],
  }));

  // Neighbours make room as an item swells, the way a real dock does.
  const slot = useAnimatedStyle(() => ({ width: ITEM * scale.value }));

  return (
    <Animated.View style={slot}>
    <Pressable
      onPress={onPress}
      onPressIn={() => (pressed.value = 1)}
      onPressOut={() => (pressed.value = 0)}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      style={styles.slot}
    >
      {hovered && (
        <View style={styles.label} pointerEvents="none">
          <Text style={styles.labelText} numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
      <Animated.View style={[styles.item, active && { backgroundColor: fill, borderColor: outline }, animated]}>
        {icon(active ? accent : COLORS.textMuted)}
      </Animated.View>
    </Pressable>
    </Animated.View>
  );
}

export function Dock({ state, descriptors, navigation }: TabBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardVisible();
  const pointerX = useSharedValue(NO_POINTER);
  if (keyboardUp) return null;

  // Only a mouse hovers; on a phone the press handles the swell.
  const hover =
    Platform.OS === 'web'
      ? {
          onPointerMove: (e: { nativeEvent: { clientX: number }; currentTarget: unknown }) => {
            const box = (e.currentTarget as { getBoundingClientRect?: () => { left: number } }).getBoundingClientRect?.();
            pointerX.value = e.nativeEvent.clientX - (box?.left ?? 0);
          },
          onPointerLeave: () => {
            pointerX.value = NO_POINTER;
          },
        }
      : {};

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) }]} pointerEvents="box-none">
      <View style={styles.panel} accessibilityRole="tablist" {...hover}>
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const active = state.index === index;
          return (
            <DockItem
              key={route.key}
              index={index}
              label={options.title ?? route.name}
              active={active}
              accent={theme.accent}
              fill={theme.accentSoft}
              outline={theme.accentDark}
              pointerX={pointerX}
              icon={(color) => options.tabBarIcon?.({ focused: active, color, size: 22 }) ?? null}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!active && !event.defaultPrevented) navigation.navigate(route.name, route.params);
              }}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Floats over the screen; touches outside the panel pass through.
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  panel: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: GAP,
    padding: PANEL_PADDING,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: 'rgba(16,16,19,0.88)',
  },
  slot: { alignItems: 'center' },
  item: {
    width: ITEM,
    height: ITEM,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: '#1b1b20',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    position: 'absolute',
    bottom: ITEM + 22,
    minWidth: 60,
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: '#101013',
  },
  labelText: { color: COLORS.text, fontSize: 12, fontWeight: '600' },
});
