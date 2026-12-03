/**
 * How each game on the Play tab works, in a few lines, on a card in the middle of the screen. Shown by itself the
 * first time a game is opened, and from the "?" by its title after that.
 */
import { AsyncStorage } from './storage';
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowUpDown, Briefcase, CircleDollarSign, Handshake, Swords, Target, UserSearch, CircleHelp, Flame, Gavel, Wallet, EyeOff, Lightbulb, Lock, Mic, Skull, Star, Timer, Users, Wrench, Zap } from 'lucide-react-native';
import { track } from './analytics';
import { useTheme } from './favorite';
import { PressScale } from './flair';
import type { Settings } from './settings';
import { COLORS, CONTENT_WIDTH } from './theme';

type Game = Settings['game'];

interface Rule {
  Icon: typeof Lock;
  title: string;
  text: string;
}

const RULES: Record<Game, { title: string; goal: string; rules: Rule[] }> = {
  guess: {
    title: 'Guess the verdict',
    goal: 'You are shown a made-up trade and where each team stands. Decide whether the league would allow it.',
    rules: [
      { Icon: Gavel, title: 'Make the call', text: 'Tap Legal or Not legal. The answer comes with the reasons, so each trade teaches a rule.' },
      { Icon: Flame, title: 'Streaks', text: 'Right calls in a row build a streak. One wrong call ends it.' },
      { Icon: Lightbulb, title: 'Hints', text: 'A hint points at what decides the trade without giving the answer. Hints used are counted.' },
      { Icon: Star, title: 'Levels', text: 'Each level has harder trades, fewer hints and its own score. Rookie is never close; All Star comes down to a few million.' },
      { Icon: Skull, title: 'Hall of Famer', text: 'A boss fight with no hints. Five right calls beat the boss; three wrong ones and you are out.' },
    ],
  },
  blitz: {
    title: 'Blitz',
    goal: 'Guess the verdict against the clock: score as many points as you can in 60 seconds.',
    rules: [
      { Icon: Zap, title: 'Make the call', text: 'Tap Legal or Not legal. The next trade comes up at once, with no explanation in between.' },
      { Icon: Timer, title: 'The clock', text: 'Each right call scores a point. Each wrong call takes a point back and 3 seconds off the clock, so guessing blind does not pay.' },
      { Icon: Flame, title: 'Levels', text: 'Rookie trades are one player each way and never close. Each level up brings bigger, tighter trades, and keeps its own best.' },
      { Icon: Star, title: 'Afterwards', text: 'When time is up you see your score, your best, and why each trade you missed was legal or not.' },
    ],
  },
  who: {
    title: 'Who is it?',
    goal: 'A player is described one clue at a time. Name him in as few clues as you can.',
    rules: [
      { Icon: UserSearch, title: 'The clues', text: "The first says what kind of team he is on and where he ranks on its payroll; All-Star and Hall of Fame leave his conference out of it. Then come his pay, his division, his exact salary, his team and his initials. There are six." },
      { Icon: Mic, title: 'Name him', text: 'Say or type his name. A wrong name shows the next clue, and a wrong name on the last clue ends the round. A name the app does not know, or one that fits several players, costs nothing.' },
      { Icon: Star, title: 'Points', text: 'Six points for naming him on the first clue, one fewer for each clue after it. Giving up, or missing on the last clue, scores nothing and ends your streak.' },
      { Icon: Flame, title: 'Levels', text: 'Rookie is only the best-paid stars. Each level up adds less well-paid players; Hall of Famer can be anyone on a standard contract.' },
    ],
  },
  challenge: {
    title: 'Challenge a friend',
    goal: 'Call ten trades legal or not, then send a friend a code to play the same ten and beat you.',
    rules: [
      { Icon: Swords, title: 'Start one', text: 'Pick a level and call ten trades. More right wins; if that is level, the faster time wins.' },
      { Icon: Handshake, title: 'Send it', text: 'Share gives you a short message with a code in it. Send it however you like: nothing is posted for you.' },
      { Icon: Target, title: 'Take one on', text: "Type or paste a friend's code and you get exactly the ten trades they had, with their score to beat." },
      { Icon: Lightbulb, title: 'Afterwards', text: 'You see who won, and why each trade you missed was legal or not. Then send your own result back.' },
    ],
  },
  gm: {
    title: 'GM mode',
    goal: 'A team is over a payroll line. Get it under in the trades you are given.',
    rules: [
      { Icon: Target, title: 'The mission', text: 'The card names the team, the line to get under, how much there is to cut, and how many trades you have.' },
      { Icon: Mic, title: 'Propose a trade', text: 'Say or type it, as on the Trade tab. It is checked against the team as your earlier trades have left it.' },
      { Icon: Handshake, title: 'Make it', text: 'A legal trade can be made. Making it uses one of your trades and changes the roster and payroll; a trade that is not legal costs nothing.' },
      { Icon: Lock, title: 'Off the table', text: 'Above Rookie the team will not trade its best-paid players: one on Pro, two on All Star, three on Hall of Famer. They carry a lock, and a trade with one in it is refused at no cost.' },
      { Icon: Briefcase, title: 'Stars', text: 'Three stars for doing it in as few trades as the game found possible. Run out of trades and the mission is lost.' },
      { Icon: Lightbulb, title: 'Hints and levels', text: 'A hint shows a trade that helps, and is counted. Higher levels start further over with fewer trades; Hall of Famer has no hints.' },
    ],
  },
  room: {
    title: 'Cap Room',
    goal: 'You have some cap room and some open roster spots. Fill every spot, spending as much of the room as you can without going over.',
    rules: [
      { Icon: Wallet, title: 'Sign them', text: 'Tap the players you want, one for each open spot, then Sign them. You cannot sign fewer or more.' },
      { Icon: EyeOff, title: 'Hidden pay', text: 'Nobody\'s salary is shown until you sign. Rookie gives a pay range for each player, Pro a rough price, and above that you get the name and team only.' },
      { Icon: Star, title: 'Stars', text: 'Three stars for the set that uses the most room, two for coming within a tenth of it, one for anything else that fits.' },
      { Icon: Flame, title: 'Going over', text: 'A set that costs more than the room is a bust: no stars, and your streak ends. One star ends it too.' },
      { Icon: Users, title: 'Levels', text: 'Higher levels have more spots, more players to choose from and less room to spare.' },
    ],
  },
  higher: {
    title: 'Higher or lower',
    goal: "You are shown what one player is paid this season. Say whether the next player earns more or less.",
    rules: [
      { Icon: ArrowUpDown, title: 'Make the call', text: 'Tap Higher if the second player earns more, Lower if he earns less. His salary is then shown.' },
      { Icon: Flame, title: 'The run', text: 'Get it right and he becomes the one to beat. One wrong call ends the run.' },
      { Icon: CircleDollarSign, title: 'What counts', text: "This season's salary only. No two players in a row are paid nearly the same." },
      { Icon: Star, title: 'Levels', text: 'Rookie pairs are far apart in pay; Hall of Famer pairs are almost level. Each level keeps its own best run.' },
    ],
  },
  fix: {
    title: 'Fix the trade',
    goal: 'You are shown a trade that breaks the rules, and why. Change it until it is legal.',
    rules: [
      { Icon: Lock, title: 'One player stays', text: 'The player with the lock has to stay in the deal, going to the same team. Everything else can change.' },
      { Icon: Mic, title: 'Make a change', text: 'Say or type it: "add…", "remove…" or "swap… for…". The × beside a player takes him out.' },
      { Icon: Star, title: 'Tries and stars', text: 'Each different trade you check is a try. The card says how few changes it takes: match that for three stars.' },
      { Icon: Users, title: 'Rosters', text: 'Show rosters lists who each team can send, to tap in. It counts as a hint.' },
      { Icon: Flame, title: 'Levels', text: 'Rookie shows the rosters for free and needs one change. Hall of Famer needs at least two and has no rosters.' },
      { Icon: Wrench, title: 'Stuck?', text: 'Start over puts the trade back as it was. Show a fix gives the answer and ends your streak.' },
    ],
  },
};

