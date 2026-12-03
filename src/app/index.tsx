import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AccentScroll } from '../AccentScroll';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Mic,
  Palette,
  RotateCcw,
  Send,
  Square,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react-native';
import { track } from '../analytics';
import { talk, validate } from '../api';
import type { Choice, Evaluation, PendingQuestion, Suggestion, TradeProposal, TurnResult } from '../api';
import { CapPicture } from '../CapPicture';
import { useOrbForm } from '../career';
import { meetsChallenge, openDaily, recordDailyTry, useDaily } from '../daily';
import { DailyBanner } from '../DailyBanner';
import { mark } from '../feedback';
import { Logo } from '../Logo';
import { useMic } from '../mic';
import { Orb } from '../Orb';
import { PickChooser } from '../PickChooser';
import type { OrbState } from '../Orb';
import { findSaved, onOpenSaved, removeTrade, saveTrade, useSavedTrades } from '../saved';
import { DOCK_SPACE, useKeyboardVisible } from '../Dock';
import { openTeamPicker, useTheme } from '../favorite';
import { Appear, Aurora, Pop, PressScale, PulseRings, SplitText } from '../flair';
import { Scoreboard } from '../Scoreboard';
import { setSetting, useSettings } from '../settings';
import { recordTrade } from '../stats';
import { COLORS, CONTENT_WIDTH } from '../theme';
import { say, stopSpeaking, useSpeaking } from '../voice';

interface Turn {
  id: number;
  you: string;
  /** False when `you` is a tapped suggestion, not something that can be sent again as text. */
  reusable: boolean;
  reply: string;
  tone: 'valid' | 'invalid' | 'question' | 'error';
}

const EXAMPLES = [
  '"Vanderbilt to the Jazz for Josh Green"',
  '"Add Jake LaRavia"',
  '"Swap LaRavia for Hardy"',
  '"Add a 2032 Lakers first"',
];

