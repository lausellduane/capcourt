/**
 * Draft picks in the trade on screen: a line saying who gets what, and a sheet
 * that lists each team's picks to tap in or out. The trade is checked again
 * when the sheet is closed with changes.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Lock, Ticket } from 'lucide-react-native';
import { teamPicks } from './api';
import type { Evaluation, HeldPick, TradeProposal } from './api';
import { useTheme } from './favorite';
import { PressScale } from './flair';
import { COLORS, CONTENT_WIDTH } from './theme';

type Transfer = TradeProposal['transfers'][number];
interface PickMove {
  from: string;
  to: string;
  year: number;
  round: 1 | 2;
  originalTeam: string;
}

const picksIn = (proposal: TradeProposal): PickMove[] =>
  proposal.transfers.flatMap((t) =>
    t.asset.kind === 'pick'
      ? [{ from: t.from, to: t.to, year: t.asset.year, round: t.asset.round, originalTeam: t.asset.originalTeam }]
      : [],
  );

const count = (n: number, one: string) => `${n === 1 ? 'a' : n} ${one}${n === 1 ? '' : 's'}`;

/** "Utah Jazz get 2 firsts and a second", one sentence for each team receiving picks. */
export function draftCapital(proposal: TradeProposal, names: Record<string, string>): string[] {
  const got = new Map<string, { firsts: number; seconds: number }>();
  for (const pick of picksIn(proposal)) {
    const tally = got.get(pick.to) ?? { firsts: 0, seconds: 0 };
    if (pick.round === 1) tally.firsts++;
    else tally.seconds++;
    got.set(pick.to, tally);
  }
  return [...got.entries()].map(([team, { firsts, seconds }]) => {
    const parts = [...(firsts ? [count(firsts, 'first')] : []), ...(seconds ? [count(seconds, 'second')] : [])];
    return `${names[team] ?? team} get ${parts.join(' and ')}`;
  });
}

interface Props {
  evaluation: Evaluation;
  busy: boolean;
  /** Checks the trade again with the picks changed. */
  onChange: (proposal: TradeProposal) => void;
}

export function PickChooser({ evaluation, busy, onChange }: Props) {
  const theme = useTheme();
  const { proposal } = evaluation;
  const [open, setOpen] = useState(false);

  const names = useMemo(() => {
    const map: Record<string, string> = {};
    for (const leg of evaluation.trade) {
      map[leg.from] = leg.fromName;
      map[leg.to] = leg.toName;
    }
    return map;
  }, [evaluation.trade]);
  const teams = useMemo(() => [...new Set(proposal.transfers.flatMap((t) => [t.from, t.to]))], [proposal]);
  const summary = draftCapital(proposal, names);

  return (
    <>
      <TouchableOpacity
        style={styles.row}
        onPress={() => setOpen(true)}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={`Draft picks. ${summary.length > 0 ? `${summary.join('. ')}.` : 'None in this trade.'} Opens the pick chooser.`}
      >
        <Ticket size={16} color={theme.accent} />
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>DRAFT PICKS</Text>
          <Text style={styles.rowSummary}>{summary.length > 0 ? summary.join(' · ') : 'None in this trade'}</Text>
        </View>
        <Text style={[styles.rowAction, { color: theme.accent }]}>{summary.length > 0 ? 'Change' : 'Add'}</Text>
      </TouchableOpacity>
      {open && (
        <Sheet
          proposal={proposal}
          teams={teams}
          names={names}
          onClose={() => setOpen(false)}
          onDone={(next) => {
            setOpen(false);
            onChange(next);
          }}
        />
      )}
    </>
  );
}

interface SheetProps {
  proposal: TradeProposal;
  teams: string[];
  names: Record<string, string>;
  onClose: () => void;
  onDone: (proposal: TradeProposal) => void;
}

