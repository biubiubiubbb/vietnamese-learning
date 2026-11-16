import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { colors, fonts } from '@/theme';

type Props = Omit<ComponentProps<typeof Pressable>, 'style'> & {
  label: string;
  tone?: 'orange' | 'teal' | 'paper';
  /** 只接受普通样式，避免与内部按压态样式数组合并时类型冲突。 */
  style?: StyleProp<ViewStyle>;
};

export function PrimaryButton({ label, tone = 'orange', style, ...props }: Props) {
  return (
    <Pressable
      style={({ pressed }) => [styles.button, styles[tone], pressed && styles.pressed, style]}
      {...props}
    >
      <Text style={[styles.label, tone === 'paper' && styles.paperLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: colors.ink,
    borderRadius: 15,
    shadowColor: colors.ink,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 3,
  },
  orange: { backgroundColor: colors.orange },
  teal: { backgroundColor: colors.teal },
  paper: { backgroundColor: colors.surface },
  pressed: { transform: [{ translateX: 3 }, { translateY: 3 }], shadowOpacity: 0, elevation: 0 },
  label: { color: '#FFFFFF', fontFamily: fonts.chineseMedium, fontSize: 16 },
  paperLabel: { color: colors.ink },
});
