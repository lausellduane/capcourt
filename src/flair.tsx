/**
 * Motion and glow effects, in the spirit of React Bits (which is web-only),
 * built on Reanimated so they run the same on the phone and on the web.
 * Reanimated follows the system "reduce motion" setting by default.
 */
import React, { useEffect, useId } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { PressableProps, StyleProp, TextStyle, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { COLORS } from './theme';

// ---- Aurora: soft coloured light drifting behind the content ----

interface BlobProps {
  color: string;
  size: number;
  /** Starting corner, as a fraction of the screen. */
  x: number;
  y: number;
  /** How far it wanders, in points. */
  drift: number;
  duration: number;
}

function Blob({ color, size, x, y, drift, duration }: BlobProps) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(t);
  }, [duration, t]);
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(t.value, [0, 1], [-drift, drift]) },
      { translateY: interpolate(t.value, [0, 1], [drift * 0.6, -drift * 0.6]) },
      { scale: interpolate(t.value, [0, 1], [0.9, 1.15]) },
    ],
  }));
  return (
    <Animated.View
      style={[
        { position: 'absolute', left: `${x * 100}%`, top: `${y * 100}%`, width: size, height: size },
        { marginLeft: -size / 2, marginTop: -size / 2 },
        style,
      ]}
    >
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity={0.34} />
            <Stop offset="0.55" stopColor={color} stopOpacity={0.1} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

/** Fills its parent, behind everything, and ignores touches. */
export function Aurora({ accent = COLORS.heat, second = '#ff2d55' }: { accent?: string; second?: string }) {
  return (
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} pointerEvents="none">
      <Blob color={accent} size={420} x={0.1} y={0.02} drift={36} duration={9000} />
      <Blob color={second} size={360} x={0.95} y={0.2} drift={30} duration={12000} />
      <Blob color={accent} size={380} x={0.75} y={0.98} drift={34} duration={14000} />
    </View>
  );
}

// ---- SplitText: words (or letters) rise into place one after another ----

function Piece({ text, style, delay }: { text: string; style: StyleProp<TextStyle>; delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) }));
  }, [delay, t]);
  const animated = useAnimatedStyle(() => ({
    opacity: t.value,
    transform: [{ translateY: interpolate(t.value, [0, 1], [14, 0]) }],
  }));
  return <Animated.Text style={[style, animated]}>{text}</Animated.Text>;
}

interface SplitTextProps {
  text: string;
  style?: StyleProp<TextStyle>;
  /** Animate each letter, or each word (which can wrap across lines). */
  by?: 'letter' | 'word';
  delay?: number;
  stagger?: number;
  center?: boolean;
}

export function SplitText({ text, style, by = 'word', delay = 0, stagger, center }: SplitTextProps) {
  const pieces = by === 'letter' ? [...text] : text.split(' ').map((w, i, all) => (i < all.length - 1 ? `${w} ` : w));
  const step = stagger ?? (by === 'letter' ? 45 : 70);
  return (
    <View
      style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: center ? 'center' : 'flex-start' }}
      accessible
      accessibilityRole="text"
      accessibilityLabel={text}
    >
      {pieces.map((piece, i) => (
        <Piece key={i} text={piece} style={style} delay={delay + i * step} />
      ))}
    </View>
  );
}

// ---- Appear: content fades and slides in when it first shows ----

interface AppearProps {
  children: React.ReactNode;
  delay?: number;
  /** Which way it travels in from. */
  from?: 'below' | 'left' | 'right';
  style?: StyleProp<ViewStyle>;
}

export function Appear({ children, delay = 0, from = 'below', style }: AppearProps) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withSpring(1, { damping: 18, stiffness: 160 }));
  }, [delay, t]);
  const animated = useAnimatedStyle(() => {
    const offset = interpolate(t.value, [0, 1], [18, 0]);
    return {
      opacity: Math.min(1, Math.max(0, t.value)),
      transform:
        from === 'below'
          ? [{ translateY: offset }]
          : [{ translateX: from === 'left' ? -offset : offset }],
    };
  });
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

// ---- Pop: a quick springy scale, replayed whenever `trigger` changes ----

export function Pop({ children, trigger }: { children: React.ReactNode; trigger?: unknown }) {
  const scale = useSharedValue(1);
  useEffect(() => {
    scale.value = 0.6;
    scale.value = withSpring(1, { damping: 9, stiffness: 220 });
  }, [scale, trigger]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Animated.View style={animated}>{children}</Animated.View>;
}

// ---- PulseRings: rings that spread out from behind a button ----

interface RingProps {
  color: string;
  size: number;
  delay: number;
  period: number;
  /** How far it spreads, as a multiple of the button's size. */
  reach: number;
}

function Ring({ color, size, delay, period, reach }: RingProps) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: period, easing: Easing.out(Easing.quad) }), -1, false));
    return () => cancelAnimation(t);
  }, [delay, period, t]);
  const animated = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 1], [0.55, 0]),
    transform: [{ scale: interpolate(t.value, [0, 1], [1, reach]) }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        animated,
      ]}
    />
  );
}

interface PulseRingsProps {
  children: React.ReactNode;
  color: string;
  size: number;
  /** Fast, strong rings (listening) or a slow, faint one (idle). */
  strong?: boolean;
  /** No rings at all. */
  off?: boolean;
}

export function PulseRings({ children, color, size, strong, off }: PulseRingsProps) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {off ? null : strong ? (
        <>
          <Ring key="s1" color={color} size={size} delay={0} period={1400} reach={2.1} />
          <Ring key="s2" color={color} size={size} delay={700} period={1400} reach={2.1} />
        </>
      ) : (
        <Ring key="idle" color={color} size={size} delay={600} period={2800} reach={1.5} />
      )}
      {children}
    </View>
  );
}

// ---- PressScale: a button that dips under the finger and springs back ----

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function PressScale({ style, onPressIn, onPressOut, children, ...rest }: PressableProps) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        scale.value = withSpring(0.95, { damping: 15, stiffness: 300 });
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = withSpring(1, { damping: 10, stiffness: 220 });
        onPressOut?.(e);
      }}
      style={[style as StyleProp<ViewStyle>, animated]}
    >
      {children}
    </AnimatedPressable>
  );
}
