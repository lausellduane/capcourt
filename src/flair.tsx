/**
 * Motion and glow effects, in the spirit of React Bits (which is web-only),
 * built on Reanimated so they run the same on the phone and on the web.
 * Reanimated follows the system "reduce motion" setting by default.
 */
import React, { useEffect, useId, useMemo } from 'react';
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
  withSequence,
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

// ---- Confetti: a burst of coloured pieces, thrown each time `trigger` changes ----

interface Piece {
  color: string;
  /** Where it is thrown: sideways, and how high before it falls. */
  dx: number;
  up: number;
  spin: number;
  size: number;
  delay: number;
}

function ConfettiPiece({ piece, trigger }: { piece: Piece; trigger: number }) {
  const progress = useSharedValue(1);
  useEffect(() => {
    progress.value = 0;
    progress.value = withDelay(piece.delay, withTiming(1, { duration: 1300, easing: Easing.out(Easing.quad) }));
  }, [piece, progress, trigger]);
  const animated = useAnimatedStyle(() => {
    const t = progress.value;
    return {
      // Gone before it starts and once it has landed.
      opacity: t === 0 || t === 1 ? 0 : interpolate(t, [0, 0.7, 1], [1, 1, 0]),
      transform: [
        { translateX: piece.dx * t },
        // Up, then down past where it started: a thrown arc.
        { translateY: -piece.up * 4 * t * (1 - t) + 150 * t * t },
        { rotate: `${piece.spin * t}deg` },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        { position: 'absolute', width: piece.size, height: piece.size * 0.55, borderRadius: 2, backgroundColor: piece.color },
        animated,
      ]}
    />
  );
}

interface ConfettiProps {
  /** Throws a burst each time this changes; nothing is thrown while it is 0. */
  trigger: number;
  colors: string[];
  /** How many pieces; more for a bigger moment. */
  count?: number;
}

const CONFETTI_ORIGIN = { position: 'absolute', left: '50%', top: 0, width: 0, height: 0, zIndex: 10 } as const;

/** Sits at the top middle of whatever holds it and throws its pieces from there. Touches pass through. */
export function Confetti({ trigger, colors, count = 28 }: ConfettiProps) {
  // A fresh spread for each burst.
  const pieces = useMemo<Piece[]>(
    () =>
      Array.from({ length: count }, (_, i) => ({
        color: colors[i % colors.length],
        dx: (Math.random() - 0.5) * 360,
        up: 60 + Math.random() * 110,
        spin: (Math.random() - 0.5) * 900,
        size: 7 + Math.random() * 6,
        delay: Math.random() * 90,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trigger, count],
  );
  if (trigger === 0) return null;
  return (
    <View style={CONFETTI_ORIGIN} pointerEvents="none">
      {pieces.map((piece, i) => (
        <ConfettiPiece key={i} piece={piece} trigger={trigger} />
      ))}
    </View>
  );
}

// ---- Reveal: a card that flips round to show its other face, and shakes its head at a wrong answer ----

interface RevealProps {
  children: React.ReactNode;
  /** Flips the card each time this changes; nothing happens while it is 0. */
  flip: number;
  /** Shakes the card, after the flip, each time this changes. */
  shake: number;
  /** How hard it shakes, 1 (a nudge) to 4 (a jolt that also twists the card). */
  strength?: 1 | 2 | 3 | 4;
  style?: StyleProp<ViewStyle>;
}

const FLIP_MS = 340;
/** For each strength: how far it swings, how many times, how fast, and how much it twists. */
const SHAKES = {
  1: { reach: 4, swings: 3, ms: 70, twist: 0 },
  2: { reach: 9, swings: 5, ms: 55, twist: 0 },
  3: { reach: 15, swings: 7, ms: 48, twist: 1.5 },
  4: { reach: 24, swings: 11, ms: 40, twist: 3.5 },
} as const;

export function Reveal({ children, flip, shake, strength = 2, style }: RevealProps) {
  const turn = useSharedValue(0);
  // -1 to 1: how far through a swing the card is, to one side or the other.
  const sway = useSharedValue(0);
  const { reach, swings, ms, twist } = SHAKES[strength];
  // The new face is already drawn, so only the second half of the turn is shown: edge-on, then round to face.
  useEffect(() => {
    if (flip === 0) return;
    turn.value = 90;
    turn.value = withTiming(0, { duration: FLIP_MS, easing: Easing.out(Easing.cubic) });
  }, [flip, turn]);
  useEffect(() => {
    if (shake === 0) return;
    // Side to side, each swing a little smaller than the last, coming to rest in the middle.
    const steps = Array.from({ length: swings }, (_, i) =>
      withTiming((i % 2 === 0 ? -1 : 1) * (1 - i / swings), { duration: ms }),
    );
    sway.value = withDelay(FLIP_MS - 40, withSequence(...steps, withTiming(0, { duration: ms })));
  }, [ms, shake, sway, swings]);
  const animated = useAnimatedStyle(() => ({
    transform: [
      { perspective: 900 },
      { rotateY: `${turn.value}deg` },
      { translateX: sway.value * reach },
      { rotateZ: `${sway.value * twist}deg` },
    ],
  }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

// ---- Ember: a glowing edge that breathes, for something that should look dangerous ----

export function Ember({ color, radius = 16 }: { color: string; radius?: number }) {
  const glow = useSharedValue(0.35);
  useEffect(() => {
    glow.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => cancelAnimation(glow);
  }, [glow]);
  const animated = useAnimatedStyle(() => ({ opacity: glow.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: radius, borderWidth: 1.5, borderColor: color, boxShadow: `0 0 22px ${color}` },
        animated,
      ]}
    />
  );
}

// ---- Flash: a wash of colour that fades at once, replayed whenever `trigger` changes ----

export function Flash({ trigger, color, radius = 16 }: { trigger: number; color: string; radius?: number }) {
  const wash = useSharedValue(0);
  useEffect(() => {
    if (trigger === 0) return;
    wash.value = 0.45;
    wash.value = withDelay(FLIP_MS - 60, withTiming(0, { duration: 520 }));
  }, [trigger, wash]);
  const animated = useAnimatedStyle(() => ({ opacity: wash.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: color }, animated]}
    />
  );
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
