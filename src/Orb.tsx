/**
 * A glowing glass ball that shows what the app is doing: waiting, listening,
 * thinking a trade over, or speaking the verdict. Colours swirl inside it and a
 * bright core swells and beats; each state has its own pace.
 */
import { useEffect, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking';

const STATES: OrbState[] = ['idle', 'listening', 'thinking', 'speaking'];

/**
 * What each state looks like, in the order of STATES: how fast the colours
 * turn (degrees a second), how big the core is, how hard it beats, and how
 * strong the glow around the ball is.
 */
const LOOKS = [
  { spin: 12, core: 0.56, beat: 0.04, halo: 0.3 },
  { spin: 34, core: 0.7, beat: 0.1, halo: 0.65 },
  { spin: 170, core: 0.4, beat: 0.05, halo: 0.45 },
  { spin: 48, core: 0.8, beat: 0.17, halo: 0.9 },
];

interface Props {
  state: OrbState;
  size: number;
  /** The two colours that swirl inside. */
  color: string;
  second: string;
}

export function Orb({ state, size, color, second }: Props) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const still = useReducedMotion();
  const first = LOOKS[STATES.indexOf(state)];

  const look = useSharedValue(STATES.indexOf(state));
  const clock = useSharedValue(0);
  const angle = useSharedValue(0);
  const spin = useSharedValue(first.spin);
  const core = useSharedValue(first.core);
  const beat = useSharedValue(first.beat);
  const halo = useSharedValue(first.halo);
  /** Where the core is in its beat, from -1 to 1. */
  const wave = useSharedValue(0);

  useEffect(() => {
    const index = STATES.indexOf(state);
    look.value = index;
    if (still) {
      // No movement: the ball only changes size and glow from one state to the next.
      core.value = withTiming(LOOKS[index].core, { duration: 250 });
      halo.value = withTiming(LOOKS[index].halo, { duration: 250 });
    }
  }, [state, still, look, core, halo]);

  const frames = useFrameCallback((frame) => {
    const dt = Math.min(frame.timeSincePreviousFrame ?? 16, 64) / 1000;
    const want = LOOKS[look.value];
    // Each figure eases towards its state's, so a change of state is a glide and not a jump.
    const ease = 1 - Math.exp(-dt * 5);
    spin.value += (want.spin - spin.value) * ease;
    core.value += (want.core - core.value) * ease;
    beat.value += (want.beat - beat.value) * ease;
    halo.value += (want.halo - halo.value) * ease;

    clock.value += dt;
    angle.value = (angle.value + dt * spin.value) % 360;
    const t = clock.value;
    wave.value =
      look.value === 3
        ? // Speaking: uneven, like syllables.
          Math.sin(t * 9) * 0.5 + Math.sin(t * 14.7) * 0.3 + Math.sin(t * 4.1) * 0.2
        : look.value === 1
          ? // Listening: quick and attentive.
            Math.sin(t * 5) * 0.6 + Math.sin(t * 8.3) * 0.4
          : look.value === 2
            ? Math.sin(t * 3)
            : // Waiting: slow breathing.
              Math.sin(t * 1.2);
  }, !still);
  useEffect(() => frames.setActive(!still), [frames, still]);

  const ballStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + wave.value * beat.value * 0.25 }] }));
  const swirlStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}deg` }] }));
  const counterStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${-angle.value * 0.6}deg` }] }));
  const coreStyle = useAnimatedStyle(() => ({
    opacity: 0.55 + core.value * 0.45,
    transform: [{ scale: core.value + wave.value * beat.value }],
  }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: halo.value * (0.85 + wave.value * 0.15),
    transform: [{ scale: 1 + wave.value * beat.value * 0.5 }],
  }));

  const glow = size * 1.8;
  const fill = (name: string) => `url(#${id}${name})`;
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View
        style={[{ position: 'absolute', left: (size - glow) / 2, top: (size - glow) / 2, width: glow, height: glow }, haloStyle]}
        pointerEvents="none"
      >
        <Svg width={glow} height={glow} viewBox="0 0 100 100">
          <Defs>
            <RadialGradient id={`${id}halo`} cx="50%" cy="50%" r="50%">
              <Stop offset="0.5" stopColor={color} stopOpacity={0.55} />
              <Stop offset="0.72" stopColor={second} stopOpacity={0.18} />
              <Stop offset="1" stopColor={second} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx="50" cy="50" r="50" fill={fill('halo')} />
        </Svg>
      </Animated.View>

      <Animated.View style={[styles.ball, { width: size, height: size, borderRadius: size / 2 }, ballStyle]}>
        {/* The colours inside, on two layers turning against each other. */}
        <Animated.View style={[StyleSheet.absoluteFill, swirlStyle]}>
          <Svg width={size} height={size} viewBox="0 0 100 100">
            <Defs>
              <RadialGradient id={`${id}a`} cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={color} stopOpacity={0.95} />
                <Stop offset="1" stopColor={color} stopOpacity={0} />
              </RadialGradient>
              <RadialGradient id={`${id}b`} cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={second} stopOpacity={0.9} />
                <Stop offset="1" stopColor={second} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx="28" cy="36" r="46" fill={fill('a')} />
            <Circle cx="74" cy="70" r="44" fill={fill('b')} />
          </Svg>
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, counterStyle]}>
          <Svg width={size} height={size} viewBox="0 0 100 100">
            <Defs>
              <RadialGradient id={`${id}c`} cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor="#ffffff" stopOpacity={0.5} />
                <Stop offset="1" stopColor={color} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx="68" cy="26" r="30" fill={fill('c')} />
            <Circle cx="24" cy="74" r="24" fill={fill('c')} />
          </Svg>
        </Animated.View>

        {/* The bright middle. */}
        <Animated.View style={[StyleSheet.absoluteFill, coreStyle]}>
          <Svg width={size} height={size} viewBox="0 0 100 100">
            <Defs>
              <RadialGradient id={`${id}core`} cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor="#ffffff" stopOpacity={1} />
                <Stop offset="0.55" stopColor="#ffffff" stopOpacity={0.92} />
                <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx="50" cy="50" r="50" fill={fill('core')} />
          </Svg>
        </Animated.View>

        {/* The glass: a shadow low down, a lit rim, and a glint. */}
        <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
          <Defs>
            <RadialGradient id={`${id}shade`} cx="50%" cy="118%" r="70%">
              <Stop offset="0" stopColor="#05050a" stopOpacity={0.85} />
              <Stop offset="1" stopColor="#05050a" stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id={`${id}rim`} cx="50%" cy="50%" r="50%">
              <Stop offset="0.78" stopColor={color} stopOpacity={0} />
              <Stop offset="0.96" stopColor={color} stopOpacity={0.75} />
              <Stop offset="1" stopColor="#ffffff" stopOpacity={0.9} />
            </RadialGradient>
            <RadialGradient id={`${id}glint`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor="#ffffff" stopOpacity={0.7} />
              <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx="50" cy="50" r="50" fill={fill('shade')} />
          <Circle cx="50" cy="50" r="50" fill={fill('rim')} />
          <Circle cx="33" cy="24" r="9" fill={fill('glint')} />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  ball: { overflow: 'hidden', backgroundColor: '#0b0b12' },
});
