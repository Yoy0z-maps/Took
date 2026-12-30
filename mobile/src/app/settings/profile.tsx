import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Avatar } from '@/components/Avatars';
import { SketchPage } from '@/components/sketch';
import { Button, Drawing, Field, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api, type Me } from '@/lib/api';
import { pickPhoto, saveAvatar } from '@/lib/avatar';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/useLoad';

/** 프로필 사진과 닉네임을 바꾼다. */
export default function EditProfile() {
  const { profile, setProfile } = useSession();
  const { data: drawings, error, reload } = useLoad(api.myDrawings);
  const { busy, error: failed, run } = useAction();
  const [name, setName] = useState(profile?.nickname ?? '');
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
      <Button label={t.profile.draw} kind="plain" disabled={busy} onPress={() => router.push('/settings/draw')} />
      {profile.avatar_id ? <TextButton label={t.profile.remove} disabled={busy} onPress={() => change(api.removeAvatar)} /> : null}
      <Field value={name} onChangeText={setName} placeholder={t.join.placeholder} maxLength={20} />
      <Button
        label={t.app.saveName}
        kind="plain"
        disabled={busy || !name.trim() || name.trim() === profile.nickname}
        onPress={() => change(() => api.saveNickname(name))}
      />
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
    </Screen>
  );
}

const styles = StyleSheet.create({
  me: { alignItems: 'center', gap: 4, paddingVertical: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cell: { width: '30.5%' },
});
