import { useState } from 'react';
import { Agreements, AI_AGREED, canJoin, NOTHING_AGREED } from '@/components/Agreements';
import { Body, Button, Field, Problem, Screen, TextButton, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { notice } from '@/lib/login';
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
      // 여기서 연결이 끊기면 다음에 약관 화면이 이어서 묻는다. 로그인 화면의 안내를 지금 보지 않은 사람도 그렇다.
      setProfile(me.terms_version ? await api.saveConsent({ terms_version: me.terms_version, ...(notice.seen && AI_AGREED) }) : me);
    });

  return (
    <Screen>
      <Body>{t.join.who}</Body>
      <Field value={nickname} onChangeText={setNickname} placeholder={t.join.placeholder} maxLength={20} />
      <Agreements value={agreed} onChange={setAgreed} />
      <Problem error={error} />
      <Button label={t.join.start} disabled={busy || !nickname.trim() || !canJoin(agreed)} onPress={join} />
      <TextButton label={t.common.otherAccount} onPress={() => supabase.auth.signOut({ scope: 'local' })} />
    </Screen>
  );
}
