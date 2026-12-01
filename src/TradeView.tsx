/**
 * The parts of a trade the games show: who goes where, and where each team
 * stands before it. Shared by the games built after the first ones.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ArrowRight, Lock } from 'lucide-react-native';
import { ZONE_NAME, capBefore, millions } from '../server/src/capView';
import type { CapBefore } from '../server/src/capView';
import type { Evaluation, TradeLeg } from './api';
import { useTheme } from './favorite';
import { COLORS } from './theme';

/** Each direction of the trade, with the players and what they are paid. */
export function TradeLegs({ trade }: { trade: TradeLeg[] }) {
  const theme = useTheme();
  return (
    <>
      {trade.map((leg) => (
        <View key={`${leg.from}-${leg.to}`} style={styles.leg}>
          <View style={styles.legHeader}>
            <Text style={styles.team}>{leg.fromName}</Text>
            <ArrowRight size={15} color={theme.accent} />
            <Text style={styles.team}>{leg.toName}</Text>
          </View>
          {leg.assets.map((asset, i) => (
            <View key={i} style={styles.assetRow}>
              <Text style={styles.assetName}>{asset.label}</Text>
              {asset.detail ? <Text style={styles.assetDetail}>{asset.detail}</Text> : null}
            </View>
          ))}
        </View>
      ))}
    </>
  );
}

/** One team's place against the cap lines: its zone, how far from the lines, and any hard cap. */
export function Standing({ name, before, payroll = true }: { name: string; before: CapBefore; payroll?: boolean }) {
  return (
    <View style={styles.standing}>
      <View style={styles.standingRow}>
        <Text style={styles.team}>{name}</Text>
        <Text style={styles.zone}>{ZONE_NAME[before.zone]}</Text>
      </View>
      <Text style={styles.detail}>
        {payroll ? `Payroll ${millions(before.payroll)} · ` : ''}
        {before.standing}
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
}

/** Where every team in a trade stands before it. */
export function TeamsBefore({ trade }: { trade: Pick<Evaluation, 'trade' | 'result'> }) {
  const names: Record<string, string> = {};
  for (const leg of trade.trade) {
    names[leg.from] = leg.fromName;
    names[leg.to] = leg.toName;
  }
  return (
    <>
      {trade.result.teams.map((team) => (
        <Standing key={team.teamId} name={names[team.teamId] ?? team.teamId} before={capBefore(team, trade.result.lines)} />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  leg: { marginBottom: 12 },
  legHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  team: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  assetRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  assetName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  assetDetail: { fontSize: 13, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },
  standing: { marginBottom: 10 },
  standingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 2 },
  zone: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  detail: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17, flexShrink: 1 },
  hardCap: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
});
