import { usePathname } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { StatusBar } from 'expo-status-bar';
import { Bookmark, Gamepad2, Mic, Settings, Trophy } from 'lucide-react-native';
import { useEffect } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SCROLL_AREA_ID, WEB_SCROLLBAR } from '../AccentScroll';
import { screen } from '../analytics';
import { useSettings } from '../settings';
import { BadgeNotice, Promotion } from '../CareerBar';
import { considerAsking } from '../checkin';
import { CheckInCard } from '../CheckInCard';
import { Dock } from '../Dock';
import { LaunchAnimation } from '../LaunchAnimation';
import { TeamPicker } from '../TeamPicker';
import { useTeamPicker, useTheme } from '../favorite';
import { COLORS, CONTENT_WIDTH } from '../theme';

/**
 * In a browser, scrollbars are drawn to suit the app: slim and in the team
 * colour, which brightens and widens under the pointer. Phones draw their own.
 */
function useScrollbarStyle(accent: string) {
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const style = document.createElement('style');
    style.textContent = `
      /* Firefox only: in Chrome these two properties would switch off the rules below. */
      @supports not selector(::-webkit-scrollbar) {
        * { scrollbar-width: thin; scrollbar-color: ${accent} transparent; }
      }
      /* On the page's main lists, room for the bar is kept even when nothing scrolls, so content doesn't shift sideways. */
      [data-testid="${SCROLL_AREA_ID}"] { scrollbar-gutter: stable; }
      ::-webkit-scrollbar { width: ${WEB_SCROLLBAR}px; height: ${WEB_SCROLLBAR}px; }
      ::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
      ::-webkit-scrollbar-thumb {
        background: color-mix(in srgb, ${accent} 70%, transparent);
        border-radius: 999px;
        border: 3px solid transparent;
        background-clip: content-box;
      }
      ::-webkit-scrollbar-thumb:hover { background: ${accent}; border: 2px solid transparent; background-clip: content-box; }
      ::-webkit-scrollbar-button { display: none; }
    `;
    document.head.appendChild(style);
    return () => style.remove();
  }, [accent]);
}

export default function RootLayout() {
  // On a wide screen the tabs sit under the content column instead of at the far edges.
  const { width } = useWindowDimensions();
  const gutter = Math.max(0, (width - CONTENT_WIDTH) / 2);
  const theme = useTheme();
  const picker = useTeamPicker();
  useScrollbarStyle(theme.accent);
  // For the usage figures: each tab is a screen, and on the Play tab each game is.
  const pathname = usePathname();
  const { game } = useSettings();
  useEffect(() => {
    screen(pathname === '/play' ? `/play/${game}` : pathname === '/' ? '/trade' : pathname);
  }, [game, pathname]);
  // Moving between tabs is a pause in whatever the player was doing: the moment to ask how it is going, if it is time.
  useEffect(() => {
    considerAsking();
  }, [pathname]);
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
          name="play"
          options={{ title: 'Play', tabBarIcon: ({ color, size }) => <Gamepad2 color={color} size={size} /> }}
        />
        <Tabs.Screen
          name="saved"
          options={{ title: 'Saved', tabBarIcon: ({ color, size }) => <Bookmark color={color} size={size} /> }}
        />
        <Tabs.Screen
          name="ranks"
          options={{ title: 'Ranks', tabBarIcon: ({ color, size }) => <Trophy color={color} size={size} /> }}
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
      {/* Not over the first-use team picker: a career carried over from earlier play waits for the app itself. */}
      {picker.loaded && !picker.open && <Promotion />}
      {picker.loaded && !picker.open && <BadgeNotice />}
      {picker.loaded && !picker.open && <CheckInCard />}
      <LaunchAnimation />
    </SafeAreaProvider>
  );
}
