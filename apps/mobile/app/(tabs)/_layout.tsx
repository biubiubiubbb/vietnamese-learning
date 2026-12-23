import { Ionicons } from '@expo/vector-icons';
import { Link, Tabs, type Href } from 'expo-router';
import type { ComponentProps } from 'react';
import { Platform, StyleSheet, View, type ColorValue, type OpaqueColorValue } from 'react-native';
import { AudioNotice } from '@/components/AudioNotice';
import { colors, fonts } from '@/theme';

type TabOptions = ComponentProps<typeof Tabs>['screenOptions'];
type ResolvedTabOptions = Exclude<TabOptions, undefined | ((...args: never[]) => unknown)>;
type TabButtonProps = NonNullable<ResolvedTabOptions['tabBarButton']> extends (props: infer Props) => unknown ? Props : never;
function WebTabButton({ href: rawHref, style, children, onPress, onLongPress, testID, 'aria-label': accessibilityLabel, 'aria-selected': accessibilitySelected }: TabButtonProps) {
  const href: Href = rawHref as Href;
  const label = accessibilityLabel ?? (typeof rawHref === 'string' ? { '/': '首页', '/learn': '学习', '/practice': '练习', '/review': '复习', '/profile': '我的' }[rawHref] : undefined);
  return (
    <Link
      href={href}
      style={StyleSheet.flatten(style)}
      asChild={false}
      onPress={onPress}
      onLongPress={onLongPress}
      testID={testID}
      role="tab"
      aria-label={label}
      aria-selected={accessibilitySelected}
      accessibilityLabel={label}
      accessibilityRole="tab"
      accessibilityState={{ selected: accessibilitySelected }}
    >
      {children}
    </Link>
  );
}
const tabBarButton = Platform.OS === 'web' ? WebTabButton : undefined;

type IconName = 'home' | 'map' | 'pencil' | 'albums' | 'person';
type TabIcon = (props: { color: ColorValue; focused: boolean }) => React.ReactNode;
function tabIcon(name: IconName, color: ColorValue, focused: boolean) {
  // Ionicons 的类型仍使用 RN 的 OpaqueColorValue；RN 0.88 将其更名为 NativeColorValue。
  const nativeColor: OpaqueColorValue | undefined = Platform.select({
    default: undefined,
    native: color as OpaqueColorValue,
  });
  return (
    <View style={[styles.icon, focused && styles.iconActive]}>
      <Ionicons name={name} size={21} color={typeof color === 'string' ? color : nativeColor} />
    </View>
  );
}
const tabIcons: Record<IconName, TabIcon> = {
  home: ({ color, focused }) => tabIcon('home', color, focused),
  map: ({ color, focused }) => tabIcon('map', color, focused),
  pencil: ({ color, focused }) => tabIcon('pencil', color, focused),
  albums: ({ color, focused }) => tabIcon('albums', color, focused),
  person: ({ color, focused }) => tabIcon('person', color, focused),
};

export default function TabsLayout() {
  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: true,
          headerTitleAlign: 'center',
          headerShadowVisible: false,
          headerStyle: { backgroundColor: colors.paper },
          headerTitleStyle: { fontFamily: fonts.display, fontSize: 22, color: colors.ink },
          tabBarButton,
          tabBarStyle: styles.tabBar,
          tabBarItemStyle: styles.tabItem,
          tabBarActiveTintColor: colors.orangeDeep,
          tabBarInactiveTintColor: colors.muted,
          tabBarActiveBackgroundColor: 'transparent',
          tabBarLabelStyle: styles.tabLabel,
          sceneStyle: { backgroundColor: colors.paper },
        }}
      >
        <Tabs.Screen name="index" options={{ title: '首页', tabBarIcon: tabIcons.home }} />
        <Tabs.Screen name="learn" options={{ title: '学习', tabBarIcon: tabIcons.map }} />
        <Tabs.Screen name="practice" options={{ title: '练习', tabBarIcon: tabIcons.pencil }} />
        <Tabs.Screen name="review" options={{ title: '复习', tabBarIcon: tabIcons.albums }} />
        <Tabs.Screen name="profile" options={{ title: '我的', tabBarIcon: tabIcons.person }} />
      </Tabs>
      <AudioNotice />
    </>
  );
}

const styles = StyleSheet.create({
  icon: { width: 38, height: 29, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  iconActive: { backgroundColor: colors.peach },
  tabBar: { backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.line, height: 78, paddingTop: 9, paddingBottom: 12 },
  tabItem: { borderRadius: 14 },
  tabLabel: { fontFamily: fonts.chineseMedium, fontSize: 10, marginTop: 3 },
});
