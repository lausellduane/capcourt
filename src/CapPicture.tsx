import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Lock } from 'lucide-react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import type { TradeLeg, ValidationResult } from './api';
import { ZONE_NAME, capView, millions } from '../server/src/capView';
import type { CapView, Zone } from '../server/src/capView';
import { COLORS } from './theme';

export const ZONE_COLOR: Record<Zone, string> = {
  room: COLORS.success,
  over: '#38bdf8',
  tax: COLORS.warning,
  first: '#fb923c',
  second: COLORS.danger,
};

/** The lines, in the order they are drawn, with the colour of the zone that starts at each. */
export const MARKS = [
  { key: 'cap', label: 'Cap', color: ZONE_COLOR.over },
  { key: 'tax', label: 'Tax', color: ZONE_COLOR.tax },
  { key: 'first', label: '1st apron', color: ZONE_COLOR.first },
  { key: 'second', label: '2nd apron', color: ZONE_COLOR.second },
] as const;

/** Room left at either end of the bars' shared scale. */
export const PAD = 5_000_000;

/** One team's payroll on a bar, against the cap, the tax and the two aprons. */
function Bar({ view, low, high }: { view: CapView; low: number; high: number }) {
  const at = (n: number) => `${Math.max(0, Math.min(100, ((n - low) / (high - low)) * 100))}%` as const;
  const color = ZONE_COLOR[view.zone];
  const kept = Math.min(view.before, view.after);
  const moved = Math.max(view.before, view.after);
  const added = view.after > view.before;
  return (
    <View style={styles.bar}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: at(kept), backgroundColor: color, opacity: 0.45 }]} />
        {moved > kept && (
          <View
            style={[
              styles.fill,
              { left: at(kept), right: `${100 - parseFloat(at(moved))}%` },
              // Salary taken on is solid; salary shed is left as an outline.
              added ? { backgroundColor: color } : { borderWidth: 1, borderColor: color, borderStyle: 'dashed' },
            ]}
          />
        )}
      </View>
      {MARKS.map((mark) => (
        <View key={mark.key} style={[styles.mark, { left: at(view.marks[mark.key]), backgroundColor: mark.color }]} />
      ))}
    </View>
  );
}

interface Props {
  /** The check's result, or the part of one kept with a saved trade. */
  result: Pick<ValidationResult, 'teams' | 'lines'>;
  trade: TradeLeg[];
  title?: string;
  /** Replaces the divider and spacing above, where the picture isn't a section of a longer card. */
  style?: StyleProp<ViewStyle>;
}

/** Where each team's payroll ends up after the trade. */
export function CapPicture({ result, trade, title = 'CAP PICTURE AFTER THE TRADE', style }: Props) {
  // A server from before this feature sends no lines.
  if (!result.lines || result.teams.length === 0 || result.teams[0].postTradeTeamSalary === undefined) return null;

  const names: Record<string, string> = {};
  for (const leg of trade) {
    names[leg.from] = leg.fromName;
    names[leg.to] = leg.toName;
  }
  const views = result.teams.map((team) => capView(team, result.lines));

  // Every bar shares one scale, so the teams can be compared at a glance.
  const points = views.flatMap((v) => [v.before, v.after, v.marks.cap, v.marks.second]);
  const low = Math.min(...points) - PAD;
  const high = Math.max(...points) + PAD;

  return (
    <View style={style ?? styles.section}>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.legend}>
        {MARKS.map((mark) => (
          <View key={mark.key} style={styles.legendItem}>
            <View style={[styles.legendMark, { backgroundColor: mark.color }]} />
            <Text style={styles.legendText}>{mark.label}</Text>
          </View>
        ))}
      </View>

      {views.map((view) => {
        const change = view.after - view.before;
        return (
          <View
            key={view.teamId}
            style={styles.team}
            accessible
            accessibilityLabel={`${names[view.teamId] ?? view.teamId}: payroll ${millions(view.after)}, ${ZONE_NAME[view.zone]}. ${view.standing}.`}
          >
            <View style={styles.row}>
              <Text style={styles.name} numberOfLines={1}>
                {names[view.teamId] ?? view.teamId}
              </Text>
              <View style={[styles.chip, { borderColor: ZONE_COLOR[view.zone] }]}>
                <Text style={[styles.chipText, { color: ZONE_COLOR[view.zone] }]}>{ZONE_NAME[view.zone]}</Text>
              </View>
            </View>

            <View style={styles.row}>
              <Text style={styles.payroll}>
                <Text style={styles.payrollBefore}>{millions(view.before)} → </Text>
                {millions(view.after)}
              </Text>
              <Text style={styles.change}>
                {Math.abs(change) < 50_000 ? 'no change' : `${change > 0 ? '+' : '−'}${millions(change)}`}
              </Text>
            </View>

            <Bar view={view} low={low} high={high} />

            <Text style={styles.detail}>
              {view.standing}
              {view.players !== undefined ? ` · ${view.players} players` : ''}
            </Text>
            {view.zoneBefore && (
              <Text style={styles.detail}>Before the trade: {ZONE_NAME[view.zoneBefore].toLowerCase()}</Text>
            )}
            {view.hardCap && (
              <View style={styles.hardCap}>
                <Lock size={11} color={view.hardCap.isNew ? COLORS.warning : COLORS.textMuted} />
                <Text style={[styles.detail, styles.hardCapText, view.hardCap.isNew && { color: COLORS.warning }]}>
                  {view.hardCap.isNew ? 'This trade hard-caps them' : 'Hard-capped'} at the {view.hardCap.level} apron:{' '}
                  {view.hardCap.room >= 0
                    ? `${millions(view.hardCap.room)} of room left`
                    : `${millions(view.hardCap.room)} over it`}
                </Text>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.cardBorder },
  title: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.8, marginBottom: 6 },

  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendMark: { width: 3, height: 11, borderRadius: 1 },
  legendText: { fontSize: 11, color: COLORS.textMuted },

  team: { marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 },
  name: { flex: 1, fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  chipText: { fontSize: 11, fontWeight: '700' },
  payroll: { fontSize: 15, fontWeight: '600', color: COLORS.text, fontVariant: ['tabular-nums'] },
  payrollBefore: { fontWeight: '400', color: COLORS.textMuted },
  change: { fontSize: 13, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },

  bar: { height: 16, justifyContent: 'center', marginTop: 2, marginBottom: 6 },
  track: { height: 8, borderRadius: 4, backgroundColor: COLORS.cardBorder, overflow: 'hidden' },
  fill: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  mark: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, borderRadius: 1 },

  detail: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17 },
  hardCap: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  hardCapText: { flex: 1 },
});
