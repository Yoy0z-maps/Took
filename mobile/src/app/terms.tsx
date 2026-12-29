import { useState } from 'react';
import { Agreements, canJoin, NOTHING_AGREED } from '@/components/Agreements';
import { Body, Button, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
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
      <Title>{t.join.checkTerms}</Title>
      <Body>{t.join.whyTerms}</Body>
      <Agreements value={agreed} onChange={setAgreed} />
      <Problem error={error} />
      <Button
        label={t.join.agree}
        disabled={busy || !canJoin(agreed)}
        onPress={() => run(async () => setProfile(await api.saveConsent({ terms_version: profile?.terms_version, ai: agreed.ai })))}
      />
      <TextButton label={t.common.otherAccount} onPress={() => supabase.auth.signOut({ scope: 'local' })} />
    </Screen>
  );
}
