import { StyleSheet, View } from 'react-native';
import { colors } from '@/theme';

export function ProgressMeter({ value }: { value: number }) {
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: value }} style={styles.track}>
      <View style={[styles.fill, { width: `${Math.max(0, Math.min(value, 100))}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 13, borderRadius: 10, overflow: 'hidden', borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.surface },
  fill: { height: '100%', backgroundColor: colors.orange },
});
