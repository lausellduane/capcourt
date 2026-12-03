/**
 * Guess the verdict: a made-up trade is shown with where each team stands,
 * the player calls it legal or not, and the rules engine's answer is revealed
 * with its reasons.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AccentScroll } from '../AccentScroll';
import { BlitzGame } from '../BlitzGame';
import { ChallengeGame } from '../ChallengeGame';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, CheckCircle2, Flame, Heart, Lightbulb, Lock, Skull, XCircle } from 'lucide-react-native';
import { ZONE_NAME, capBefore, millions } from '../../server/src/capView';
import { LEVELS, levelOf } from '../../server/src/levels';
import { quiz } from '../api';
import type { Evaluation } from '../api';
import { CapPicture } from '../CapPicture';
import { DOCK_SPACE } from '../Dock';
import { useTheme } from '../favorite';
import { FixGame } from '../FixGame';
import { GameSwitch } from '../GameSwitch';
import { GmGame } from '../GmGame';
import { HigherGame } from '../HigherGame';
import { RoomGame } from '../RoomGame';
import { WhoGame } from '../WhoGame';
import { HowToPlay } from '../HowToPlay';
import { mark } from '../feedback';
import { Appear, Aurora, Confetti, Ember, Flash, Pop, PressScale, Reveal, SplitText } from '../flair';
import { isMilestone, recordFight, recordGuess, recordHint, useQuizScore } from '../quiz';
import { QuizScoreboard } from '../Scoreboard';
import { setSetting, useSettings } from '../settings';
import { COLORS, CONTENT_WIDTH } from '../theme';

/** Hall of Famer's own colours: it should look like the level that bites. */
const HOT = '#ef4444';
const GOLD = '#f59e0b';

// Hall of Famer is a boss fight: call enough trades right to beat the boss before running out of lives.
const BOSS = 'The Second Apron';
const BOSS_HEALTH = 5;
const LIVES = 3;

interface BossBarProps {
  health: number;
  lives: number;
  /** Changes each time the boss or the player is hit, to make that side flinch. */
  bossHit: number;
  playerHit: number;
  wins: number;
  losses: number;
}

/** The fight so far: the boss's health, and the lives the player has left. */
function BossBar({ health, lives, bossHit, playerHit, wins, losses }: BossBarProps) {
  return (
    <View
      style={styles.boss}
      accessible
      accessibilityLabel={`Boss fight against ${BOSS}. Boss health ${health} of ${BOSS_HEALTH}. You have ${lives} of ${LIVES} lives. ${wins} won, ${losses} lost.`}
    >
      <View style={styles.bossRow}>
        <Skull size={15} color={HOT} />
        <Text style={styles.bossName}>{BOSS.toUpperCase()}</Text>
        <View style={styles.spacer} />
        <Text style={styles.bossRecord}>
          {wins} won · {losses} lost
        </Text>
      </View>
      <Pop trigger={bossHit}>
        <View style={styles.health}>
          {Array.from({ length: BOSS_HEALTH }, (_, i) => (
            <View key={i} style={[styles.healthPip, i < health && styles.healthPipFull]} />
          ))}
        </View>
      </Pop>
      <View style={styles.bossRow}>
        <Text style={styles.livesLabel}>YOU</Text>
        <Pop trigger={playerHit}>
          <View style={styles.lives}>
            {Array.from({ length: LIVES }, (_, i) => (
              <Heart key={i} size={16} color={i < lives ? HOT : '#3f1f1f'} fill={i < lives ? HOT : 'none'} />
            ))}
          </View>
        </Pop>
      </View>
    </View>
  );
}

/** The Play tab: whichever game was last chosen. */
export default function PlayScreen() {
  const { game } = useSettings();
  switch (game) {
    case 'blitz':
      return <BlitzGame />;
    case 'who':
      return <WhoGame />;
    case 'fix':
      return <FixGame />;
    case 'challenge':
      return <ChallengeGame />;
    case 'higher':
      return <HigherGame />;
    case 'gm':
      return <GmGame />;
    case 'room':
      return <RoomGame />;
    default:
      return <GuessGame />;
  }
}

