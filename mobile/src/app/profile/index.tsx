import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Avatar } from '@/components/Avatars';
import { SketchPage } from '@/components/sketch';
import { Button, Drawing, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { AiConsentSwitch } from '@/components/Agreements';
import { api, type Me } from '@/lib/api';
import { pickPhoto, saveAvatar } from '@/lib/avatar';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/useLoad';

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
        label={busy ? '바꾸는 중…' : '내 사진 고르기'}
        disabled={busy}
        onPress={() =>
          change(async () => {
            const photo = await pickPhoto();
            return photo && saveAvatar(photo);
          })
        }
      />
      <Button label="새로 그리기" kind="plain" disabled={busy} onPress={() => router.push('/profile/draw')} />
      {profile.avatar_id ? <TextButton label="사진 지우기" disabled={busy} onPress={() => change(api.removeAvatar)} /> : null}
      {profile.ai_consent === undefined ? null : <AiConsentSwitch />}
      <Title>내가 그린 그림</Title>
      <Problem error={error} onRetry={reload} />
      {drawings?.length ? <Note>누르면 프로필 사진이 돼요.</Note> : null}
      {drawings?.length === 0 ? <Note>릴레이가 완성되면 내가 그린 그림을 여기서 고를 수 있어요.</Note> : null}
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
              <Drawing path={drawing.drawing_url} label={`${drawing.prompt} 그림`} />
            </SketchPage>
          </Pressable>
        ))}
      </View>
      <TextButton label="계정 삭제" onPress={() => router.push('/profile/delete')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  me: { alignItems: 'center', gap: 4, paddingVertical: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cell: { width: '30.5%' },
});
