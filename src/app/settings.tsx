import React, { useState } from 'react';
import { Linking, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { AccentScroll } from '../AccentScroll';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronDown, ChevronRight, ChevronUp, Lock, Play } from 'lucide-react-native';
import { ANALYTICS_AVAILABLE } from '../analytics';
import { openCheckIn } from '../checkin';
import { DOCK_SPACE } from '../Dock';
import { LEVELS } from '../../server/src/levels';
import type { LevelId } from '../../server/src/levels';
import { resetBlitz, useBlitzScores } from '../blitz';
import { CareerBar } from '../CareerBar';
import { useCareer, useOrbForm } from '../career';
import { resetChallenges, useChallengeScore } from '../challenge';
import { resetGm, useGmScores } from '../gm';
import { resetWho, useWhoScores } from '../who';
import { resetDaily, useDaily } from '../daily';
import { DailyCalendar } from '../DailyCalendar';
import { openTeamPicker, themeFor, useTheme } from '../favorite';
import { resetFix, useFixScores } from '../fix';
import { resetHigher, useHigherScores } from '../higher';
import { resetRoom, useRoomScores } from '../room';
import { Aurora, SplitText } from '../flair';
import { setSetting, useSettings } from '../settings';
import { resetQuiz, useQuizScores } from '../quiz';
import { Orb } from '../Orb';
import { LOOKS, ORBS, ORB_FORM_NAMES, TITLES, voiceTitle } from '../rewards';
import type { Look } from '../rewards';
import { resetStats, useStats } from '../stats';
import { COLORS, CONTENT_WIDTH } from '../theme';
import { VOICE_KINDS, VOICE_TONES, currentVoice, say, voicesOf } from '../voice';

/** Where the privacy policy is published. */
const PRIVACY_URL = 'https://capcourt.app/privacy/';

const SAMPLE = 'That trade works. Miami would finish five million below the first apron.';

