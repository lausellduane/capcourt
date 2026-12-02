/**
 * The career on screen: a slim bar with the title held and the way to the
 * next, the ladder and badge shelf it opens, the promotion shown when a title
 * is reached, and the notice shown when a badge is earned.
 */
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Award, Check, ChevronRight, Lock } from 'lucide-react-native';
import { BADGES, announced, badgeOf, useBadges } from './badges';
import { acknowledge, useCareer } from './career';
import { useTheme } from './favorite';
import { mark } from './feedback';
import { Appear, Confetti, Pop, PressScale } from './flair';
import { TITLES, unlocksAt } from './rewards';
import { COLORS, CONTENT_WIDTH } from './theme';

const number = (n: number) => n.toLocaleString('en-US');

/** The title held and how far the next is. Tapping it opens the ladder. */
export function CareerBar() {
  const theme = useTheme();
  const { xp, title, next, progress } = useCareer();
  const badges = useBadges();
  const [open, setOpen] = useState(false);
  return (
    <>
      <TouchableOpacity
        style={styles.bar}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Career: ${title.name}, ${number(xp)} XP. ${
          next ? `${number(next.at - xp)} more to ${next.name}.` : 'The top of the ladder.'
        } ${badges.count} of ${BADGES.length} badges. Opens the career ladder and badges.`}
      >
        <Award size={15} color={theme.accent} />
        <Text style={styles.barTitle} numberOfLines={1}>
          {title.short}
        </Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.round(progress * 100)}%`, backgroundColor: theme.accent }]} />
        </View>
        <Pop trigger={xp}>
          <Text style={styles.barXp}>{next ? `${number(xp)} / ${number(next.at)} XP` : `${number(xp)} XP`}</Text>
        </Pop>
        <ChevronRight size={14} color={COLORS.textMuted} />
      </TouchableOpacity>
      <CareerLadder visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Every title, what it takes and what it unlocks. */
