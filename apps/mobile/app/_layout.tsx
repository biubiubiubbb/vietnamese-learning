import { useFonts, BeVietnamPro_400Regular, BeVietnamPro_700Bold } from '@expo-google-fonts/be-vietnam-pro';
import { NotoSansSC_400Regular, NotoSansSC_500Medium } from '@expo-google-fonts/noto-sans-sc';
import { ZCOOLKuaiLe_400Regular } from '@expo-google-fonts/zcool-kuaile';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AudioProvider } from '@/features/audio';
import { LearningProvider } from '@/features/learning';
import { SessionProvider } from '@/features/session';
import { colors } from '@/theme';

export default function RootLayout() {
  const [loaded] = useFonts({
    BeVietnamPro_400Regular,
    BeVietnamPro_700Bold,
    NotoSansSC_400Regular,
    NotoSansSC_500Medium,
    ZCOOLKuaiLe_400Regular,
  });

  if (!loaded) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.orange} />
        <Text style={styles.loadingText}>正在整理纸页…</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <SessionProvider>
        <LearningProvider>
          <AudioProvider>
            <StatusBar style="dark" />
            <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', animationDuration: 260, gestureEnabled: true, fullScreenGestureEnabled: true }} />
          </AudioProvider>
        </LearningProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paper },
  loadingText: { marginTop: 12, fontSize: 13, color: colors.muted },
});
