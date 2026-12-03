/**
 * A glowing glass ball that shows what the app is doing: waiting, listening,
 * thinking a trade over, or speaking the verdict. Colours swirl inside it and a
 * bright core swells and beats; each state has its own pace.
 *
 * The ball also has a form, which grows with the player's career: a brighter
 * glow, a bigger and hotter core, faster and busier colours, more light on the
 * glass, and at the top a ring around it.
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

/**
 * The forms, plainest first; the third is the ball as it was before it had
 * forms. Each scales what the states do: `spin`, `core`, `beat` and `glow`
 * multiply a state's figures. `reach` is how far the glow spreads, in ball
 * widths; `layers` is how many sheets of colour turn inside; `rim` is how
 * bright the edge of the glass is; `glints` how many points of light sit on
 * it; and `ring` puts a thin band of light around the outside.
 */
export const ORB_FORMS = [
  { spin: 0.7, core: 0.82, beat: 0.8, glow: 0.55, reach: 1.5, layers: 1, rim: 0.45, glints: 1, ring: false },
  { spin: 0.85, core: 0.9, beat: 0.9, glow: 0.75, reach: 1.65, layers: 2, rim: 0.6, glints: 1, ring: false },
  { spin: 1, core: 1, beat: 1, glow: 1, reach: 1.8, layers: 2, rim: 0.75, glints: 1, ring: false },
  { spin: 1.2, core: 1.08, beat: 1.1, glow: 1.25, reach: 1.95, layers: 3, rim: 0.85, glints: 2, ring: false },
  { spin: 1.45, core: 1.16, beat: 1.2, glow: 1.5, reach: 2.1, layers: 3, rim: 0.95, glints: 2, ring: true },
  { spin: 1.8, core: 1.25, beat: 1.35, glow: 1.8, reach: 2.3, layers: 4, rim: 1, glints: 3, ring: true },
];

/** The form everyone had before forms existed, for anywhere that doesn't say. */
const USUAL_FORM = 2;

interface Props {
  state: OrbState;
  size: number;
  /** The two colours that swirl inside. */
  color: string;
  second: string;
  /** Which form it takes, from 0 (plainest) to the last of ORB_FORMS. */
  form?: number;
}

