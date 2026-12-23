import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAudio } from '@/features/audio';
import { colors, fonts } from '@/theme';

export function AudioNotice() {
  const { error, clearError } = useAudio();
  if (!error) return null;
  return (
    <View accessibilityRole="alert" style={styles.notice}>
      <Ionicons name="volume-mute" size={18} color={colors.red} />
      <Text style={styles.text}>{error}</Text>
      <Pressable accessibilityLabel="关闭发音提示" onPress={clearError} hitSlop={12}>
        <Ionicons name="close" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    position: 'absolute',
    top: 60,
    left: 16,
    right: 16,
    zIndex: 20,
    paddingHorizontal: 13,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  text: { flex: 1, fontFamily: fonts.chinese, fontSize: 12, lineHeight: 18, color: colors.ink },
});
