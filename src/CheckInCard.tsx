/**
 * The check-in on screen: "How is Cap Court doing?" with three answers, then
 * either what got in the way, or, for a player who is enjoying it, an ask for
 * a review. It sits just above the tab bar, clear of each page's heading, and
 * never blocks what is underneath.
 */
import React, { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Frown, Meh, Smile, Star, X } from 'lucide-react-native';
import { REASONS, REVIEW_URL, answer, closeCheckIn, giveReason, reviewAnswered, useCheckIn } from './checkin';
import type { Rating } from './checkin';
import { DOCK_SPACE, useKeyboardVisible } from './Dock';
import { useTheme } from './favorite';
import { Appear, PressScale } from './flair';
import { COLORS, CONTENT_WIDTH } from './theme';

const ANSWERS: { id: Rating; label: string; Icon: typeof Smile; color: string }[] = [
  { id: 'bad', label: 'Bad', Icon: Frown, color: COLORS.danger },
  { id: 'fine', label: 'Fine', Icon: Meh, color: COLORS.warning },
  { id: 'good', label: 'Good', Icon: Smile, color: COLORS.success },
];

/** The Trade tab keeps its text box and mic right above the tab bar; there the card sits above those. */
const TRADE_CONTROLS = 84;

/** How long the thank-you stays before the card goes. */
const THANKS_MS = 2200;

type Step = 'ask' | 'reason' | 'review' | 'thanks';

export function CheckInCard() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const open = useCheckIn();
  const onTrade = usePathname() === '/';
  // The tab bar goes while the keyboard is up, and the card would sit on what is being typed.
  const typing = useKeyboardVisible();
  const [step, setStep] = useState<Step>('ask');
  const [rating, setRating] = useState<Rating>('good');

  useEffect(() => {
    if (open) setStep('ask');
  }, [open]);
  useEffect(() => {
    if (!open || step !== 'thanks') return;
    const timer = setTimeout(() => closeCheckIn(), THANKS_MS);
    return () => clearTimeout(timer);
  }, [open, step]);

  if (!open || typing) return null;

  const choose = (id: Rating) => {
    setRating(id);
    const review = answer(id);
    setStep(id === 'good' ? (review ? 'review' : 'thanks') : 'reason');
  };
  const review = (going: boolean) => {
    reviewAnswered(going);
    if (going) void Linking.openURL(REVIEW_URL).catch(() => {});
    closeCheckIn();
  };

  return (
    <View
      style={[styles.area, { bottom: DOCK_SPACE + Math.max(insets.bottom, 10) + 8 + (onTrade ? TRADE_CONTROLS : 0) }]}
      pointerEvents="box-none"
    >
      <Appear key={step} style={styles.width}>
        <View style={[styles.card, { borderColor: theme.accentDark }]} accessibilityRole="alert">
          {step === 'ask' && (
            <>
              <View style={styles.head}>
                <Text style={styles.question}>How is Cap Court doing?</Text>
                <TouchableOpacity
                  style={styles.close}
                  onPress={() => closeCheckIn(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Not now"
                  hitSlop={8}
                >
                  <X size={16} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>
              <View style={styles.answers}>
                {ANSWERS.map(({ id, label, Icon, color }) => (
                  <PressScale
                    key={id}
                    style={styles.answer}
                    onPress={() => choose(id)}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                  >
                    <Icon size={18} color={color} />
                    <Text style={styles.answerText}>{label}</Text>
                  </PressScale>
                ))}
              </View>
            </>
          )}

          {step === 'reason' && (
            <>
              <View style={styles.head}>
                <Text style={styles.question}>Thanks. What got in the way?</Text>
                <TouchableOpacity
                  style={styles.close}
                  onPress={() => setStep('thanks')}
                  accessibilityRole="button"
                  accessibilityLabel="Skip"
                  hitSlop={8}
                >
                  <X size={16} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>
              <View style={styles.reasons}>
                {REASONS.map((reason) => (
                  <TouchableOpacity
                    key={reason.id}
                    style={styles.reason}
                    onPress={() => {
                      giveReason(rating, reason.id);
                      setStep('thanks');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={reason.label}
                  >
                    <Text style={styles.reasonText}>{reason.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}

          {step === 'review' && (
            <>
              <Text style={styles.question}>Glad to hear it. Would you leave a review?</Text>
              <Text style={styles.detail}>It takes a minute and helps other fans find the app.</Text>
              <View style={styles.answers}>
                <PressScale
                  style={[styles.answer, styles.main, { backgroundColor: theme.accent, borderColor: theme.accent }]}
                  onPress={() => review(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Leave a review"
                >
                  <Star size={16} color={theme.onAccent} fill={theme.onAccent} />
                  <Text style={[styles.answerText, { color: theme.onAccent }]}>Leave a review</Text>
                </PressScale>
                <TouchableOpacity style={styles.answer} onPress={() => review(false)} accessibilityRole="button" accessibilityLabel="Not now">
                  <Text style={styles.answerText}>Not now</Text>
                </TouchableOpacity>
              </View>
            </>
          )}

          {step === 'thanks' && (
            <Text style={styles.question}>{rating === 'good' ? 'Thanks. Glad you are enjoying it.' : 'Thanks for telling us.'}</Text>
          )}
        </View>
      </Appear>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 14, zIndex: 19 },
  width: { width: '100%', maxWidth: Math.min(CONTENT_WIDTH, 480) },
  card: { padding: 14, borderRadius: 16, borderWidth: 1, backgroundColor: '#1b1b20' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  question: { flex: 1, fontSize: 15, fontWeight: '700', color: COLORS.text },
  detail: { fontSize: 13, color: COLORS.textMuted, lineHeight: 18, marginTop: 3 },
  close: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  answers: { flexDirection: 'row', gap: 8, marginTop: 12 },
  answer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  main: { flex: 1.6 },
  answerText: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  reason: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  reasonText: { fontSize: 13, fontWeight: '600', color: COLORS.text },
});
