import type { PropsWithChildren } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/theme';

type Props = PropsWithChildren<{ scroll?: boolean }>;

export function PaperScreen({ children, scroll = true }: Props) {
  const content = <View style={styles.content}>{children}</View>;
  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View pointerEvents="none" style={[styles.haze, styles.hazePeach]} />
      <View pointerEvents="none" style={[styles.haze, styles.hazeTeal]} />
      {scroll ? (
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
        >
          {content}
        </ScrollView>
      ) : content}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  haze: { position: 'absolute', width: 190, height: 190, borderRadius: 95, opacity: 0.18 },
  hazePeach: { top: -110, right: -70, backgroundColor: colors.peach },
  hazeTeal: { top: 260, left: -145, backgroundColor: colors.tealPale },
  scroll: { paddingBottom: 40 },
  content: { paddingHorizontal: 20 },
});
