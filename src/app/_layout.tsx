import { Tabs } from 'expo-router/js-tabs';
import { StatusBar } from 'expo-status-bar';
import { Bookmark, Mic, Settings } from 'lucide-react-native';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Dock } from '../Dock';
import { TeamPicker } from '../TeamPicker';
import { useTeamPicker, useTheme } from '../favorite';
import { COLORS, CONTENT_WIDTH } from '../theme';

export default function RootLayout() {
  // On a wide screen the tabs sit under the content column instead of at the far edges.
  const { width } = useWindowDimensions();
  const gutter = Math.max(0, (width - CONTENT_WIDTH) / 2);
  const theme = useTheme();
  const picker = useTeamPicker();
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Tabs
        tabBar={(props) => <Dock {...props} />}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: COLORS.bg },
          tabBarStyle: {
            backgroundColor: COLORS.bg,
            borderTopColor: COLORS.cardBorder,
            paddingHorizontal: gutter,
          },
          tabBarActiveTintColor: theme.accent,
          tabBarInactiveTintColor: COLORS.textMuted,
          // The text box sits right above the keyboard while typing.
          tabBarHideOnKeyboard: true,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{ title: 'Trade', tabBarIcon: ({ color, size }) => <Mic color={color} size={size} /> }}
        />
        <Tabs.Screen
          name="saved"
          options={{ title: 'Saved', tabBarIcon: ({ color, size }) => <Bookmark color={color} size={size} /> }}
        />
        <Tabs.Screen
          name="settings"
          options={{ title: 'Settings', tabBarIcon: ({ color, size }) => <Settings color={color} size={size} /> }}
        />
      </Tabs>
      {/* Drawn over the tabs, so a conversation survives a change of team. Blank until the saved choice is read. */}
      {(!picker.loaded || picker.open) && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: COLORS.bg }]}>
          {picker.open ? <TeamPicker /> : null}
        </View>
      )}
    </SafeAreaProvider>
  );
}
