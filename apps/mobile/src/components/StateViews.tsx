import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '@/theme';

/** 纸张风格的加载态：白纸卡片 + 橙色转圈 + 中文提示。 */
export function LoadingView({ message = '正在翻开你的学习手账…' }: { message?: string }) {
  return (
    <View style={styles.screen}>
      <View style={styles.card}>
        <ActivityIndicator color={colors.orange} />
        <Text style={styles.message}>{message}</Text>
      </View>
    </View>
  );
}

type ErrorViewProps = {
  message?: string;
  onRetry?: () => void;
};

/** 纸张风格的错误态：提示原因，并提供重试入口。 */
export function ErrorView({ message = '内容没能加载出来，稍后再试一次吧。', onRetry }: ErrorViewProps) {
  return (
    <View style={styles.screen}>
      <View style={styles.card}>
        <Text style={styles.stamp}>哎呀</Text>
        <Text style={styles.message}>{message}</Text>
        {onRetry ? (
          <Pressable
            accessibilityRole="button"
            onPress={onRetry}
            style={({ pressed }) => [styles.retry, pressed && styles.retryPressed]}
          >
            <Text style={styles.retryText}>再试一次</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    width: '100%',
    paddingVertical: 30,
    paddingHorizontal: 22,
    alignItems: 'center',
    borderWidth: 2.5,
    borderColor: colors.ink,
    borderRadius: 22,
    backgroundColor: colors.surface,
    shadowColor: colors.ink,
    shadowOffset: { width: 5, height: 5 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  stamp: {
    paddingHorizontal: 13,
    paddingVertical: 4,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.orange,
    backgroundColor: colors.paper,
    color: colors.orangeDeep,
    fontFamily: fonts.display,
    fontSize: 18,
    transform: [{ rotate: '-5deg' }],
    overflow: 'hidden',
  },
  message: { marginTop: 14, fontFamily: fonts.chinese, fontSize: 13, lineHeight: 21, color: colors.muted, textAlign: 'center' },
  retry: {
    marginTop: 20,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderWidth: 2.5,
    borderColor: colors.ink,
    borderRadius: 13,
    backgroundColor: colors.orange,
    shadowColor: colors.ink,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  retryPressed: { transform: [{ translateX: 2 }, { translateY: 2 }], shadowOpacity: 0 },
  retryText: { fontFamily: fonts.chineseMedium, fontSize: 14, color: '#FFFFFF' },
});