function Sheet({ proposal, teams, names, onClose, onDone }: SheetProps) {
  const theme = useTheme();
  const [held, setHeld] = useState<Record<string, HeldPick[]> | null>(null);
  const [problem, setProblem] = useState('');
  const [moves, setMoves] = useState<PickMove[]>(() => picksIn(proposal));
  // Where each team's newly tapped picks go; with two teams there is only the other one.
  const [dest, setDest] = useState<Record<string, string>>(() =>
    Object.fromEntries(teams.map((team) => [team, teams.find((other) => other !== team) ?? team])),
  );

  useEffect(() => {
    let live = true;
    teamPicks(teams)
      .then((picks) => live && setHeld(picks))
      .catch((e) => live && setProblem(e instanceof Error ? e.message : 'Something went wrong.'));
    return () => {
      live = false;
    };
  }, [teams]);

  const same = (move: PickMove, team: string, pick: HeldPick) =>
    move.from === team && move.year === pick.year && move.round === pick.round && move.originalTeam === pick.originalTeam;
  const toggle = (team: string, pick: HeldPick) =>
    setMoves((now) =>
      now.some((move) => same(move, team, pick))
        ? now.filter((move) => !same(move, team, pick))
        : [...now, { from: team, to: dest[team], year: pick.year, round: pick.round, originalTeam: pick.originalTeam }],
    );

  const before = picksIn(proposal);
  const key = (move: PickMove) => `${move.from}>${move.to}:${move.year}:${move.round}:${move.originalTeam}`;
  const changed = moves.length !== before.length || moves.some((move) => !before.some((old) => key(old) === key(move)));
  const done = () => {
    const rest = proposal.transfers.filter((t) => t.asset.kind !== 'pick');
    const picks: Transfer[] = moves.map((move) => ({
      from: move.from,
      to: move.to,
      asset: { kind: 'pick', year: move.year, round: move.round, originalTeam: move.originalTeam },
    }));
    onDone({ ...proposal, transfers: [...rest, ...picks] });
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close the pick chooser">
        {/* Taps on the sheet itself don't close it. */}
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.label}>DRAFT PICKS</Text>
          <Text style={styles.title} accessibilityRole="header">
            Tap a pick to add or remove it
          </Text>

          {problem ? (
            <Text style={styles.terms}>{problem}</Text>
          ) : !held ? (
            <View style={styles.waiting}>
              <ActivityIndicator color={theme.accent} />
            </View>
          ) : (
            <ScrollView style={styles.teams}>
              {teams.map((team) => {
                const picks = held[team] ?? [];
                const others = teams.filter((other) => other !== team);
                const chosen = moves.filter((move) => move.from === team);
                return (
                  <View key={team} style={styles.team}>
                    <Text style={styles.teamName}>{names[team] ?? team}</Text>
                    {others.length > 1 && (
                      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={`Where ${names[team]} picks go`}>
                        <Text style={styles.round}>TO</Text>
                        {others.map((other) => {
                          const on = dest[team] === other;
                          return (
                            <TouchableOpacity
                              key={other}
                              style={[styles.chip, on && { backgroundColor: theme.accentSoft, borderColor: theme.accentDark }]}
                              onPress={() => setDest({ ...dest, [team]: other })}
                              accessibilityRole="radio"
                              accessibilityState={{ checked: on }}
                              accessibilityLabel={names[other] ?? other}
                            >
                              <Text style={[styles.chipText, on && { color: theme.accent }]}>{other}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                    {([1, 2] as const).map((round) => {
                      const ofRound = picks.filter((pick) => pick.round === round);
                      if (ofRound.length === 0) return null;
                      return (
                        <View key={round} style={styles.chips}>
                          <Text style={styles.round}>{round === 1 ? 'FIRSTS' : 'SECONDS'}</Text>
                          {ofRound.map((pick) => {
                            const on = chosen.some((move) => same(move, team, pick));
                            const blocked = Boolean(pick.blocked) && !on;
                            const via = pick.originalTeam === team ? '' : ` ${pick.originalTeam}`;
                            return (
                              <TouchableOpacity
                                key={`${pick.year}-${pick.originalTeam}`}
                                style={[
                                  styles.chip,
                                  on && { backgroundColor: theme.accent, borderColor: theme.accent },
                                  blocked && styles.blocked,
                                ]}
                                onPress={() => toggle(team, pick)}
                                disabled={blocked}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: on, disabled: blocked }}
                                accessibilityLabel={`${pick.year} ${round === 1 ? 'first' : 'second'}${via ? `, from ${pick.originalTeam}` : ''}${
                                  pick.blocked ? `. ${pick.blocked}` : pick.terms ? '. Conditional.' : ''
                                }`}
                              >
                                {blocked && <Lock size={11} color={COLORS.textMuted} />}
                                <Text style={[styles.chipText, on && { color: theme.onAccent }]}>
                                  {pick.year}
                                  {via}
                                  {pick.terms && !pick.blocked ? '*' : ''}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      );
                    })}
                    {picks.length === 0 && <Text style={styles.terms}>No picks on record for this team.</Text>}
                    {/* What a chosen pick depends on, so nobody trades for one without knowing. */}
                    {chosen.map((move) => {
                      const pick = picks.find((p) => same(move, team, p));
                      return pick?.terms ? (
                        <Text key={key(move)} style={styles.terms}>
                          {move.year} {move.round === 1 ? 'first' : 'second'}
                          {move.originalTeam === team ? '' : ` (${move.originalTeam})`}: {pick.terms}
                        </Text>
                      ) : null;
                    })}
                  </View>
                );
              })}
              <Text style={styles.footnote}>
                * Conditional: it depends on protections or a swap. A lock means it can't be traded: promised elsewhere,
                frozen, or too far out.
              </Text>
            </ScrollView>
          )}

          <View style={styles.buttons}>
            <TouchableOpacity style={styles.cancel} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel">
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <PressScale
              style={[styles.done, { backgroundColor: theme.accent }, !changed && { opacity: 0.5 }]}
              onPress={done}
              disabled={!changed}
              accessibilityRole="button"
              accessibilityLabel="Check the trade"
            >
              <Text style={[styles.doneText, { color: theme.onAccent }]}>Check the trade</Text>
            </PressScale>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.cardBorder,
    minHeight: 48,
  },
  rowText: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.8 },
  rowSummary: { fontSize: 13, color: COLORS.text, lineHeight: 18, marginTop: 1 },
  rowAction: { fontSize: 13, fontWeight: '700' },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 18 },
  sheet: {
    width: '100%',
    maxWidth: Math.min(CONTENT_WIDTH, 520),
    maxHeight: '100%',
    backgroundColor: COLORS.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: 18,
  },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1.5, marginBottom: 4 },
  title: { fontSize: 20, fontWeight: '700', color: COLORS.text, marginBottom: 12 },
  waiting: { paddingVertical: 36, alignItems: 'center' },
  teams: { flexGrow: 0, flexShrink: 1 },
  team: { marginBottom: 16 },
  teamName: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 8 },
  round: { width: 62, fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 11,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: '#1b1b20',
  },
  chipText: { fontSize: 13, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  blocked: { opacity: 0.45 },
  terms: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17, marginBottom: 4 },
  footnote: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17, marginBottom: 4 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  cancel: {
    minHeight: 46,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  cancelText: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  done: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 999 },
  doneText: { fontSize: 15, fontWeight: '700' },
});