function CareerLadder({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  const { xp, index, title, next } = useCareer();
  const badges = useBadges();
  const [page, setPage] = useState<'ladder' | 'badges'>('ladder');
  const pages = [
    { id: 'ladder' as const, label: 'Ladder' },
    { id: 'badges' as const, label: `Badges ${badges.count}/${BADGES.length}` },
  ];
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close the career ladder">
        {/* Taps on the sheet itself don't close it. */}
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.label}>YOUR CAREER</Text>
          <Text style={styles.title} accessibilityRole="header">
            {title.name}
          </Text>
          <Text style={styles.goal}>
            {number(xp)} XP.{' '}
            {next ? `${number(next.at - xp)} more makes you ${next.name}.` : 'You are at the top of the ladder.'}
          </Text>

          <View style={styles.pages} accessibilityRole="tablist">
            {pages.map((option) => {
              const chosen = option.id === page;
              return (
                <TouchableOpacity
                  key={option.id}
                  style={[styles.page, chosen && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]}
                  onPress={() => setPage(option.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: chosen }}
                  accessibilityLabel={option.id === 'badges' ? `Badges: ${badges.count} of ${BADGES.length}` : option.label}
                >
                  <Text style={[styles.pageText, chosen && { color: theme.accent }]}>{option.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {page === 'badges' ? (
            <ScrollView style={styles.rungs}>
              {BADGES.map((badge) => {
                const held = badge.id in badges.earned;
                return (
                  <View
                    key={badge.id}
                    style={styles.rung}
                    accessible
                    accessibilityLabel={`${badge.name}, ${held ? 'earned' : 'not earned yet'}. ${badge.how}`}
                  >
                    <View style={[styles.icon, held && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]}>
                      <badge.Icon size={15} color={held ? theme.accent : COLORS.textMuted} />
                    </View>
                    <View style={[styles.rungText, !held && styles.unearned]}>
                      <View style={styles.rungHead}>
                        <Text style={[styles.rungName, !held && { color: COLORS.textMuted }]}>{badge.name}</Text>
                        {held && <Check size={14} color={theme.accent} />}
                      </View>
                      <Text style={styles.rungUnlocks}>{badge.how}</Text>
                    </View>
                  </View>
                );
              })}
              <Text style={styles.how}>A badge is earned once and kept, even if a score is reset.</Text>
            </ScrollView>
          ) : (
          <ScrollView style={styles.rungs}>
            {TITLES.map((rung, i) => {
              const held = i <= index;
              const unlocks = unlocksAt(i);
              return (
                <View key={rung.id} style={styles.rung}>
                  <View
                    style={[
                      styles.icon,
                      held && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark },
                    ]}
                  >
                    {held ? <Check size={15} color={theme.accent} /> : <Lock size={13} color={COLORS.textMuted} />}
                  </View>
                  <View style={styles.rungText}>
                    <View style={styles.rungHead}>
                      <Text style={[styles.rungName, !held && { color: COLORS.textMuted }, i === index && { color: theme.accent }]}>
                        {rung.name}
                      </Text>
                      <Text style={styles.rungAt}>{i === 0 ? 'Start' : `${number(rung.at)} XP`}</Text>
                    </View>
                    <Text style={styles.rungUnlocks}>
                      {unlocks.length > 0 ? unlocks.join(' · ') : 'Where every career begins.'}
                    </Text>
                  </View>
                </View>
              );
            })}
            <Text style={styles.how}>
              Right calls, fixed trades, players named, missions done, legal trades and solved daily challenges all earn
              XP. Pro pays one and a half times as much, All Star twice and Hall of Famer three times. Pick your colors,
              orb and voice in Settings.
            </Text>
          </ScrollView>
          )}

          <PressScale
            style={[styles.done, { backgroundColor: theme.accent }]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Text style={[styles.doneText, { color: theme.onAccent }]}>Close</Text>
          </PressScale>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Shown once for each title reached, over whatever is on screen. */
export function Promotion() {
  const theme = useTheme();
  const { index, title, seen, promoted } = useCareer();
  const [cheers, setCheers] = useState(0);
  useEffect(() => {
    if (!promoted) return;
    setCheers((n) => n + 1);
    mark('milestone');
  }, [promoted, index]);
  // Everything unlocked since the last title the player was told about.
  const unlocks = TITLES.flatMap((_, i) => (i > seen && i <= index ? unlocksAt(i) : []));
  return (
    <Modal visible={promoted} transparent animationType="fade" onRequestClose={acknowledge}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, styles.promotion]}>
          <Confetti trigger={cheers} colors={[theme.accent, theme.second, '#ffffff', '#facc15']} count={90} />
          <Pop trigger={cheers}>
            <View style={[styles.medal, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}>
              <Award size={34} color={theme.accent} />
            </View>
          </Pop>
          <Text style={styles.label}>PROMOTED</Text>
          <Text style={[styles.title, styles.centred]} accessibilityRole="header">
            {title.name}
          </Text>
          {unlocks.length > 0 && (
            <View style={styles.unlocked}>
              <Text style={styles.unlockedLabel}>UNLOCKED</Text>
              {unlocks.map((unlock) => (
                <Text key={unlock} style={styles.unlock}>
                  {unlock}
                </Text>
              ))}
              <Text style={styles.how}>Pick them in Settings.</Text>
            </View>
          )}
          <PressScale
            style={[styles.done, styles.wide, { backgroundColor: theme.accent }]}
            onPress={acknowledge}
            accessibilityRole="button"
            accessibilityLabel="Carry on"
          >
            <Text style={[styles.doneText, { color: theme.onAccent }]}>Carry on</Text>
          </PressScale>
        </View>
      </View>
    </Modal>
  );
}

/** How long a badge's notice stays up. */
const NOTICE_MS = 4200;

/** A badge just earned, shown across the top for a few seconds. Tapping it puts it away sooner. */
export function BadgeNotice() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { fresh } = useBadges();
  const badge = fresh ? badgeOf(fresh) : undefined;
  useEffect(() => {
    if (!fresh) return;
    mark('milestone');
    const timer = setTimeout(() => announced(fresh), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [fresh]);
  if (!fresh || !badge) return null;
  return (
    <View style={[styles.noticeArea, { top: insets.top + 10 }]} pointerEvents="box-none">
      <Appear key={fresh} style={styles.noticeWidth}>
        <Pressable
          style={[styles.notice, { borderColor: theme.accentDark }]}
          onPress={() => announced(fresh)}
          accessibilityRole="alert"
          accessibilityLabel={`Badge earned: ${badge.name}. ${badge.how}`}
        >
          <View style={[styles.icon, styles.noticeIcon, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}>
            <badge.Icon size={18} color={theme.accent} />
          </View>
          <View style={styles.rungText}>
            <Text style={styles.noticeLabel}>BADGE EARNED</Text>
            <Text style={styles.rungName}>{badge.name}</Text>
            <Text style={styles.rungUnlocks}>{badge.how}</Text>
          </View>
        </Pressable>
      </Appear>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
    paddingHorizontal: 12,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  barTitle: { fontSize: 13, fontWeight: '700', color: COLORS.text, flexShrink: 0 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: COLORS.cardBorder, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  barXp: { fontSize: 12, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },

  // In the middle of the screen, with a margin all round on a phone.
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 18 },
  sheet: {
    width: '100%',
    maxWidth: Math.min(CONTENT_WIDTH, 480),
    maxHeight: '100%',
    backgroundColor: COLORS.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 18,
  },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5, marginBottom: 4 },
  title: { fontSize: 22, fontWeight: '700', color: COLORS.text },
  centred: { textAlign: 'center' },
  goal: { fontSize: 14, color: COLORS.text, lineHeight: 20, marginTop: 6, marginBottom: 12 },
  rungs: { flexGrow: 0, flexShrink: 1 },
  pages: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  page: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: '#1b1b20',
  },
  pageText: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  unearned: { opacity: 0.75 },

  noticeArea: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 14, zIndex: 20 },
  noticeWidth: { width: '100%', maxWidth: Math.min(CONTENT_WIDTH, 480) },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: '#1b1b20',
  },
  noticeIcon: { width: 38, height: 38, borderRadius: 19, marginTop: 0 },
  noticeLabel: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.2, marginBottom: 1 },
  rung: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  icon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  rungText: { flex: 1 },
  rungHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  rungName: { fontSize: 14, fontWeight: '700', color: COLORS.text, flexShrink: 1 },
  rungAt: { fontSize: 12, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },
  rungUnlocks: { fontSize: 13, color: COLORS.textMuted, lineHeight: 18, marginTop: 1 },
  how: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17, marginTop: 2, marginBottom: 6 },
  done: { alignItems: 'center', justifyContent: 'center', paddingVertical: 13, borderRadius: 999, marginTop: 6 },
  doneText: { fontSize: 15, fontWeight: '700' },

  promotion: { alignItems: 'center' },
  medal: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    marginBottom: 14,
  },
  unlocked: { alignSelf: 'stretch', alignItems: 'center', marginTop: 14 },
  unlockedLabel: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.2, marginBottom: 6 },
  unlock: { fontSize: 14, fontWeight: '600', color: COLORS.text, lineHeight: 22, textAlign: 'center' },
  wide: { alignSelf: 'stretch', marginTop: 12 },
});