const seenKey = (game: Game) => `capcourt.rules.seen.${game}`;

/** The "?" button for a game, and the card it opens. */
export function HowToPlay({ game }: { game: Game }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const { title, goal, rules } = RULES[game];

  // Opens by itself the first time the game is seen on this device.
  useEffect(() => {
    let current = true;
    AsyncStorage.getItem(seenKey(game))
      .then((seen) => {
        if (current && !seen) setOpen(true);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [game]);

  const close = () => {
    setOpen(false);
    void AsyncStorage.setItem(seenKey(game), '1').catch(() => {});
  };

  return (
    <>
      <TouchableOpacity
        style={styles.button}
        onPress={() => {
          track('rules_opened', { game });
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={`How to play ${title}`}
        hitSlop={6}
      >
        <CircleHelp size={20} color={COLORS.text} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close how to play">
          {/* Taps on the sheet itself don't close it. */}
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Text style={styles.label}>HOW TO PLAY</Text>
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
            <Text style={styles.goal}>{goal}</Text>

            {rules.map(({ Icon, title: name, text }) => (
              <View key={name} style={styles.rule}>
                <View style={[styles.icon, { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]}>
                  <Icon size={15} color={theme.accent} />
                </View>
                <View style={styles.ruleText}>
                  <Text style={styles.ruleTitle}>{name}</Text>
                  <Text style={styles.ruleBody}>{text}</Text>
                </View>
              </View>
            ))}

            <PressScale
              style={[styles.done, { backgroundColor: theme.accent }]}
              onPress={close}
              accessibilityRole="button"
              accessibilityLabel="Got it"
            >
              <Text style={[styles.doneText, { color: theme.onAccent }]}>Got it</Text>
            </PressScale>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // In the middle of the screen, with a margin all round on a phone.
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 18 },
  sheet: {
    width: '100%',
    maxWidth: Math.min(CONTENT_WIDTH, 480),
    backgroundColor: COLORS.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 18,
  },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5, marginBottom: 4 },
  title: { fontSize: 22, fontWeight: '700', color: COLORS.text },
  goal: { fontSize: 14, color: COLORS.text, lineHeight: 20, marginTop: 6, marginBottom: 14 },
  rule: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  icon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  ruleText: { flex: 1 },
  ruleTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  ruleBody: { fontSize: 13, color: COLORS.textMuted, lineHeight: 18, marginTop: 1 },
  done: { alignItems: 'center', justifyContent: 'center', paddingVertical: 13, borderRadius: 999, marginTop: 6 },
  doneText: { fontSize: 15, fontWeight: '700' },
});
