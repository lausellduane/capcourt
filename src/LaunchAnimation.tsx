/**
 * A short flourish when the app opens. It starts as the still logo the phone
 * shows while the app loads, so one runs into the other: a streak of gold
 * travels round the outer C, the inner C pops, the name comes up underneath,
 * and the whole thing fades to the app.
 */
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import {
  INNER_C,
  INNER_STROKE,
  LOGO_BOX,
  LOGO_GOLD,
  LOGO_WHITE,
  OUTER_C,
  OUTER_LENGTH,
  OUTER_STROKE,
} from './Logo';
import { COLORS } from './theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The size that puts the mark where the phone's own launch screen draws it. */
const SIZE = 144;
const STREAK = 44;
/** When the fade to the app starts and how long it takes, in milliseconds. */
const LEAVE_AT = 1500;
const LEAVE_FOR = 300;
/** With motion turned down the logo only holds for a moment and fades. */
const STILL_FOR = 450;

// Once per launch, not each time the layout is drawn again.
let played = false;

export function LaunchAnimation() {
  const [showing, setShowing] = useState(!played);
  const still = useReducedMotion();
  const streak = useSharedValue(0);
  const pop = useSharedValue(1);
  const name = useSharedValue(0);
  const leave = useSharedValue(0);

  useEffect(() => {
    if (played) return;
    played = true;
    const leaveAt = still ? STILL_FOR : LEAVE_AT;
    if (!still) {
      streak.value = withDelay(150, withTiming(1, { duration: 650, easing: Easing.inOut(Easing.cubic) }));
      pop.value = withDelay(620, withSequence(withTiming(1.14, { duration: 140 }), withSpring(1, { damping: 9 })));
      name.value = withDelay(650, withTiming(1, { duration: 350, easing: Easing.out(Easing.cubic) }));
    }
    leave.value = withDelay(leaveAt, withTiming(1, { duration: LEAVE_FOR, easing: Easing.in(Easing.quad) }));
    // A timer takes it away, so it can never be left covering the app.
    const done = setTimeout(() => setShowing(false), leaveAt + LEAVE_FOR + 50);
    return () => clearTimeout(done);
  }, [still, streak, pop, name, leave]);

  const streakProps = useAnimatedProps(() => ({
    strokeDashoffset: STREAK - streak.value * (OUTER_LENGTH + STREAK),
    opacity: streak.value > 0 && streak.value < 1 ? 1 : 0,
  }));
  const coverStyle = useAnimatedStyle(() => ({ opacity: 1 - leave.value }));
  const markStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + leave.value * 0.08 }] }));
  const innerStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const nameStyle = useAnimatedStyle(() => ({
    opacity: name.value,
    transform: [{ translateY: (1 - name.value) * 8 }],
  }));

  if (!showing) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.cover, coverStyle]} testID="launch-animation">
      <Animated.View style={[styles.mark, markStyle]}>
        <Svg width={SIZE} height={SIZE} viewBox={LOGO_BOX} style={StyleSheet.absoluteFill}>
          <Path d={OUTER_C} stroke={LOGO_WHITE} {...OUTER_STROKE} />
          <AnimatedPath
            d={OUTER_C}
            stroke={LOGO_GOLD}
            {...OUTER_STROKE}
            strokeDasharray={[STREAK, OUTER_LENGTH * 2]}
            animatedProps={streakProps}
          />
        </Svg>
        <Animated.View style={[StyleSheet.absoluteFill, innerStyle]}>
          <Svg width={SIZE} height={SIZE} viewBox={LOGO_BOX}>
            <Path d={INNER_C} stroke={LOGO_GOLD} {...INNER_STROKE} />
          </Svg>
        </Animated.View>
      </Animated.View>
      <View style={styles.nameRow} pointerEvents="none">
        <Animated.Text style={[styles.name, nameStyle]}>
          CAP <Animated.Text style={styles.gold}>COURT</Animated.Text>
        </Animated.Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center' },
  mark: { width: SIZE, height: SIZE },
  // Hung below the middle, so the mark itself stays dead centre.
  nameRow: { position: 'absolute', left: 0, right: 0, top: '50%', marginTop: SIZE / 2 + 18, alignItems: 'center' },
  name: { color: COLORS.text, fontSize: 26, fontWeight: '800', letterSpacing: 4 },
  gold: { color: LOGO_GOLD },
});