function GuessGame() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const dockRoom = DOCK_SPACE + Math.max(insets.bottom, 10);

  const [question, setQuestion] = useState<(Evaluation & { hints?: string[] }) | null>(null);
  // How many of this trade's hints have been shown.
  const [hintsShown, setHintsShown] = useState(0);
  // Each answer flips the card; a right one throws confetti and a wrong one shakes it.
  const [flips, setFlips] = useState(0);
  const [cheers, setCheers] = useState(0);
  const [misses, setMisses] = useState(0);
  const level = levelOf(useSettings().level);
  const { streak, wins, losses } = useQuizScore(level.id);
  const fierce = level.id === 'hof';
  // The boss fight, on the level that has one.
  const [bossHealth, setBossHealth] = useState(BOSS_HEALTH);
  const [lives, setLives] = useState(LIVES);
  const fight = !fierce ? 'none' : bossHealth === 0 ? 'won' : lives === 0 ? 'lost' : 'on';
  const [guess, setGuess] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const next = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const fresh = await quiz(level.id);
      setGuess(null);
      setHintsShown(0);
      setQuestion(fresh);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }, [level.id]);

  useEffect(() => {
    void next();
  }, [next]);

  const answer = (legal: boolean) => {
    if (!question || guess !== null) return;
    setGuess(legal);
    const right = legal === question.result.valid;
    const now = recordGuess(level.id, right, hintsShown > 0);
    setFlips((n) => n + 1);
    if (right) setCheers((n) => n + 1);
    else setMisses((n) => n + 1);
    // In a boss fight a right call hurts the boss and a wrong one costs a life.
    const beaten = fierce && right && bossHealth === 1;
    const out = fierce && !right && lives === 1;
    if (fierce && right) setBossHealth((n) => n - 1);
    if (fierce && !right) setLives((n) => n - 1);
    if (beaten || out) recordFight(level.id, beaten);
    mark(!right ? 'wrong' : beaten || isMilestone(now) ? 'milestone' : 'right');
  };

  /** On to the next trade; after a fight ends, a new fight. */
  const advance = () => {
    if (fight === 'won' || fight === 'lost') {
      setBossHealth(BOSS_HEALTH);
      setLives(LIVES);
    }
    void next();
  };

  const hints = question?.hints ?? [];
  const showHint = () => {
    if (hintsShown >= hints.length) return;
    setHintsShown(hintsShown + 1);
    recordHint(level.id);
  };

  const names: Record<string, string> = {};
  for (const leg of question?.trade ?? []) {
    names[leg.from] = leg.fromName;
    names[leg.to] = leg.toName;
  }
  const answered = guess !== null;
  const correct = answered && question !== null && guess === question.result.valid;
  const milestone = correct && isMilestone(streak);
  const nextLabel = fight === 'won' ? 'Fight again' : fight === 'lost' ? 'Try again' : 'Next trade';
  const violations = question?.result.issues.filter((i) => i.severity === 'violation') ?? [];

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <Aurora accent={fierce ? HOT : theme.accent} second={fierce ? GOLD : theme.second} />
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <SplitText text="Guess the verdict" by="letter" style={styles.title} stagger={30} />
            <Text style={styles.subtitle}>Would the league allow this trade? Make the call.</Text>
          </View>
          <HowToPlay game="guess" />
        </View>
        <GameSwitch />

        {/* Changing level deals a new trade; each level keeps its own score. */}
        <View style={styles.levels} accessibilityRole="radiogroup" accessibilityLabel="Difficulty">
          {LEVELS.map((option) => {
            const chosen = option.id === level.id;
            const hot = option.id === 'hof';
            return (
              <TouchableOpacity
                key={option.id}
                style={[
                  styles.level,
                  chosen && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark },
                  hot && styles.levelHot,
                  hot && chosen && styles.levelHotChosen,
                ]}
                onPress={() => setSetting('level', option.id)}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen }}
                accessibilityLabel={`${option.name}. ${option.about}`}
              >
                {hot && <Flame size={13} color={chosen ? '#fff' : HOT} fill={chosen ? '#fff' : 'none'} />}
                <Text
                  style={[styles.levelText, chosen && { color: theme.accent }, hot && { color: chosen ? '#fff' : HOT }]}
                  numberOfLines={1}
                >
                  {option.short}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {/* Above the scrolling part, so once a trade is answered the next is one tap away wherever the page is. */}
        <View style={styles.aboutRow}>
          <Text style={[styles.levelAbout, fierce && styles.levelAboutHot]}>
            {level.short === level.name ? '' : `${level.name}: `}
            {level.about}
          </Text>
          {answered && (
            <TouchableOpacity
              style={[styles.nextSmall, { borderColor: theme.accentDark, backgroundColor: theme.accentSoft }, loading && { opacity: 0.6 }]}
              onPress={advance}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel={nextLabel}
              hitSlop={6}
            >
              <Text style={[styles.nextSmallText, { color: theme.accent }]}>{nextLabel}</Text>
              <ArrowRight size={14} color={theme.accent} />
            </TouchableOpacity>
          )}
        </View>

        <QuizScoreboard level={level.id} />
        {fierce && (
          <BossBar
            health={bossHealth}
            lives={lives}
            bossHit={cheers}
            playerHit={misses}
            wins={wins}
            losses={losses}
          />
        )}

        <AccentScroll contentContainerStyle={{ paddingBottom: dockRoom + 12 }}>
          {error ? (
            <View style={styles.card}>
              <Text style={styles.body}>{error}</Text>
              <TouchableOpacity style={styles.retry} onPress={next} accessibilityRole="button">
                <Text style={styles.retryText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : !question ? (
            <View style={styles.waiting}>
              <ActivityIndicator color={theme.accent} />
            </View>
          ) : (
            <Appear key={JSON.stringify(question.proposal.transfers)}>
            <Reveal flip={flips} shake={misses} strength={level.sting} style={[styles.card, fierce && styles.cardHot]}>
              {fierce && <Ember color={HOT} />}
              {/* The harder levels flash red on a miss as well. */}
              {level.sting >= 3 && <Flash trigger={misses} color={HOT} />}
              <Text style={styles.cardLabel}>THE TRADE</Text>
              {question.trade.map((leg) => (
                <View key={`${leg.from}-${leg.to}`} style={styles.leg}>
                  <View style={styles.legHeader}>
                    <Text style={styles.legTeam}>{leg.fromName}</Text>
                    <ArrowRight size={15} color={theme.accent} />
                    <Text style={styles.legTeam}>{leg.toName}</Text>
                  </View>
                  {leg.assets.map((asset, i) => (
                    <View key={i} style={styles.assetRow}>
                      <Text style={styles.assetName}>{asset.label}</Text>
                      {asset.detail ? <Text style={styles.assetDetail}>{asset.detail}</Text> : null}
                    </View>
                  ))}
                </View>
              ))}

              {/* What the player needs to work it out, until the answer shows the full picture. */}
              {!answered && (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>BEFORE THE TRADE</Text>
                  {question.result.teams.map((team) => {
                    const before = capBefore(team, question.result.lines);
                    return (
                      <View key={team.teamId} style={styles.team}>
                        <View style={styles.teamRow}>
                          <Text style={styles.legTeam}>{names[team.teamId] ?? team.teamId}</Text>
                          <Text style={styles.zone}>{ZONE_NAME[before.zone]}</Text>
                        </View>
                        <Text style={styles.detail}>
                          Payroll {millions(before.payroll)} · {before.standing}
                          {before.players !== undefined ? ` · ${before.players} players` : ''}
                        </Text>
                        {before.hardCap && (
                          <View style={styles.hardCap}>
                            <Lock size={11} color={COLORS.textMuted} />
                            <Text style={styles.detail}>
                              Hard-capped at the {before.hardCap.level} apron: {millions(before.hardCap.room)} of room
                            </Text>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}

              {!answered && hints.length > 0 && (
                <View style={styles.hints}>
                  {hints.slice(0, hintsShown).map((hint, i) => (
                    <Appear key={i} style={styles.hint}>
                      <Lightbulb size={14} color={COLORS.warning} />
                      <Text style={styles.hintText}>{hint}</Text>
                    </Appear>
                  ))}
                  {hintsShown < hints.length && (
                    <TouchableOpacity
                      style={styles.hintButton}
                      onPress={showHint}
                      accessibilityRole="button"
                      accessibilityLabel={hintsShown === 0 ? 'Show a hint' : 'Show another hint'}
                    >
                      <Lightbulb size={15} color={COLORS.warning} />
                      <Text style={styles.hintButtonText}>
                        {hintsShown === 0 ? 'Need a hint?' : 'One more hint'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {!answered ? (
                <View style={styles.choices}>
                  <PressScale
                    style={[styles.choice, styles.legal]}
                    onPress={() => answer(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Legal"
                  >
                    <CheckCircle2 size={18} color="#fff" />
                    <Text style={styles.choiceText}>Legal</Text>
                  </PressScale>
                  <PressScale
                    style={[styles.choice, styles.notLegal]}
                    onPress={() => answer(false)}
                    accessibilityRole="button"
                    accessibilityLabel="Not legal"
                  >
                    <XCircle size={18} color="#fff" />
                    <Text style={styles.choiceText}>Not legal</Text>
                  </PressScale>
                </View>
              ) : (
                <>
                  {/* Thrown from the verdict, mid-card, so the pieces stay inside the scrolling area. More as the streak grows. */}
                  {correct && (
                    <View>
                      <Confetti
                        trigger={cheers}
                        colors={fierce ? [HOT, GOLD, '#ffffff', '#fde68a'] : [theme.accent, theme.second, '#ffffff', COLORS.success]}
                        count={fight === 'won' ? 120 : milestone ? 90 : Math.min(24 + streak * 6, 60)}
                      />
                    </View>
                  )}
                  <Pop trigger={question}>
                    <View style={[styles.verdict, correct ? styles.verdictRight : styles.verdictWrong]}>
                      {correct ? <CheckCircle2 size={20} color={COLORS.success} /> : <XCircle size={20} color={COLORS.danger} />}
                      <View style={styles.verdictText}>
                        <Text style={styles.verdictTitle}>
                          {fight === 'won'
                            ? 'Boss defeated'
                            : fight === 'lost'
                              ? 'Defeated'
                              : fierce
                                ? correct
                                  ? 'A hit'
                                  : 'You take a hit'
                                : correct
                                  ? 'Good call'
                                  : 'Not this time'}
                        </Text>
                        {fight === 'won' && <Text style={styles.body}>{BOSS} falls. You made every call that mattered.</Text>}
                        {fight === 'lost' && <Text style={styles.body}>Out of lives. {BOSS} still stands.</Text>}
                        {milestone && (
                          <View style={styles.milestone}>
                            <Flame size={14} color={theme.accent} fill={theme.accent} />
                            <Text style={[styles.milestoneText, { color: theme.accent }]}>{streak} in a row</Text>
                          </View>
                        )}
                        <Text style={styles.body}>
                          {question.result.valid ? 'This trade is legal.' : 'This trade is not legal.'}
                        </Text>
                      </View>
                    </View>
                  </Pop>

                  {violations.length > 0 && (
                    <View style={styles.section}>
                      <Text style={[styles.sectionTitle, { color: COLORS.danger }]}>WHY IT FAILS</Text>
                      {violations.map((issue, i) => (
                        <Text key={i} style={styles.bullet}>
                          • {issue.message}
                        </Text>
                      ))}
                    </View>
                  )}

                  {(question.why?.length ?? 0) > 0 && (
                    <View style={styles.section}>
                      <Text style={[styles.sectionTitle, { color: COLORS.success }]}>WHY IT WORKS</Text>
                      {question.why!.map((reason, i) => (
                        <Text key={i} style={styles.bullet}>
                          • {reason}
                        </Text>
                      ))}
                    </View>
                  )}

                  <CapPicture result={question.result} trade={question.trade} />

                  <PressScale
                    style={[styles.next, { backgroundColor: theme.accent }, loading && { opacity: 0.6 }]}
                    onPress={advance}
                    disabled={loading}
                    accessibilityRole="button"
                    accessibilityLabel={nextLabel}
                  >
                    <Text style={[styles.nextText, { color: theme.onAccent }]}>{nextLabel}</Text>
                    <ArrowRight size={18} color={theme.onAccent} />
                  </PressScale>
                </>
              )}
            </Reveal>
            </Appear>
          )}
        </AccentScroll>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  container: { flex: 1, paddingHorizontal: 18, width: '100%', maxWidth: CONTENT_WIDTH, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 18, paddingBottom: 14 },
  // Takes the room the button leaves, so it is never pushed off a narrow screen.
  headerText: { flex: 1, minWidth: 0 },
  title: { fontSize: 30, fontWeight: '700', color: COLORS.text, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },

  levels: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  level: {
    flex: 1,
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  levelText: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  boss: {
    gap: 8,
    padding: 12,
    marginBottom: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#7f1d1d',
    backgroundColor: '#170b0b',
  },
  bossRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bossName: { fontSize: 13, fontWeight: '900', color: '#fff', letterSpacing: 1.6 },
  bossRecord: { fontSize: 12, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },
  spacer: { flex: 1 },
  health: { flexDirection: 'row', gap: 4 },
  healthPip: { flex: 1, height: 12, borderRadius: 3, backgroundColor: '#3f1f1f' },
  healthPipFull: { backgroundColor: HOT },
  livesLabel: { fontSize: 10, fontWeight: '800', color: COLORS.textMuted, letterSpacing: 1.2 },
  lives: { flexDirection: 'row', gap: 4 },
  levelHot: { borderColor: '#7f1d1d', backgroundColor: '#1f0a0a' },
  levelHotChosen: { borderColor: HOT, backgroundColor: '#b91c1c' },
  levelAboutHot: { color: HOT, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  cardHot: { borderColor: '#7f1d1d', backgroundColor: '#170b0b' },
  levelAbout: { flex: 1, fontSize: 12, color: COLORS.textMuted },
  milestone: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 2 },
  milestoneText: { fontSize: 13, fontWeight: '800' },

  waiting: { paddingTop: 60, alignItems: 'center' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 16,
  },
  cardLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5, marginBottom: 12 },
  // Tall enough for the button whether or not it is showing, so nothing below jumps when it appears.
  aboutRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32, marginBottom: 8 },
  nextSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  nextSmallText: { fontSize: 13, fontWeight: '700' },
  body: { fontSize: 14, color: COLORS.text, lineHeight: 20 },

  leg: { marginBottom: 12 },
  legHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  legTeam: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  assetRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  assetName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  assetDetail: { fontSize: 13, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },

  section: { marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  sectionTitle: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.8, marginBottom: 6 },
  bullet: { fontSize: 13, color: COLORS.text, lineHeight: 19, marginBottom: 4 },
  team: { marginBottom: 10 },
  teamRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 2 },
  zone: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  detail: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17, flexShrink: 1 },
  hardCap: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },

  hints: { marginTop: 4, gap: 8 },
  hint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#5c4a12',
    backgroundColor: '#2a2208',
  },
  hintText: { flex: 1, fontSize: 13, color: COLORS.text, lineHeight: 18 },
  hintButton: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6, paddingRight: 8 },
  hintButtonText: { fontSize: 13, fontWeight: '600', color: COLORS.warning },

  choices: { flexDirection: 'row', gap: 10, marginTop: 10 },
  choice: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  legal: { backgroundColor: '#052e16', borderColor: '#166534' },
  notLegal: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  choiceText: { fontSize: 16, fontWeight: '700', color: '#fff' },

  verdict: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 4,
  },
  verdictRight: { backgroundColor: '#052e16', borderColor: '#166534' },
  verdictWrong: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  verdictText: { flex: 1 },
  verdictTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginBottom: 1 },

  next: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 999,
    marginTop: 14,
  },
  nextText: { fontSize: 15, fontWeight: '700' },
  retry: { alignSelf: 'flex-start', marginTop: 12, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: COLORS.cardBorder },
  retryText: { fontSize: 14, fontWeight: '600', color: COLORS.text },
});
