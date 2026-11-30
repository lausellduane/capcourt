import { Tabs } from 'expo-router/js-tabs';
import { StatusBar } from 'expo-status-bar';
import { Bookmark, Mic } from 'lucide-react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { COLORS } from '../theme';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: COLORS.bg },
          tabBarStyle: { backgroundColor: COLORS.bg, borderTopColor: COLORS.cardBorder },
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
