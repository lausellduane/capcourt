import { Tabs } from 'expo-router/js-tabs';
import { StatusBar } from 'expo-status-bar';
import { Bookmark, Mic } from 'lucide-react-native';
import { useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { COLORS, CONTENT_WIDTH } from '../theme';

export default function RootLayout() {
  // On a wide screen the tabs sit under the content column instead of at the far edges.
  const { width } = useWindowDimensions();
  const gutter = Math.max(0, (width - CONTENT_WIDTH) / 2);
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: COLORS.bg },
          tabBarStyle: {
            backgroundColor: COLORS.bg,
            borderTopColor: COLORS.cardBorder,
            paddingHorizontal: gutter,
          },
          tabBarActiveTintColor: COLORS.heat,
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
      </Tabs>
    </SafeAreaProvider>
  );
}