interface ChoiceProps<T extends string> {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/** A row of options of which one is chosen. */
function Choice<T extends string>({ label, options, value, onChange }: ChoiceProps<T>) {
  const theme = useTheme();
  return (
    <View style={styles.choice} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const chosen = option.id === value;
        return (
          <TouchableOpacity
            key={option.id}
            style={[styles.option, chosen && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]}
            onPress={() => onChange(option.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen }}
            accessibilityLabel={option.label}
          >
            <Text style={[styles.optionText, chosen && { color: theme.accent }]}>{option.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

interface SwatchesProps {
  label: string;
  options: Look[];
  value: string;
  /** The player's place on the career ladder: options above it are locked. */
  held: number;
  /** The colours shown for the option that has none of its own. */
  plain: [string, string];
  onChange: (id: string) => void;
}

/** Pairs of colours to choose from, some of them still locked. */
function Swatches({ label, options, value, held, plain, onChange }: SwatchesProps) {
  const theme = useTheme();
  // A choice that is no longer on offer falls back to the first.
  const current = options.some((option) => option.id === value) ? value : options[0].id;
  return (
    <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const chosen = option.id === current;
        const locked = option.title > held;
        return (
          <TouchableOpacity
            key={option.id}
            style={[
              styles.swatch,
              chosen && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark },
              locked && styles.locked,
            ]}
            onPress={() => onChange(option.id)}
            disabled={locked}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen, disabled: locked }}
            accessibilityLabel={locked ? `${option.name}. Unlocks at ${TITLES[option.title].name}.` : option.name}
          >
            <View style={styles.dots}>
              <View style={[styles.dot, { backgroundColor: option.accent ?? plain[0] }]} />
              <View style={[styles.dot, styles.dotSecond, { backgroundColor: option.second ?? plain[1] }]} />
            </View>
            <View style={styles.rowText}>
              <Text style={[styles.swatchName, chosen && { color: theme.accent }]} numberOfLines={1}>
                {option.name}
              </Text>
              {locked && (
                <Text style={styles.swatchLock} numberOfLines={1}>
                  {TITLES[option.title].short}
                </Text>
              )}
            </View>
            {locked && <Lock size={13} color={COLORS.textMuted} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

interface GameScoresProps {
  title: string;
  onReset: () => void;
  /** A level's score in words, or null if it hasn't been played. */
  lines: (level: LevelId) => { tally: string; more: string } | null;
}

/** One game's score, level by level, with a button to reset all of it. */
function GameScores({ title, onReset, lines }: GameScoresProps) {
  const rows = LEVELS.map((level) => ({ level, line: lines(level.id) }));
  const played = rows.some((row) => row.line !== null);
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.rowText}>
          <Text style={styles.label}>{title}</Text>
          <Text style={styles.hint}>Each level keeps its own score.</Text>
        </View>
        <TouchableOpacity
          style={styles.reset}
          onPress={onReset}
          disabled={!played}
          accessibilityRole="button"
          accessibilityLabel={`Reset the ${title} score for every level`}
        >
          <Text style={[styles.resetText, !played && { opacity: 0.4 }]}>Reset</Text>
        </TouchableOpacity>
      </View>
      {rows.map(({ level, line }) => (
        <View key={level.id} style={[styles.levelRow, styles.divided]}>
          <View style={styles.levelHead}>
            <Text style={styles.levelName}>{level.name}</Text>
            <Text style={styles.levelTally}>{line?.tally ?? 'Not played yet'}</Text>
          </View>
          {line && <Text style={styles.hint}>{line.more}</Text>}
        </View>
      ))}
    </View>
  );
}

export default function SettingsScreen() {
  const theme = useTheme();
  const settings = useSettings();
  const stats = useStats();
  const career = useCareer();
  const orbForm = useOrbForm();
  // What the app looks like with no look chosen: the favourite team's colours, or the default.
  const plain = themeFor(theme.team?.id ?? null);
  const daily = useDaily();
  const [calendar, setCalendar] = useState(false);
  // The guessing game keeps a score for each level.
  const quizScores = useQuizScores();
  const fix = useFixScores();
  const higher = useHigherScores();
  const room = useRoomScores();
  const blitz = useBlitzScores();
  const who = useWhoScores();
  const challenge = useChallengeScore();
  const gm = useGmScores();
  const quizPlayed = LEVELS.some((level) => quizScores[level.id].right + quizScores[level.id].wrong > 0);
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const available = voicesOf(settings.voice);
  const current = currentVoice(settings);
  // Each choice is heard as it is made.
  const choose = <K extends 'voice' | 'voiceId' | 'tone'>(key: K, value: (typeof settings)[K]) => {
    setSetting(key, value);
    // A voice belongs to one kind, so changing kind goes back to the first of the other.
    if (key === 'voice') setSetting('voiceId', null);
    void say(SAMPLE);
  };
  const dockRoom = DOCK_SPACE + Math.max(insets.bottom, 10);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <View style={styles.container}>
        <View style={styles.header}>
          <SplitText text="Settings" by="letter" style={styles.title} stagger={30} />
          <Text style={styles.subtitle}>Kept on this device.</Text>
        </View>

        <AccentScroll contentContainerStyle={{ paddingBottom: dockRoom + 12 }}>
          <Text style={styles.group}>CAREER</Text>
          <CareerBar />
          <Text style={styles.note}>
            Every game earns XP. Each new title unlocks colors, an orb or voices, below.
          </Text>

          <Text style={styles.group}>VOICE</Text>
          <View style={styles.card}>
            <View style={styles.block}>
              <Text style={styles.label}>Voice</Text>
              <Choice label="Voice" options={VOICE_KINDS} value={settings.voice} onChange={(v) => choose('voice', v)} />
              {/* A dropdown: the voice in use, opening to the five on offer. */}
              <View style={styles.dropdown}>
                <TouchableOpacity
                  style={styles.dropdownHead}
                  onPress={() => setOpen(!open)}
                  accessibilityRole="button"
                  accessibilityLabel={`Voice: ${current.name}, ${current.style}`}
                  accessibilityState={{ expanded: open }}
                >
                  <View style={styles.rowText}>
                    <Text style={styles.voiceName}>{current.name}</Text>
                    <Text style={styles.voiceDetail}>{current.style}</Text>
                  </View>
                  {open ? <ChevronUp size={18} color={COLORS.textMuted} /> : <ChevronDown size={18} color={COLORS.textMuted} />}
                </TouchableOpacity>
                {open &&
                  available.map((voice) => {
                    const chosen = voice.id === current.id;
                    // A voice already in use stays usable, whatever the career says.
                    const needs = voiceTitle(voice);
                    const locked = needs > career.index && !chosen;
                    return (
                      <TouchableOpacity
                        key={voice.id}
                        style={[styles.voice, styles.divided, locked && styles.locked]}
                        onPress={() => {
                          choose('voiceId', voice.id);
                          setOpen(false);
                        }}
                        disabled={locked}
                        accessibilityRole="menuitem"
                        accessibilityState={{ selected: chosen, disabled: locked }}
                        accessibilityLabel={
                          locked
                            ? `${voice.name}, ${voice.style}. Unlocks at ${TITLES[needs].name}.`
                            : `${voice.name}, ${voice.style}`
                        }
                      >
                        <View style={styles.rowText}>
                          <Text style={[styles.voiceName, chosen && { color: theme.accent }]}>{voice.name}</Text>
                          <Text style={styles.voiceDetail}>
                            {locked ? `${voice.style} · unlocks at ${TITLES[needs].name}` : voice.style}
                          </Text>
                        </View>
                        {locked && <Lock size={15} color={COLORS.textMuted} />}
                        {chosen && <Check size={18} color={theme.accent} />}
                      </TouchableOpacity>
                    );
                  })}
              </View>
            </View>
            <View style={[styles.block, styles.divided]}>
              <Text style={styles.label}>Tone</Text>
              <Choice label="Tone" options={VOICE_TONES} value={settings.tone} onChange={(v) => choose('tone', v)} />
            </View>
            <View style={[styles.row, styles.divided]}>
              <View style={styles.rowText}>
                <Text style={styles.label} nativeID="sound-on">
                  Sound
                </Text>
                <Text style={styles.hint}>Spoken replies and the game's sound effects.</Text>
              </View>
              <Switch
                value={!settings.muted}
                onValueChange={(on) => setSetting('muted', !on)}
                trackColor={{ false: COLORS.cardBorder, true: theme.accentDark }}
                thumbColor={!settings.muted ? theme.accent : COLORS.textMuted}
                accessibilityLabel="Sound"
                aria-labelledby="sound-on"
              />
            </View>
            <TouchableOpacity
              style={[styles.row, styles.divided]}
              onPress={() => void say(SAMPLE)}
              accessibilityRole="button"
              accessibilityLabel="Play a sample"
            >
              <Play size={18} color={theme.accent} />
              <Text style={[styles.label, { color: theme.accent }]}>Play a sample</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.note}>
            These voices are made by the Cap Court server. When it can't be reached, the device's own voice is used.
          </Text>

          <Text style={styles.group}>SAVED TRADES</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.label} nativeID="cap-on-saved">
                  Cap picture on saved trades
                </Text>
                <Text style={styles.hint}>
                  Each team's payroll against the cap, tax and aprons, as it stood when the trade was saved.
                </Text>
              </View>
              <Switch
                value={settings.capOnSaved}
                onValueChange={(on) => setSetting('capOnSaved', on)}
                trackColor={{ false: COLORS.cardBorder, true: theme.accentDark }}
                thumbColor={settings.capOnSaved ? theme.accent : COLORS.textMuted}
                accessibilityLabel="Cap picture on saved trades"
                aria-labelledby="cap-on-saved"
              />
            </View>
            <View style={[styles.row, styles.divided]}>
              <View style={styles.rowText}>
                <Text style={styles.label} nativeID="cap-on-share">
                  Cap picture when sharing
                </Text>
                <Text style={styles.hint}>
                  Adds the same picture to the card you share, under the trade. The card is taller with it.
                </Text>
              </View>
              <Switch
                value={settings.capOnShare}
                onValueChange={(on) => setSetting('capOnShare', on)}
                trackColor={{ false: COLORS.cardBorder, true: theme.accentDark }}
                thumbColor={settings.capOnShare ? theme.accent : COLORS.textMuted}
                accessibilityLabel="Cap picture when sharing"
                aria-labelledby="cap-on-share"
              />
            </View>
          </View>

          <Text style={styles.group}>PRIVACY</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.label} nativeID="usage-data">
                  Share anonymous usage data
                </Text>
                <Text style={styles.hint}>
                  Which screens and games are used, how they go, and errors the app runs into, to help improve it. Never
                  your name, what you say or type, or your trades.
                </Text>
              </View>
              <Switch
                value={settings.analytics}
                onValueChange={(on) => setSetting('analytics', on)}
                trackColor={{ false: COLORS.cardBorder, true: theme.accentDark }}
                thumbColor={settings.analytics ? theme.accent : COLORS.textMuted}
                accessibilityLabel="Share anonymous usage data"
                aria-labelledby="usage-data"
              />
            </View>
            <TouchableOpacity
              style={[styles.row, styles.divided]}
              onPress={() => void Linking.openURL(PRIVACY_URL).catch(() => {})}
              accessibilityRole="link"
              accessibilityLabel="Privacy policy. Opens in your browser"
            >
              <View style={styles.rowText}>
                <Text style={styles.label}>Privacy policy</Text>
                <Text style={styles.hint}>What the app handles and what it doesn't, in full.</Text>
              </View>
              <ChevronRight size={20} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          {/* An answer goes out as usage data, so the question is offered only where that is on. */}
          {ANALYTICS_AVAILABLE && settings.analytics && (
            <>
              <Text style={styles.group}>FEEDBACK</Text>
              <View style={styles.card}>
                <TouchableOpacity style={styles.row} onPress={openCheckIn} accessibilityRole="button">
                  <View style={styles.rowText}>
                    <Text style={styles.label}>How is Cap Court doing?</Text>
                    <Text style={styles.hint}>Tell us in one tap: bad, fine or good.</Text>
                  </View>
                  <ChevronRight size={20} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>
            </>
          )}

          <Text style={styles.group}>SCORE</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.label}>
                  {stats.legal} legal, {stats.illegal} not legal
                </Text>
                <Text style={styles.hint}>
                  Streak {stats.streak} · best {stats.best}. Each new trade you propose counts once; tapped fixes and
                  reopened saved trades don't.
                </Text>
              </View>
              <TouchableOpacity
                style={styles.reset}
                onPress={resetStats}
                disabled={stats.legal + stats.illegal === 0}
                accessibilityRole="button"
                accessibilityLabel="Reset the score"
              >
                <Text style={[styles.resetText, stats.legal + stats.illegal === 0 && { opacity: 0.4 }]}>Reset</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.label}>Guess the verdict</Text>
                <Text style={styles.hint}>Each level keeps its own score.</Text>
              </View>
              <TouchableOpacity
                style={styles.reset}
                onPress={resetQuiz}
                disabled={!quizPlayed}
                accessibilityRole="button"
                accessibilityLabel="Reset the guessing game score for every level"
              >
                <Text style={[styles.resetText, !quizPlayed && { opacity: 0.4 }]}>Reset</Text>
              </TouchableOpacity>
            </View>
            {LEVELS.map((level) => {
              const score = quizScores[level.id];
              const played = score.right + score.wrong;
              return (
                <View key={level.id} style={[styles.levelRow, styles.divided]}>
                  <View style={styles.levelHead}>
                    <Text style={styles.levelName}>{level.name}</Text>
                    <Text style={styles.levelTally}>
                      {played === 0
                        ? 'Not played yet'
                        : `${score.right} right, ${score.wrong} wrong · ${Math.round((score.right / played) * 100)}%`}
                    </Text>
                  </View>
                  {played > 0 && (
                    <Text style={styles.hint}>
                      Streak {score.streak} · best {score.best}
                      {level.hints > 0
                        ? ` · ${score.hints} ${score.hints === 1 ? 'hint' : 'hints'} used, ${score.unaided} right without one`
                        : ''}
                      {level.id === 'hof' ? ` · fights: ${score.wins} won, ${score.losses} lost` : ''}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>

          <GameScores
            title="Blitz"
            onReset={resetBlitz}
            lines={(level) => {
              const score = blitz[level];
              if (score.rounds === 0) return null;
              return {
                tally: `best ${score.best} ${score.best === 1 ? 'point' : 'points'}`,
                more: `${score.rounds} ${score.rounds === 1 ? 'round' : 'rounds'} · last ${score.last} · ${score.right} right, ${score.wrong} wrong in all`,
              };
            }}
          />

          <GameScores
            title="Fix the trade"
            onReset={resetFix}
            lines={(level) => {
              const score = fix[level];
              if (score.fixed + score.gaveUp === 0) return null;
              return {
                tally: `${score.fixed} fixed, ${score.gaveUp} given up`,
                more:
                  `Streak ${score.streak} · best ${score.best} · ${score.firstTry} without a wasted try · ${score.stars} ${score.stars === 1 ? 'star' : 'stars'}` +
                  (level === 'pro' || level === 'allstar'
                    ? ` · rosters shown ${score.peeks} ${score.peeks === 1 ? 'time' : 'times'}, ${score.unaided} fixed without them`
                    : ''),
              };
            }}
          />

          <GameScores
            title="Who is it?"
            onReset={resetWho}
            lines={(level) => {
              const score = who[level];
              if (score.right + score.wrong === 0) return null;
              return {
                tally: `${score.right} named, ${score.wrong} given up`,
                more: `Streak ${score.streak} · best ${score.best} · ${score.points} ${score.points === 1 ? 'point' : 'points'}`,
              };
            }}
          />

          <GameScores
            title="GM mode"
            onReset={resetGm}
            lines={(level) => {
              const score = gm[level];
              if (score.won + score.lost === 0) return null;
              return {
                tally: `${score.won} done, ${score.lost} lost`,
                more:
                  `Streak ${score.streak} · best ${score.best} · ${score.stars} ${score.stars === 1 ? 'star' : 'stars'}` +
                  (level === 'hof' ? '' : ` · ${score.hints} ${score.hints === 1 ? 'hint' : 'hints'} used`),
              };
            }}
          />

          <GameScores
            title="Higher or lower"
            onReset={resetHigher}
            lines={(level) => {
              const score = higher[level];
              if (score.right + score.wrong === 0) return null;
              return {
                tally: `best run ${score.best}`,
                more: `${score.right} right, ${score.wrong} wrong · ${score.runs} ${score.runs === 1 ? 'run' : 'runs'} finished · on ${score.streak} now`,
              };
            }}
          />

          <GameScores
            title="Cap Room"
            onReset={resetRoom}
            lines={(level) => {
              const score = room[level];
              if (score.good + score.bad === 0) return null;
              return {
                tally: `best streak ${score.best}`,
                more: `${score.stars} ${score.stars === 1 ? 'star' : 'stars'} · ${score.good} good, ${score.bad} poor or bust · on ${score.streak} now`,
              };
            }}
          />

          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.label}>Challenges: {challenge.won} won</Text>
                <Text style={styles.hint}>
                  {challenge.played === 0
                    ? 'Not played yet.'
                    : `${challenge.lost} lost, ${challenge.tied} tied · ${challenge.played} played in all · best ${challenge.best} of 10`}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.reset}
                onPress={resetChallenges}
                disabled={challenge.played === 0}
                accessibilityRole="button"
                accessibilityLabel="Reset the challenge record"
              >
                <Text style={[styles.resetText, challenge.played === 0 && { opacity: 0.4 }]}>Reset</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.label}>
                  Daily challenge: {daily.solved} solved
                </Text>
                <Text style={styles.hint}>
                  {daily.streak} {daily.streak === 1 ? 'day' : 'days'} in a row · best {daily.bestStreak}. Miss a day and
                  the run starts again.
                </Text>
              </View>
              <TouchableOpacity
                style={styles.reset}
                onPress={() => setCalendar(true)}
                accessibilityRole="button"
                accessibilityLabel="Open the calendar"
              >
                <Text style={styles.resetText}>Calendar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.reset}
                onPress={resetDaily}
                disabled={daily.solved === 0 && daily.tries === 0}
                accessibilityRole="button"
                accessibilityLabel="Reset the daily challenge record"
              >
                <Text style={[styles.resetText, daily.solved === 0 && daily.tries === 0 && { opacity: 0.4 }]}>Reset</Text>
              </TouchableOpacity>
            </View>
          </View>

          <DailyCalendar visible={calendar} onClose={() => setCalendar(false)} />

          <Text style={styles.group}>LOOK</Text>
          <View style={styles.card}>
            <TouchableOpacity style={styles.row} onPress={openTeamPicker} accessibilityRole="button">
              <View style={styles.rowText}>
                <Text style={styles.label}>Favorite team</Text>
                <Text style={styles.hint}>{theme.team ? theme.team.name : 'None: the default colors'}</Text>
              </View>
              <ChevronRight size={20} color={COLORS.textMuted} />
            </TouchableOpacity>
            <View style={[styles.block, styles.divided]}>
              <Text style={styles.label}>Colors</Text>
              <Swatches
                label="Colors"
                options={LOOKS}
                value={settings.look}
                held={career.index}
                plain={[plain.accent, plain.second]}
                onChange={(id) => setSetting('look', id)}
              />
            </View>
            <View style={[styles.block, styles.divided]}>
              <Text style={styles.label}>Orb</Text>
              <Swatches
                label="Orb"
                options={ORBS}
                value={settings.orb}
                held={career.index}
                plain={[theme.accent, theme.second]}
                onChange={(id) => setSetting('orb', id)}
              />
            </View>
            {/* The orb grows with the career; an earlier form can be kept by anyone who liked it better. */}
            <View style={[styles.block, styles.divided]}>
              <View style={styles.formHead}>
                <View style={styles.rowText}>
                  <Text style={styles.label}>Orb form</Text>
                  <Text style={styles.hint}>
                    It glows further and moves faster with each title. Latest follows your career; or keep an earlier
                    one.
                  </Text>
                </View>
                <View style={styles.formPreview}>
                  <Orb state="idle" size={44} color={theme.orb.color} second={theme.orb.second} form={orbForm} />
                </View>
              </View>
              <View style={styles.forms} accessibilityRole="radiogroup" accessibilityLabel="Orb form">
                {[null, ...TITLES.map((_, i) => i)].map((form) => {
                  const locked = form !== null && form > career.index;
                  const chosen = settings.orbForm === form;
                  const name = form === null ? 'Latest' : ORB_FORM_NAMES[form];
                  return (
                    <TouchableOpacity
                      key={String(form)}
                      style={[
                        styles.form,
                        chosen && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark },
                        locked && styles.locked,
                      ]}
                      onPress={() => setSetting('orbForm', form)}
                      disabled={locked}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: chosen, disabled: locked }}
                      accessibilityLabel={
                        form === null
                          ? `Latest: ${ORB_FORM_NAMES[career.index]}, and each new one as you earn it`
                          : locked
                            ? `${name}. Unlocks at ${TITLES[form].name}.`
                            : name
                      }
                    >
                      {locked && <Lock size={12} color={COLORS.textMuted} />}
                      <Text style={[styles.formText, chosen && { color: theme.accent }]}>{name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>
          <Text style={styles.note}>Team uses your favorite team's colors. The locked ones open as your career moves up.</Text>
        </AccentScroll>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  container: { flex: 1, paddingHorizontal: 18, width: '100%', maxWidth: CONTENT_WIDTH, alignSelf: 'center' },
  header: { paddingTop: 18, paddingBottom: 14 },
  title: { fontSize: 30, fontWeight: '700', color: COLORS.text, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },

  group: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5, marginTop: 10, marginBottom: 8 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginBottom: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
  block: { padding: 16, gap: 10 },
  divided: { borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  choice: { flexDirection: 'row', gap: 8 },
  option: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: '#1b1b20',
  },
  optionText: { fontSize: 14, fontWeight: '600', color: COLORS.textMuted },
  dropdown: { borderRadius: 12, borderWidth: 1, borderColor: COLORS.cardBorder, backgroundColor: '#1b1b20', overflow: 'hidden' },
  dropdownHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 48 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 46 },
  voiceName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  voiceDetail: { fontSize: 12, color: COLORS.textMuted, marginTop: 1 },
  note: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17, marginTop: -4, marginBottom: 12, paddingHorizontal: 4 },
  reset: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: COLORS.cardBorder },
  resetText: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  levelRow: { paddingHorizontal: 16, paddingVertical: 11 },
  levelHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  levelName: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  levelTally: { fontSize: 13, color: COLORS.textMuted, fontVariant: ['tabular-nums'], flexShrink: 1, textAlign: 'right' },
  rowText: { flex: 1, minWidth: 0 },
  formHead: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  // Room for the glow, which reaches past the ball itself.
  formPreview: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
  forms: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  form: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 40,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: '#1b1b20',
  },
  formText: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  swatch: {
    flexBasis: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: '#1b1b20',
  },
  locked: { opacity: 0.55 },
  dots: { flexDirection: 'row' },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  dotSecond: { marginLeft: -7 },
  swatchName: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  swatchLock: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  label: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  hint: { fontSize: 13, color: COLORS.textMuted, lineHeight: 18, marginTop: 3 },
});
