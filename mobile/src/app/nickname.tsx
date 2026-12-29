import { useState } from 'react';
import { Agreements, canJoin, NOTHING_AGREED } from '@/components/Agreements';
import { Body, Button, Field, Problem, Screen, TextButton, useAction } from '@/components/ui';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Nickname() {
  const { setProfile } = useSession();
  const { busy, error, run } = useAction();
  const [nickname, setNickname] = useState('');
  const [agreed, setAgreed] = useState(NOTHING_AGREED);

  const join = () =>
    run(async () => {
      const me = await api.saveNickname(nickname);
      // 여기서 연결이 끊기면 다음에 약관 화면이 이어서 묻는다.
      setProfile(me.terms_version ? await api.saveConsent({ terms_version: me.terms_version, ai: agreed.ai }) : me);
    });

  return (
    <Screen>
      <Body>친구들이 알아볼 이름을 적어 주세요.</Body>
      <Field value={nickname} onChangeText={setNickname} placeholder="닉네임" maxLength={20} />
      <Agreements value={agreed} onChange={setAgreed} />
      <Problem error={error} />
      <Button label="시작하기" disabled={busy || !nickname.trim() || !canJoin(agreed)} onPress={join} />
      <TextButton label="다른 계정으로 로그인" onPress={() => supabase.auth.signOut({ scope: 'local' })} />
    </Screen>
  );
}
