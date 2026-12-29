import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Alert, Share } from 'react-native';
import { PersonRow } from '@/components/Avatars';
import { Button, Card, Loading, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { api, type Profile } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/useLoad';

export default function GroupSettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useSession();
  const { data: group, error, reload } = useLoad(useCallback(() => api.group(id), [id]));
  const { busy, error: failed, run } = useAction();

  if (!group) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={reload} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  const owner = group.owner_id === profile?.user_id;
  const ask = (title: string, message: string, action: string, work: () => Promise<unknown>) =>
    Alert.alert(title, message, [
      { text: '취소', style: 'cancel' },
      { text: action, style: 'destructive', onPress: () => run(work) },
    ]);
  const kick = (member: Profile) =>
    ask(`${member.nickname}님을 내보낼까요?`, '진행 중인 차례는 건너뛰게 돼요.', '내보내기', async () => {
      await api.removeMember(id, member.user_id);
      await reload();
    });

  return (
    <Screen>
      <Card>
        <Note>초대 코드</Note>
        <Title>{group.join_code}</Title>
        <Button
          label="코드 보내기"
          onPress={() => Share.share({ message: `툭!에서 같이 그리자. "${group.name}" 그룹 코드: ${group.join_code}` })}
        />
        {owner ? (
          <TextButton
            label="새 코드로 바꾸기"
            disabled={busy}
            onPress={() =>
              ask('새 코드로 바꿀까요?', '지금 코드로는 더 이상 들어올 수 없어요.', '바꾸기', async () => {
                await api.rotateCode(id);
                await reload();
              })
            }
          />
        ) : null}
      </Card>
      <Card>
        <Note>{`함께하는 친구 ${group.members.length}명`}</Note>
        {group.members.map((member, i) => (
          <PersonRow key={member.user_id} person={member} index={i}>
            {member.user_id === group.owner_id ? '방장' : owner ? <TextButton label="내보내기" disabled={busy} onPress={() => kick(member)} /> : null}
          </PersonRow>
        ))}
      </Card>
      <Problem error={failed} />
      <Button
        label="그룹 나가기"
        kind="plain"
        disabled={busy}
        onPress={() =>
          ask('그룹에서 나갈까요?', '진행 중인 내 차례는 건너뛰게 돼요.', '나가기', async () => {
            await api.removeMember(id, profile!.user_id);
            router.dismissTo('/');
          })
        }
      />
    </Screen>
  );
}
