import { useState } from 'react';
import { Agreements, canJoin, NOTHING_AGREED } from '@/components/Agreements';
import { Body, Button, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

/** 약관이 생기기 전에 가입했거나 약관이 바뀐 사람에게 한 번 묻는다. */
export default function Terms() {
  const { profile, setProfile } = useSession();
  const { busy, error, run } = useAction();
  const [agreed, setAgreed] = useState(NOTHING_AGREED);
  return (
    <Screen>
      <Title>약관을 확인해 주세요</Title>
      <Body>새 게임이 생기면서 약관을 만들었어요. 한 번만 확인하면 돼요.</Body>
      <Agreements value={agreed} onChange={setAgreed} />
      <Problem error={error} />
      <Button
        label="동의하고 계속하기"
        disabled={busy || !canJoin(agreed)}
        onPress={() => run(async () => setProfile(await api.saveConsent({ terms_version: profile?.terms_version, ai: agreed.ai })))}
      />
      <TextButton label="다른 계정으로 로그인" onPress={() => supabase.auth.signOut({ scope: 'local' })} />
    </Screen>
  );
}
