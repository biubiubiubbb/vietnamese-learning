import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useSession } from '@/features/session';
import { colors, fonts } from '@/theme';

export default function RegisterPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { signUp } = useSession();
  const router = useRouter();

  const submit = async () => {
    if (submitting) return;
    setError(null);
    if (!username.trim() || !password) {
      setError('请先填写用户名和密码。');
      return;
    }
    setSubmitting(true);
    try {
      await signUp(username.trim(), password, displayName.trim() || undefined);
      router.replace('/(tabs)');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '注册失败，请稍后再试。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.back}>新同学，欢迎你</Text>
        <Text style={styles.title}>从一句{`\n`}Xin chào 开始</Text>
        <View style={styles.card}>
          {error ? (
            <View style={styles.errorBar}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
          <Text style={styles.label}>用户名</Text>
          <TextInput
            value={username}
            onChangeText={setUsername}
            placeholder="3-32 位字母、数字或下划线"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!submitting}
            style={styles.input}
          />
          <Text style={styles.label}>密码</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="至少 8 位字符"
            placeholderTextColor={colors.muted}
            secureTextEntry
            autoCapitalize="none"
            editable={!submitting}
            style={styles.input}
          />
          <Text style={styles.label}>昵称（可选）</Text>
          <TextInput
            value={displayName}
            onChangeText={setDisplayName}
            placeholder="给自己起个学习昵称"
            placeholderTextColor={colors.muted}
            editable={!submitting}
            style={styles.input}
          />
          <PrimaryButton
            label={submitting ? '正在创建…' : '创建账号，开始闯关'}
            onPress={submit}
            disabled={submitting}
            style={submitting ? styles.disabled : undefined}
          />
          <Link href="/(auth)/login" asChild><Pressable><Text style={styles.link}>已有账号？去登录</Text></Pressable></Link>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  content: { paddingHorizontal: 25, paddingTop: 50, paddingBottom: 40 },
  back: { fontFamily: fonts.chineseMedium, color: colors.teal, fontSize: 14 },
  title: { marginTop: 14, fontFamily: fonts.display, fontSize: 34, lineHeight: 46, color: colors.ink },
  card: { marginTop: 41, padding: 21, backgroundColor: colors.surface, borderRadius: 22, borderWidth: 2.5, borderColor: colors.ink, shadowColor: colors.ink, shadowOffset: { width: 5, height: 5 }, shadowOpacity: 1, shadowRadius: 0 },
  errorBar: { marginBottom: 15, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 2, borderColor: colors.red, backgroundColor: colors.redPale },
  errorText: { fontFamily: fonts.chinese, fontSize: 12, lineHeight: 18, color: colors.red },
  label: { marginBottom: 8, fontFamily: fonts.chineseMedium, color: colors.ink, fontSize: 13 },
  input: { height: 49, marginBottom: 17, paddingHorizontal: 13, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.ink, borderRadius: 11, color: colors.ink, fontFamily: fonts.chinese },
  disabled: { opacity: 0.6 },
  link: { marginTop: 20, textAlign: 'center', color: colors.orangeDeep, fontFamily: fonts.chineseMedium, fontSize: 13 },
});