export default function CapCourtScreen() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  // Answers to the question just asked that can be tapped: a team's picks, or teams with room.
  const [choices, setChoices] = useState<Choice[]>([]);
  // When the question wants several of them ("which 2 firsts?"): how many, and the ones marked so far.
  const [wanted, setWanted] = useState(1);
  const [marked, setMarked] = useState<string[]>([]);
  const { muted } = useSettings();

  const scrollRef = useRef<ScrollView>(null);
  const inputRef = useRef<TextInput>(null);
  // Where the up and down arrows are in the earlier entries; null while writing a new one.
  const recall = useRef<{ index: number; draft: string } | null>(null);
  const nextId = useRef(1);
  // The latest trade, read inside callbacks without re-creating them.
  const evaluationRef = useRef<Evaluation | null>(null);
  evaluationRef.current = evaluation;
  // The last "who did you mean?" that hasn't been answered yet.
  const pending = useRef<PendingQuestion | undefined>(undefined);
  const mutedRef = useRef(false);
  mutedRef.current = muted;

  useEffect(() => () => void stopSpeaking(), []);

  const respond = useCallback((you: string, reply: string, tone: Turn['tone'], reusable = true) => {
    setTurns((prev) => [...prev, { id: nextId.current++, you, reusable, reply, tone }]);
    if (!mutedRef.current) void say(reply);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
  }, []);

  const show = useCallback(
    (you: string, result: TurnResult, reusable = true, daily = reusable) => {
      pending.current = result.status === 'clarify' ? result.pending : undefined;
      setChoices(result.status === 'clarify' ? (result.options ?? []) : []);
      setWanted(result.status === 'clarify' ? (result.choose ?? 1) : 1);
      setMarked([]);
      // How often the app has to ask what was meant: a measure of how well it understands.
      if (result.status === 'clarify') track('clarify_asked', { about: result.pending?.pickYear ? 'pick' : result.pending ? 'name' : 'other' });
      if (result.status === 'validated') {
        setEvaluation(result);
        // Only a trade the user proposed scores: not a tapped fix, nor a saved trade opened again.
        // Nor does asking how a player could get to a team: that is a question, and the answer is on the screen.
        const asking = result.ways !== undefined;
        if (reusable && !asking) recordTrade(result.proposal, result.result.valid);
        // A trade spoken, typed or fixed with a tap is a try at the daily challenge; opening a saved one isn't.
        if (daily && !asking && recordDailyTry(result.proposal, result.result.valid)) mark('milestone');
        respond(you, result.reply, result.result.valid ? 'valid' : 'invalid', reusable);
      } else {
        respond(you, result.reply, 'question', reusable);
      }
    },
    [respond],
  );

  const submit = useCallback(
    async (text: string, others: string[] = []) => {
      const said = text.trim();
      if (!said) return;
      stopSpeaking();
      setBusy(true);
      setChoices([]);
      try {
        show(said, await talk(said, evaluationRef.current?.proposal, pending.current, openDaily(), others));
      } catch (e) {
        respond(said, e instanceof Error ? e.message : 'Something went wrong.', 'error');
      } finally {
        setBusy(false);
      }
    },
    [respond, show],
  );

  const applySuggestion = async (suggestion: Suggestion) => {
    stopSpeaking();
    setBusy(true);
    try {
      show(suggestion.description, await validate(suggestion.proposal, openDaily()), false, true);
    } catch (e) {
      respond(suggestion.description, e instanceof Error ? e.message : 'Something went wrong.', 'error', false);
    } finally {
      setBusy(false);
    }
  };

  /** Checks the trade again after picks were tapped in or out of it. */
  const changePicks = async (proposal: TradeProposal) => {
    stopSpeaking();
    setBusy(true);
    try {
      show('Changed the draft picks', await validate(proposal, openDaily()), false, true);
    } catch (e) {
      respond('Changed the draft picks', e instanceof Error ? e.message : 'Something went wrong.', 'error', false);
    } finally {
      setBusy(false);
    }
  };

  const theme = useTheme();
  // Leave room for the floating dock, except while the keyboard has pushed it away.
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardVisible();
  const dockRoom = keyboardUp ? 0 : DOCK_SPACE + Math.max(insets.bottom, 10);

  // ---- Saved trades ----
  const savedTrades = useSavedTrades();
  const savedCopy = evaluation ? findSaved(evaluation.proposal, savedTrades) : undefined;
  const toggleSaved = () => {
    if (!evaluation) return;
    if (savedCopy) removeTrade(savedCopy.id);
    else saveTrade(evaluation);
  };

  // A trade opened from the Saved tab replaces the conversation and is checked again.
  useEffect(
    () =>
      onOpenSaved((saved) => {
        stopSpeaking();
        pending.current = undefined;
        recall.current = null;
        setTurns([]);
        setEvaluation(null);
        setTyped('');
        setBusy(true);
        validate(saved.proposal)
          .then((result) => show('Opened a saved trade', result, false))
          .catch((e) =>
            respond('Opened a saved trade', e instanceof Error ? e.message : 'Something went wrong.', 'error', false),
          )
          .finally(() => setBusy(false));
      }),
    [respond, show],
  );

  // ---- Earlier entries ----
  /** Puts an earlier entry back in the text box, ready to edit or send again. */
  const reuse = (text: string) => {
    recall.current = null;
    setTyped(text);
    inputRef.current?.focus();
  };

  /** Up and down arrows (on a keyboard that has them) step through earlier entries. */
  const stepThroughEntries = (key: string) => {
    if (key !== 'ArrowUp' && key !== 'ArrowDown') return;
    const entries = turns.filter((t) => t.reusable && t.you).map((t) => t.you);
    if (entries.length === 0) return;
    const at = recall.current;
    if (key === 'ArrowUp') {
      const index = at ? Math.max(at.index - 1, 0) : entries.length - 1;
      recall.current = { index, draft: at ? at.draft : typed };
      setTyped(entries[index]);
    } else if (at) {
      // Past the newest entry is whatever was being written before.
      const index = at.index + 1;
      if (index >= entries.length) {
        recall.current = null;
        setTyped(at.draft);
      } else {
        recall.current = { ...at, index };
        setTyped(entries[index]);
      }
    }
  };

  // ---- Speech recognition ----

  const mic = useMic({
    onText: (text, others) => void submit(text, others),
    onProblem: (message) => respond('', message, 'error'),
  });
  const { listening, heard } = mic;

  const startListening = () => {
    stopSpeaking();
    void mic.start();
  };

  const reset = () => {
    stopSpeaking();
    mic.cancel();
    pending.current = undefined;
    setChoices([]);
    setTurns([]);
    setEvaluation(null);
    setTyped('');
  };

  const toggleMute = () => {
    if (!muted) stopSpeaking();
    setSetting('muted', !muted);
  };

  const sendTyped = () => {
    const text = typed;
    recall.current = null;
    setTyped('');
    void submit(text);
  };

  // ---- The orb: what the app is doing right now ----
  const speaking = useSpeaking();
  const orbForm = useOrbForm();
  const orbState: OrbState = listening ? 'listening' : busy ? 'thinking' : speaking ? 'speaking' : 'idle';
  const orbLabel = { idle: '', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking' }[orbState];
  const started = turns.length > 0 || evaluation !== null;
  /** A tap on the orb is a tap on the mic. */
  const tapOrb = () => (listening ? mic.stop() : startListening());
  const orbHint = listening ? 'Stop listening' : 'Speak a trade';

  const result = evaluation?.result;
  const violations = result?.issues.filter((i) => i.severity === 'violation') ?? [];
  const warnings = result?.issues.filter((i) => i.severity === 'warning') ?? [];
  // A fix for a try at today's challenge would be the answer, so none is offered until it is solved.
  const daily = useDaily();
  const dailyTry =
    !!evaluation && !!daily.challenge && daily.solvedIn === null && meetsChallenge(evaluation.proposal, daily.challenge);

  return (
    <SafeAreaView style={[styles.safe, { paddingBottom: dockRoom }]} edges={['top', 'left', 'right']}>
      <Aurora accent={theme.accent} second={theme.second} />
      <KeyboardAvoidingView
        style={styles.container}
        // Android draws edge to edge, so the window no longer shrinks for the keyboard by itself.
        behavior="padding"
      >
        {/* HEADER */}
        <View style={styles.header}>
          <View style={styles.headerText}>
            <View style={styles.titleRow}>
              <View style={styles.logo}>
                <Logo size={34} />
              </View>
              <SplitText text="Cap Court" by="letter" style={styles.title} />
              <View style={[styles.badge, { backgroundColor: theme.accent }]}>
                <Text style={[styles.badgeText, { color: theme.onAccent }]}>{theme.team?.id ?? 'NBA'}</Text>
              </View>
            </View>
            <Text style={styles.subtitle}>Talk through a trade. Get the CBA verdict.</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.iconButton}
              onPress={openTeamPicker}
              accessibilityLabel={theme.team ? `Favorite team: ${theme.team.name}. Change it` : 'Pick your favorite team'}
            >
              <Palette size={20} color={theme.team ? theme.accent : COLORS.text} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconButton}
              onPress={toggleMute}
              accessibilityLabel={muted ? 'Turn sound on' : 'Turn sound off'}
            >
              {muted ? (
                <VolumeX size={20} color={COLORS.textMuted} />
              ) : (
                <Volume2 size={20} color={COLORS.text} />
              )}
            </TouchableOpacity>
          </View>
        </View>

        <Scoreboard />
        <DailyBanner />

        {/*
          Once a trade is on screen the orb shrinks to a line, which goes while the keyboard is up.
          Starting over sits at its end: a third button in the header left no room for the team's badge on a phone.
        */}
        {started && !keyboardUp && (
          <View style={styles.orbRow}>
            <Pressable style={styles.orbRowOrb} onPress={tapOrb} accessibilityRole="button" accessibilityLabel={orbHint}>
              <Orb state={orbState} size={34} color={theme.orb.color} second={theme.orb.second} form={orbForm} />
              <Text style={styles.orbRowText}>{orbLabel || 'Tap to speak'}</Text>
            </Pressable>
            <TouchableOpacity style={styles.newTrade} onPress={reset} accessibilityRole="button" accessibilityLabel="New trade">
              <RotateCcw size={15} color={COLORS.textMuted} />
              <Text style={styles.newTradeText}>New trade</Text>
            </TouchableOpacity>
          </View>
        )}

        <AccentScroll
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {turns.length === 0 && !evaluation && (
            <View style={styles.empty}>
              {!keyboardUp && (
                <Pressable style={styles.orb} onPress={tapOrb} accessibilityRole="button" accessibilityLabel={orbHint}>
                  <Orb state={orbState} size={128} color={theme.orb.color} second={theme.orb.second} form={orbForm} />
                  <Text style={styles.orbText}>{orbLabel}</Text>
                </Pressable>
              )}
              <SplitText text="Tap the mic and say a trade" style={styles.emptyTitle} delay={350} center />
              {EXAMPLES.map((example, i) => (
                <Appear key={example} delay={900 + i * 140}>
                  <Text style={styles.emptyExample}>{example}</Text>
                </Appear>
              ))}
            </View>
          )}

          {/* CONVERSATION */}
          {turns.map((turn) => (
            <Appear key={turn.id}>
              {turn.you && turn.reusable ? (
                <TouchableOpacity
                  style={[styles.youBubble, { backgroundColor: theme.accentDark }]}
                  onPress={() => reuse(turn.you)}
                  accessibilityRole="button"
                  accessibilityLabel={`Reuse: ${turn.you}`}
                  accessibilityHint="Puts this back in the text box"
                >
                  <Text style={[styles.youText, { color: theme.onAccentDark }]}>{turn.you}</Text>
                </TouchableOpacity>
              ) : turn.you ? (
                <View style={[styles.youBubble, { backgroundColor: theme.accentDark }]}>
                  <Text style={[styles.youText, { color: theme.onAccentDark }]}>{turn.you}</Text>
                </View>
              ) : null}
              <View style={[styles.replyBubble, toneStyles[turn.tone]]}>
                <Text style={styles.replyText}>{turn.reply}</Text>
              </View>
            </Appear>
          ))}

          {/* CURRENT TRADE */}
          {evaluation && result && (
            <Appear style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardLabel}>CURRENT TRADE</Text>
                <View style={styles.cardHeaderRight}>
                  <Pop trigger={evaluation}>
                  <View style={[styles.pill, result.valid ? styles.pillValid : styles.pillInvalid]}>
                    {result.valid ? (
                      <CheckCircle2 size={14} color="#fff" />
                    ) : (
                      <XCircle size={14} color="#fff" />
                    )}
                    <Text style={styles.pillText}>{result.valid ? 'LEGAL' : 'NOT LEGAL'}</Text>
                  </View>
                  </Pop>
                  {/* Only a legal trade can be saved; one saved earlier can still be removed. */}
                  {(result.valid || savedCopy) && (
                    <TouchableOpacity
                      style={styles.saveButton}
                      onPress={toggleSaved}
                      accessibilityRole="button"
                      accessibilityLabel={savedCopy ? 'Remove from saved trades' : 'Save this trade'}
                      hitSlop={8}
                    >
                      <Bookmark
                        size={20}
                        color={savedCopy ? theme.accent : COLORS.textMuted}
                        fill={savedCopy ? theme.accent : 'none'}
                      />
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {evaluation.trade.map((leg) => (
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

              <PickChooser evaluation={evaluation} busy={busy} onChange={changePicks} />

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

              {warnings.length > 0 && (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: COLORS.warning }]}>HEADS UP</Text>
                  {warnings.map((issue, i) => (
                    <Text key={i} style={styles.bullet}>
                      • {issue.message}
                    </Text>
                  ))}
                </View>
              )}

              <CapPicture result={result} trade={evaluation.trade} />

              {result.unchecked.length > 0 && (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>NOT CHECKED</Text>
                  {result.unchecked.map((item, i) => (
                    <Text key={i} style={styles.bulletMuted}>
                      • {item}
                    </Text>
                  ))}
                </View>
              )}

              {evaluation.suggestions.length > 0 && !dailyTry && (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: theme.accent }]}>
                    {evaluation.ways
                      ? evaluation.ways === 1
                        ? 'ONE WAY TO MAKE IT WORK'
                        : `${evaluation.ways} WAYS TO MAKE IT WORK`
                      : 'TAP A FIX TO APPLY IT'}
                  </Text>
                  {evaluation.suggestions.map((suggestion, i) => (
                    <PressScale
                      key={i}
                      style={[styles.suggestion, { borderColor: theme.accentDark, backgroundColor: theme.accentSoft }]}
                      onPress={() => applySuggestion(suggestion)}
                      disabled={busy}
                      accessibilityRole="button"
                    >
                      {suggestion.lines?.length ? (
                        <>
                          {suggestion.lines.map((line, n) => (
                            <Text key={n} style={n === 0 ? styles.suggestionLead : styles.suggestionRest}>
                              {line}
                            </Text>
                          ))}
                          {suggestion.similar ? (
                            <Text style={styles.suggestionSimilar}>
                              {suggestion.similar} more like this, with other players making up the rest
                            </Text>
                          ) : null}
                        </>
                      ) : (
                        <Text style={styles.suggestionText}>{suggestion.description}</Text>
                      )}
                    </PressScale>
                  ))}
                </View>
              )}
            </Appear>
          )}

          {busy && (
            <View style={styles.busy}>
              <ActivityIndicator color={theme.accent} />
              <Text style={styles.busyText}>Checking the CBA…</Text>
            </View>
          )}
        </AccentScroll>

        {/* CONTROLS */}
        <View style={styles.dock}>
          {listening && (
            <Text style={styles.heard} numberOfLines={2}>
              {heard || 'Listening…'}
            </Text>
          )}
          {/* ANSWERS TO TAP: by the text box, so they are in reach however long the trade above is. */}
          {choices.length > 0 && !busy && !listening && (
            <View style={styles.choicesBar}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.choices}
                contentContainerStyle={styles.choicesRow}
                keyboardShouldPersistTaps="handled"
                accessibilityLabel={wanted > 1 ? `Answers to tap: choose ${wanted}` : 'Answers to tap'}
              >
                {choices.map((choice) => {
                  const on = marked.includes(choice.say);
                  return (
                    <TouchableOpacity
                      key={choice.say}
                      style={[
                        styles.choice,
                        { borderColor: theme.accentDark, backgroundColor: theme.accentSoft },
                        on && { borderColor: theme.accent, backgroundColor: theme.accent },
                      ]}
                      // One answer wanted: a tap sends it. Several: a tap marks it, and the button beside sends them together.
                      onPress={() =>
                        wanted > 1
                          ? setMarked((now) => (on ? now.filter((say) => say !== choice.say) : [...now, choice.say].slice(-wanted)))
                          : void submit(choice.say)
                      }
                      accessibilityRole={wanted > 1 ? 'checkbox' : 'button'}
                      accessibilityState={wanted > 1 ? { checked: on } : undefined}
                      accessibilityLabel={choice.detail ? `${choice.label}, ${choice.detail}` : choice.label}
                    >
                      <Text style={[styles.choiceText, { color: on ? theme.onAccent : theme.accent }]}>{choice.label}</Text>
                      {choice.detail ? (
                        <Text style={[styles.choiceDetail, on && { color: theme.onAccent }]}>{choice.detail}</Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              {wanted > 1 && (
                <TouchableOpacity
                  style={[styles.choicesDone, { backgroundColor: theme.accent }, marked.length < wanted && { opacity: 0.45 }]}
                  onPress={() => void submit(marked.join(' and '))}
                  disabled={marked.length < wanted}
                  accessibilityRole="button"
                  accessibilityLabel={marked.length < wanted ? `Choose ${wanted - marked.length} more` : `Use these ${wanted}`}
                >
                  {marked.length >= wanted && <CheckCircle2 size={16} color={theme.onAccent} />}
                  <Text style={[styles.choicesDoneText, { color: theme.onAccent }]}>
                    {marked.length < wanted ? `${marked.length} of ${wanted}` : 'Add'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
          <View style={styles.dockRow}>
            <TextInput
              ref={inputRef}
              style={styles.input}
              value={typed}
              onChangeText={(text) => {
                recall.current = null;
                setTyped(text);
              }}
              onKeyPress={(e) => stepThroughEntries(e.nativeEvent.key)}
              placeholder="Or type a trade"
              placeholderTextColor={COLORS.textMuted}
              returnKeyType="send"
              onSubmitEditing={sendTyped}
              editable={!busy}
            />
            <PulseRings
              size={56}
              color={listening ? COLORS.recording : theme.accent}
              strong={listening}
              off={busy || Boolean(typed.trim())}
            >
            {typed.trim() ? (
              <TouchableOpacity
                style={[styles.roundButton, { backgroundColor: theme.accent }]}
                onPress={sendTyped}
                disabled={busy}
                accessibilityLabel="Send"
              >
                <Send size={22} color={theme.onAccent} />
              </TouchableOpacity>
            ) : listening ? (
              <TouchableOpacity
                style={[styles.roundButton, styles.roundButtonListening]}
                onPress={mic.stop}
                accessibilityLabel="Stop listening"
              >
                <Square size={20} color="#fff" fill="#fff" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.roundButton, { backgroundColor: theme.accent }]}
                onPress={startListening}
                disabled={busy}
                accessibilityLabel="Speak a trade"
              >
                <Mic size={24} color={theme.onAccent} />
              </TouchableOpacity>
            )}
            </PulseRings>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  choicesBar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  choices: { flexGrow: 0, flexShrink: 1 },
  // Squarer than the answers beside it, so it reads as the button that sends them.
  choicesDone: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 12, flexShrink: 0 },
  choicesDoneText: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  choicesRow: { gap: 8, paddingRight: 8 },
  choice: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
  choiceText: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  choiceDetail: { fontSize: 10, color: COLORS.textMuted, marginTop: -1 },
  safe: { flex: 1, backgroundColor: COLORS.bg },
  // Centred column on wide screens; full width on a phone.
  container: { flex: 1, paddingHorizontal: 18, width: '100%', maxWidth: CONTENT_WIDTH, alignSelf: 'center' },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 18,
    paddingBottom: 14,
  },
  // Takes the room the buttons leave, so they are never pushed off a narrow screen.
  headerText: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // The drawing has empty room at its sides; pulled in so the mark lines up with the text under it.
  logo: { marginLeft: -6, marginRight: -8 },
  // Android pads text above and below by default, which pushes the letters off the middle of their row.
  title: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700',
    color: COLORS.text,
    letterSpacing: -0.5,
    includeFontPadding: false,
  },
  subtitle: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },
  badge: {
    backgroundColor: COLORS.heat,
    paddingHorizontal: 8,
    height: 18,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  badgeText: {
    color: '#fff',
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  headerActions: { flexDirection: 'row', gap: 8, marginLeft: 12 },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },

  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 20 },

  empty: { alignItems: 'center', paddingTop: 36, gap: 8 },
  orb: { alignItems: 'center', marginBottom: 6 },
  // Always takes its line, so the words under it don't jump when the state changes.
  orbText: { marginTop: 16, height: 18, fontSize: 13, fontWeight: '600', color: COLORS.textMuted, letterSpacing: 0.3 },
  orbRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingBottom: 12 },
  orbRowOrb: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  newTrade: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  newTradeText: { fontSize: 13, fontWeight: '600', color: COLORS.textMuted },
  orbRowText: { fontSize: 13, fontWeight: '600', color: COLORS.textMuted, letterSpacing: 0.3 },
  emptyTitle: { fontSize: 20, fontWeight: '700', color: COLORS.text, marginBottom: 8 },
  emptyExample: { fontSize: 15, color: COLORS.textMuted },

  youBubble: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    backgroundColor: COLORS.heatDark,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 8,
  },
  youText: { color: '#fff', fontSize: 15, lineHeight: 21 },
  replyBubble: {
    alignSelf: 'flex-start',
    maxWidth: '92%',
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    borderLeftWidth: 3,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 14,
  },
  replyText: { color: COLORS.text, fontSize: 15, lineHeight: 22 },

  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 16,
    marginTop: 4,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  cardHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  saveButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  cardLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillValid: { backgroundColor: '#052e16', borderColor: '#166534' },
  pillInvalid: { backgroundColor: '#3f1f1f', borderColor: '#7f2a2a' },
  pillText: { fontSize: 11, fontWeight: '700', color: '#fff', letterSpacing: 0.5 },

  leg: { marginBottom: 12 },
  legHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  legTeam: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  assetRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  assetName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  assetDetail: { fontSize: 13, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },

  section: { marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  sectionTitle: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textMuted,
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  bullet: { fontSize: 13, color: COLORS.text, lineHeight: 19, marginBottom: 4 },
  bulletMuted: { fontSize: 13, color: COLORS.textMuted, lineHeight: 19, marginBottom: 4 },
  suggestion: {
    borderWidth: 1,
    borderColor: COLORS.heatDark,
    backgroundColor: '#1f140e',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  suggestionText: { color: COLORS.text, fontSize: 14, lineHeight: 20 },
  suggestionLead: { fontSize: 14, fontWeight: '700', color: COLORS.text, lineHeight: 19 },
  suggestionRest: { fontSize: 13, color: COLORS.text, lineHeight: 18, marginTop: 2 },
  suggestionSimilar: { fontSize: 12, color: COLORS.textMuted, lineHeight: 16, marginTop: 4 },

  busy: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14 },
  busyText: { color: COLORS.textMuted, fontSize: 14 },

  dock: { paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  heard: { color: COLORS.recording, fontSize: 15, marginBottom: 8 },
  dockRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: {
    flex: 1,
    height: 52,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    borderRadius: 26,
    paddingHorizontal: 18,
    color: COLORS.text,
    fontSize: 15,
  },
  roundButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.heat,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundButtonListening: { backgroundColor: COLORS.recording },
});

const toneStyles = StyleSheet.create({
  valid: { borderLeftColor: COLORS.success },
  invalid: { borderLeftColor: COLORS.danger },
  question: { borderLeftColor: COLORS.warning },
  error: { borderLeftColor: COLORS.textMuted },
});
