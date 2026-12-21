import { useCallback, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '@/theme';

export type DialogButton = {
  text: string;
  /** primary：橙色主按钮；destructive：危险动作；ghost：取消/次要（默认） */
  tone?: 'primary' | 'destructive' | 'ghost';
  onPress?: () => void;
};

export type DialogOptions = {
  title: string;
  message: string;
  buttons: DialogButton[];
};

/** 管理一个自绘弹窗的状态：open 打开弹窗，close 关闭。 */
export function useConfirmDialog() {
  const [dialog, setDialog] = useState<DialogOptions | null>(null);
  const close = useCallback(() => setDialog(null), []);
  return { dialog, open: setDialog, close };
}

/**
 * 自绘确认/提示弹窗。RN Web 0.21 的 Alert.alert 是空实现（点了没反应），
 * 所以退出登录、重置进度等需要确认或提示的动作统一走这个 Modal 组件，web 与原生行为一致。
 */
export function ConfirmDialog({ dialog, onClose }: { dialog: DialogOptions | null; onClose: () => void }) {
  if (!dialog) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card} testID="confirm-dialog" accessibilityRole="alert">
          <Text style={styles.title}>{dialog.title}</Text>
          <Text style={styles.message}>{dialog.message}</Text>
          <View style={styles.actions}>
            {dialog.buttons.map((button) => (
              <Pressable
                key={button.text}
                accessibilityRole="button"
                onPress={() => {
                  onClose();
                  button.onPress?.();
                }}
                style={({ pressed }) => [
                  styles.button,
                  button.tone === 'primary' && styles.primary,
                  button.tone === 'destructive' && styles.destructive,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.buttonText,
                    button.tone === 'primary' && styles.primaryText,
                    button.tone === 'destructive' && styles.destructiveText,
                  ]}
                >
                  {button.text}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(46, 31, 18, 0.45)',
  },
  card: {
    width: '100%',
    maxWidth: 340,
    padding: 20,
    borderWidth: 2.5,
    borderColor: colors.ink,
    borderRadius: 20,
    backgroundColor: colors.surface,
    shadowColor: colors.ink,
    shadowOffset: { width: 5, height: 5 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 6,
  },
  title: { fontFamily: fonts.display, fontSize: 21, color: colors.ink },
  message: { marginTop: 10, fontFamily: fonts.chinese, fontSize: 14, lineHeight: 22, color: colors.muted },
  actions: { flexDirection: 'row', gap: 10, marginTop: 20 },
  button: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.paper,
  },
  primary: { backgroundColor: colors.orange },
  destructive: { backgroundColor: colors.redPale },
  pressed: { transform: [{ translateX: 2 }, { translateY: 2 }], opacity: 0.85 },
  buttonText: { fontFamily: fonts.chineseMedium, fontSize: 14, color: colors.ink },
  primaryText: { color: '#FFFFFF' },
  destructiveText: { color: colors.red },
});
