import { useState } from 'react';
import { Alert } from 'react-native';
import { Body, Button, Card, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { api } from '@/lib/api';
import { openPrivacy } from '@/lib/legal';
import { appleCodeForDeletion, usesApple } from '@/lib/login';
import { supabase } from '@/lib/supabase';

/** 무엇이 지워지고 남는지 먼저 보여 준 뒤 계정을 지운다. */
export default function DeleteAccount() {
  const { busy, error, run } = useAction();
  const [done, setDone] = useState(false);

  const leave = () => supabase.auth.signOut({ scope: 'local' });
  const remove = () =>
    run(async () => {
      const apple = await usesApple();
      const code = apple ? await appleCodeForDeletion() : null;
      if (code === 'CANCELLED') return;
      const { apple_revoked } = await api.deleteAccount(code ?? undefined);
      setDone(true);
      if (!apple || apple_revoked) return await leave();
      Alert.alert(
        '계정을 지웠어요',
        'Apple 계정과의 연결은 직접 끊어 주세요. 설정 앱에서 맨 위의 내 이름, "Apple로 로그인", "툭!"을 차례로 눌러 삭제하면 돼요.',
        [{ text: '확인', onPress: leave }],
        { onDismiss: leave },
      );
    });

  return (
    <Screen>
      <Title>계정을 지울까요?</Title>
      <Card>
        <Body>지우는 것</Body>
        <Note>로그인 계정, 닉네임, 프로필 사진, 댓글, 내가 그린 그림과 쓴 글을 지워요. 되돌릴 수 없어요.</Note>
      </Card>
      <Card>
        <Body>친구들에게는</Body>
        <Note>
          {'모든 그룹에서 나가고, 이름 자리에 “탈퇴한 친구”\u2060가 보여요. 친구들의 그림과 기록은 그대로예요. 아직 하고 있는 게임의 내 그림은 그 게임이 끝난 뒤에 지워요.'}
        </Note>
      </Card>
      <TextButton label="개인정보처리방침 보기" onPress={openPrivacy} />
      <Problem error={error} />
      <Button
        label={busy ? '지우는 중…' : '계정 삭제하기'}
        kind="nudge"
        disabled={busy || done}
        onPress={() =>
          Alert.alert('정말 계정을 지울까요?', '그림과 기록을 되돌릴 수 없어요.', [
            { text: '취소', style: 'cancel' },
            { text: '삭제', style: 'destructive', onPress: remove },
          ])
        }
      />
    </Screen>
  );
}
