import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useSession } from '@/features/session';
import { colors, fonts } from '@/theme';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { signIn } = useSession();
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
      await signIn(username.trim(), password);
      router.replace('/(tabs)');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '登录失败，请稍后再试。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.sun} />
      <View style={styles.hillOne} /><View style={styles.hillTwo} />
      <View style={styles.content}>
        <View style={styles.brandMark}><Text style={styles.brandMarkText}>越</Text></View>
        <Text style={styles.brand}>越语学堂</Text>
        <Text style={styles.tagline}>把越南语，学成每天都想翻开的事。</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>欢迎回来</Text>
          <Text style={styles.help}>登录后，继续你的语言小冒险。</Text>
          {error ? (
            <View style={styles.errorBar}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
          <Text style={styles.label}>用户名</Text>
          <TextInput
            value={username}
            onChangeText={setUsername}
            placeholder="输入你的用户名"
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
            placeholder="输入你的密码"
            placeholderTextColor={colors.muted}
            secureTextEntry
            autoCapitalize="none"
            editable={!submitting}
            returnKeyType="done"
            onSubmitEditing={submit}
            style={styles.input}
          />
          <PrimaryButton
            label={submitting ? '正在登录…' : '出发学习'}
            onPress={submit}
            disabled={submitting}
            style={[styles.submit, submitting && styles.disabled]}
          />
          <Link href="/(auth)/register" asChild><Pressable><Text style={styles.link}>还没有账号？去注册</Text></Pressable></Link>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper, overflow: 'hidden' },
  sun: { position: 'absolute', top: 52, right: -32, width: 146, height: 146, borderRadius: 73, backgroundColor: colors.yellow },
  hillOne: { position: 'absolute', width: 480, height: 330, left: -115, bottom: -210, borderRadius: 260, backgroundColor: colors.tealPale, borderWidth: 3, borderColor: colors.ink },
  hillTwo: { position: 'absolute', width: 480, height: 270, right: -190, bottom: -180, borderRadius: 260, backgroundColor: colors.peach, borderWidth: 3, borderColor: colors.ink },
  content: { flex: 1, paddingHorizontal: 25, paddingTop: 34 },
  brandMark: { width: 58, height: 58, justifyContent: 'center', alignItems: 'center', borderWidth: 3, borderColor: colors.ink, borderRadius: 18, backgroundColor: colors.orange, transform: [{ rotate: '-7deg' }], shadowColor: colors.ink, shadowOffset: { width: 4, height: 4 }, shadowOpacity: 1, shadowRadius: 0 },
  brandMarkText: { fontFamily: fonts.display, fontSize: 31, color: '#FFF' },
  brand: { marginTop: 24, fontFamily: fonts.display, fontSize: 36, color: colors.ink },
  tagline: { marginTop: 9, color: colors.muted, fontFamily: fonts.chinese, fontSize: 15 },
  card: { marginTop: 31, padding: 21, backgroundColor: colors.surface, borderRadius: 22, borderWidth: 2.5, borderColor: colors.ink, shadowColor: colors.ink, shadowOffset: { width: 5, height: 5 }, shadowOpacity: 1, shadowRadius: 0 },
  cardTitle: { fontFamily: fonts.display, fontSize: 25, color: colors.ink },
  help: { marginTop: 5, marginBottom: 18, fontFamily: fonts.chinese, color: colors.muted, fontSize: 13 },
  errorBar: { marginBottom: 15, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 2, borderColor: colors.red, backgroundColor: colors.redPale },
  errorText: { fontFamily: fonts.chinese, fontSize: 12, lineHeight: 18, color: colors.red },
  label: { marginBottom: 7, fontFamily: fonts.chineseMedium, color: colors.ink, fontSize: 13 },
  input: { height: 47, marginBottom: 15, paddingHorizontal: 13, backgroundColor: '#FFFDF6', borderWidth: 2, borderColor: colors.ink, borderRadius: 11, fontFamily: fonts.chinese, color: colors.ink },
  submit: { marginTop: 2 },
  disabled: { opacity: 0.6 },
  link: { marginTop: 20, textAlign: 'center', color: colors.orangeDeep, fontFamily: fonts.chineseMedium, fontSize: 13 },
});
