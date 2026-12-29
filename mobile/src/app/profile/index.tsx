import { router } from 'expo-router';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Avatar } from '@/components/Avatars';
import { SketchPage } from '@/components/sketch';
import { Button, Drawing, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { LegalLinks } from '@/components/Agreements';
import { t } from '@/i18n';
import { api, type Me } from '@/lib/api';
import { pickPhoto, saveAvatar } from '@/lib/avatar';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/useLoad';
import { forgetDevice } from '@/push';

export default function ProfileScreen() {
  const { profile, setProfile } = useSession();
  const { data: drawings, error, reload } = useLoad(api.myDrawings);
  const { busy, error: failed, run } = useAction();
  if (!profile) return null;

  const change = (work: () => Promise<Me | null>) =>
    run(async () => {
      const next = await work();
      if (next) setProfile(next);
    });

  return (
    <Screen>
      <View style={styles.me}>
        <Avatar person={profile} index={0} size={132} />
        <Title>{profile.nickname}</Title>
      </View>
      <Problem error={failed} />
      <Button
        label={busy ? t.profile.changing : t.profile.pick}
        disabled={busy}
        onPress={() =>
          change(async () => {
            const photo = await pickPhoto();
            return photo && saveAvatar(photo);
          })
        }
      />
      <Button label={t.profile.draw} kind="plain" disabled={busy} onPress={() => router.push('/profile/draw')} />
      {profile.avatar_id ? <TextButton label={t.profile.remove} disabled={busy} onPress={() => change(api.removeAvatar)} /> : null}
      <Title>{t.profile.mine}</Title>
      <Problem error={error} onRetry={reload} />
      {drawings?.length ? <Note>{t.profile.tap}</Note> : null}
      {drawings?.length === 0 ? <Note>{t.profile.empty}</Note> : null}
      <View style={styles.grid}>
        {drawings?.map((drawing) => (
          <Pressable
            key={drawing.drawing_url}
            accessibilityRole="button"
            disabled={busy}
            onPress={() => change(async () => saveAvatar(await api.image(drawing.drawing_url)))}
            style={({ pressed }) => [styles.cell, pressed && { opacity: 0.6 }]}
          >
            <SketchPage scale={0.5}>
              <Drawing path={drawing.drawing_url} label={t.profile.drawingOf(drawing.prompt)} />
            </SketchPage>
          </Pressable>
        ))}
      </View>
      <LegalLinks />
      <TextButton
        label={t.common.logOut}
        onPress={() =>
          Alert.alert(t.home.askLogOut, undefined, [
            { text: t.common.cancel, style: 'cancel' },
            {
              text: t.common.logOut,
              style: 'destructive',
              onPress: async () => {
                await forgetDevice();
                await supabase.auth.signOut({ scope: 'local' });
              },
            },
          ])
        }
      />
      <TextButton label={t.titles.deleteAccount} onPress={() => router.push('/profile/delete')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  me: { alignItems: 'center', gap: 4, paddingVertical: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cell: { width: '30.5%' },
});
