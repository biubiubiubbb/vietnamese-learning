import type { ComponentProps } from 'react';
import { Animated, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useRef } from 'react';

type Props = Omit<ComponentProps<typeof Pressable>, 'style' | 'children'> & {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

/** 统一的 iOS 轻触回弹，保留手账按钮形状，避免整套页面各自实现动效。 */
export function PressScale({ children, style, onPressIn, onPressOut, ...props }: Props) {
  const scale = useRef(new Animated.Value(1)).current;
  const animate = (value: number) => Animated.spring(scale, {
    toValue: value,
    speed: 32,
    bounciness: 3,
    useNativeDriver: true,
  }).start();
  return (
    <Pressable
      {...props}
      onPressIn={(event) => { animate(0.975); onPressIn?.(event); }}
      onPressOut={(event) => { animate(1); onPressOut?.(event); }}
    >
      <Animated.View style={[StyleSheet.flatten(style), { transform: [{ scale }] }]} pointerEvents="box-none">{children}</Animated.View>
    </Pressable>
  );
}
