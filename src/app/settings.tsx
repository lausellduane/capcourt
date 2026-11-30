import React, { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronDown, ChevronRight, ChevronUp, Play } from 'lucide-react-native';
import { DOCK_SPACE } from '../Dock';
import { openTeamPicker, useTheme } from '../favorite';
import { Aurora, SplitText } from '../flair';
import { setSetting, useSettings } from '../settings';
import { COLORS, CONTENT_WIDTH } from '../theme';
import { VOICE_KINDS, VOICE_TONES, currentVoice, say, voicesOf } from '../voice';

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

export default function SettingsScreen() {
  const theme = useTheme();
  const settings = useSettings();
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

        <ScrollView contentContainerStyle={{ paddingBottom: dockRoom + 12 }}>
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
                    return (
                      <TouchableOpacity
                        key={voice.id}
                        style={[styles.voice, styles.divided]}
                        onPress={() => {
                          choose('voiceId', voice.id);
                          setOpen(false);
                        }}
                        accessibilityRole="menuitem"
                        accessibilityState={{ selected: chosen }}
                        accessibilityLabel={`${voice.name}, ${voice.style}`}
                      >
                        <View style={styles.rowText}>
                          <Text style={[styles.voiceName, chosen && { color: theme.accent }]}>{voice.name}</Text>
                          <Text style={styles.voiceDetail}>{voice.style}</Text>
                        </View>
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
            These voices are made by the TradeMic server. When it can't be reached, the device's own voice is used.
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
          </View>

          <Text style={styles.group}>LOOK</Text>
          <View style={styles.card}>
            <TouchableOpacity style={styles.row} onPress={openTeamPicker} accessibilityRole="button">
              <View style={styles.rowText}>
                <Text style={styles.label}>Favorite team</Text>
                <Text style={styles.hint}>{theme.team ? theme.team.name : 'None: the default colors'}</Text>
              </View>
              <ChevronRight size={20} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>
        </ScrollView>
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
  rowText: { flex: 1, minWidth: 0 },
  label: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  hint: { fontSize: 13, color: COLORS.textMuted, lineHeight: 18, marginTop: 3 },
});