export function Orb({ state, size, color, second, form = USUAL_FORM }: Props) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const still = useReducedMotion();
  const level = Math.max(0, Math.min(ORB_FORMS.length - 1, Math.round(form)));
  const shape = ORB_FORMS[level];
  const first = LOOKS[STATES.indexOf(state)];

  const look = useSharedValue(STATES.indexOf(state));
  const power = useSharedValue(level);
  const clock = useSharedValue(0);
  const angle = useSharedValue(0);
  const spin = useSharedValue(first.spin * shape.spin);
  const core = useSharedValue(first.core * shape.core);
  const beat = useSharedValue(first.beat * shape.beat);
  const halo = useSharedValue(Math.min(1, first.halo * shape.glow));
  /** Where the core is in its beat, from -1 to 1. */
  const wave = useSharedValue(0);

  useEffect(() => {
    const index = STATES.indexOf(state);
    look.value = index;
    power.value = level;
    if (still) {
      // No movement: the ball only changes size and glow from one state to the next.
      core.value = withTiming(LOOKS[index].core * ORB_FORMS[level].core, { duration: 250 });
      halo.value = withTiming(Math.min(1, LOOKS[index].halo * ORB_FORMS[level].glow), { duration: 250 });
    }
  }, [state, level, still, look, power, core, halo]);

  const frames = useFrameCallback((frame) => {
    const dt = Math.min(frame.timeSincePreviousFrame ?? 16, 64) / 1000;
    const want = LOOKS[look.value];
    const by = ORB_FORMS[power.value];
    // Each figure eases towards its state's, so a change of state is a glide and not a jump.
    const ease = 1 - Math.exp(-dt * 5);
    spin.value += (want.spin * by.spin - spin.value) * ease;
    core.value += (want.core * by.core - core.value) * ease;
    beat.value += (want.beat * by.beat - beat.value) * ease;
    halo.value += (Math.min(1, want.halo * by.glow) - halo.value) * ease;

    clock.value += dt;
    angle.value = (angle.value + dt * spin.value) % 3600;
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
  // The finer sheets of colour the later forms add turn faster, and against each other.
  const fineStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value * 1.7}deg` }] }));
  const finerStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${-angle.value * 2.3}deg` }] }));
  const coreStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, 0.55 + core.value * 0.45),
    transform: [{ scale: core.value + wave.value * beat.value }],
  }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: halo.value * (0.85 + wave.value * 0.15),
    transform: [{ scale: 1 + wave.value * beat.value * 0.5 }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.35 + halo.value * 0.5,
    transform: [{ scale: 1 + wave.value * beat.value * 0.9 }, { rotate: `${-angle.value * 0.3}deg` }],
  }));

  const glow = size * shape.reach;
  const band = size * 1.3;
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

      {/* The highest forms wear a thin band of light, broken so its turning shows. */}
      {shape.ring && (
        <Animated.View
          style={[{ position: 'absolute', left: (size - band) / 2, top: (size - band) / 2, width: band, height: band }, ringStyle]}
          pointerEvents="none"
        >
          <Svg width={band} height={band} viewBox="0 0 100 100">
            <Circle cx="50" cy="50" r="47" fill="none" stroke={color} strokeWidth={1.2} strokeDasharray="60 22 14 22" strokeLinecap="round" />
            {level >= 5 && (
              <Circle cx="50" cy="50" r="43.5" fill="none" stroke={second} strokeWidth={0.8} strokeDasharray="8 30" strokeLinecap="round" />
            )}
          </Svg>
        </Animated.View>
      )}

      <Animated.View style={[styles.ball, { width: size, height: size, borderRadius: size / 2 }, ballStyle]}>
        {/* The colours inside, on sheets turning against each other: more of them as the form grows. */}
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
        {shape.layers >= 2 && (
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
        )}
        {shape.layers >= 3 && (
          <Animated.View style={[StyleSheet.absoluteFill, fineStyle]}>
            <Svg width={size} height={size} viewBox="0 0 100 100">
              <Defs>
                <RadialGradient id={`${id}d`} cx="50%" cy="50%" r="50%">
                  <Stop offset="0" stopColor={second} stopOpacity={0.85} />
                  <Stop offset="1" stopColor={second} stopOpacity={0} />
                </RadialGradient>
              </Defs>
              <Circle cx="80" cy="44" r="17" fill={fill('d')} />
              <Circle cx="30" cy="20" r="14" fill={fill('d')} />
              <Circle cx="38" cy="84" r="15" fill={fill('d')} />
            </Svg>
          </Animated.View>
        )}
        {shape.layers >= 4 && (
          <Animated.View style={[StyleSheet.absoluteFill, finerStyle]}>
            <Svg width={size} height={size} viewBox="0 0 100 100">
              <Defs>
                <RadialGradient id={`${id}e`} cx="50%" cy="50%" r="50%">
                  <Stop offset="0" stopColor="#ffffff" stopOpacity={0.7} />
                  <Stop offset="0.5" stopColor={color} stopOpacity={0.5} />
                  <Stop offset="1" stopColor={color} stopOpacity={0} />
                </RadialGradient>
              </Defs>
              <Circle cx="18" cy="50" r="12" fill={fill('e')} />
              <Circle cx="62" cy="14" r="10" fill={fill('e')} />
              <Circle cx="84" cy="70" r="11" fill={fill('e')} />
              <Circle cx="50" cy="88" r="9" fill={fill('e')} />
            </Svg>
          </Animated.View>
        )}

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

        {/* The glass: a shadow low down, a lit rim, and points of light on it. */}
        <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
          <Defs>
            <RadialGradient id={`${id}shade`} cx="50%" cy="118%" r="70%">
              <Stop offset="0" stopColor="#05050a" stopOpacity={0.85} />
              <Stop offset="1" stopColor="#05050a" stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id={`${id}rim`} cx="50%" cy="50%" r="50%">
              <Stop offset="0.78" stopColor={color} stopOpacity={0} />
              <Stop offset="0.96" stopColor={color} stopOpacity={shape.rim} />
              <Stop offset="1" stopColor="#ffffff" stopOpacity={Math.min(1, shape.rim + 0.15)} />
            </RadialGradient>
            <RadialGradient id={`${id}glint`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor="#ffffff" stopOpacity={0.7} />
              <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx="50" cy="50" r="50" fill={fill('shade')} />
          <Circle cx="50" cy="50" r="50" fill={fill('rim')} />
          <Circle cx="33" cy="24" r="9" fill={fill('glint')} />
          {shape.glints >= 2 && <Circle cx="70" cy="19" r="5" fill={fill('glint')} />}
          {shape.glints >= 3 && <Circle cx="20" cy="44" r="4" fill={fill('glint')} />}
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  ball: { overflow: 'hidden', backgroundColor: '#0b0b12' },
});
