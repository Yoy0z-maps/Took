import { useState } from 'react';
import { Agreements, AI_AGREED, AiNotice, canJoin, LegalLinks, NOTHING_AGREED } from '@/components/Agreements';
import { Body, Button, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

/** 약관이 바뀌었거나, 그림을 OpenAI로 보낸다는 안내를 아직 보지 않은 사람에게 한 번 묻는다. */
export default function Terms() {
  const { profile, setProfile } = useSession();
  const { busy, error, run } = useAction();
  const [agreed, setAgreed] = useState(NOTHING_AGREED);
  // 약관에 이미 동의한 사람에게는 그림을 보내는 안내만 보여 준다.
  const asked = profile?.terms_agreed === false;
  // 이미 본 사람과 툭AI 동의를 거둔 사람에게는 약관만 묻는다.
  const due = profile?.ai_notice_due ?? profile?.ai_consent === false;
  return (
    <Screen>
      <Title>{t.join.checkTerms}</Title>
      <Body>{t.join.whyTerms}</Body>
      {due ? <AiNotice /> : null}
      {asked ? <Agreements value={agreed} onChange={setAgreed} /> : <LegalLinks />}
      <Problem error={error} />
      <Button
        label={t.join.agree}
        disabled={busy || (asked && !canJoin(agreed))}
        onPress={() => run(async () => setProfile(await api.saveConsent({ terms_version: profile?.terms_version, ...(due && AI_AGREED) })))}
      />
      <TextButton label={t.common.otherAccount} onPress={() => supabase.auth.signOut({ scope: 'local' })} />
    </Screen>
  );
}
