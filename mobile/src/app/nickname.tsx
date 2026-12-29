import { useState } from 'react';
import { Body, Button, Field, Problem, Screen, useAction } from '@/components/ui';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Nickname() {
  const { setProfile } = useSession();
  const { busy, error, run } = useAction();
  const [nickname, setNickname] = useState('');
  return (
    <Screen>
      <Body>친구들이 알아볼 이름을 적어 주세요.</Body>
      <Field value={nickname} onChangeText={setNickname} placeholder="닉네임" maxLength={20} autoFocus />
      <Problem error={error} />
      <Button
        label="시작하기"
        disabled={busy || !nickname.trim()}
        onPress={() => run(async () => setProfile(await api.saveNickname(nickname)))}
      />
      <Button label="다른 계정으로 로그인" kind="plain" onPress={() => supabase.auth.signOut({ scope: 'local' })} />
    </Screen>
  );
}
