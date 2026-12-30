import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { Check } from '@/components/Agreements';
import { Button, Card, Field, Note, Problem, Screen, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api, type Report } from '@/lib/api';

const REASONS = Object.entries(t.safety.reasons) as [Report['reason'], string][];

/** 신고. 이유를 고르고, 만든 사람을 알면 함께 차단할 수 있다. */
export default function ReportScreen() {
  const { kind, id, user, name } = useLocalSearchParams<{ kind: Report['kind']; id: string; user?: string; name?: string }>();
  const [reason, setReason] = useState<Report['reason'] | null>(null);
  const [note, setNote] = useState('');
  const [block, setBlock] = useState(false);
  const { busy, error, run } = useAction();
  const send = () =>
    run(async () => {
      // 다시 보내도 신고와 차단은 하나만 남는다.
      await api.report({ kind, target_id: id, reason: reason!, note });
      if (block && user) await api.block(user);
      // 신고한 그림은 더 볼 수 없으므로 그 화면까지 닫는다.
      router.dismiss(kind === 'POST' ? 2 : 1);
      Alert.alert(t.safety.thanks, kind === 'PERSON' ? t.safety.thanksPerson : t.safety.thanksMeans);
    });
  return (
    <Screen>
      <Title>{t.safety.why}</Title>
      <Note>{t.safety.secret}</Note>
      <Card>
        {REASONS.map(([key, label]) => (
          <Check key={key} on={reason === key} label={label} onPress={() => setReason(key)} />
        ))}
      </Card>
      <Field value={note} onChangeText={setNote} placeholder={t.safety.note} maxLength={200} />
      {user && name ? (
        <Card>
          <Check on={block} label={t.safety.alsoBlock(name)} onPress={() => setBlock(!block)} />
          {block ? <Note>{t.safety.blockMeans}</Note> : null}
        </Card>
      ) : null}
      <Problem error={error} />
      <Button label={t.safety.send} disabled={busy || !reason} onPress={send} />
    </Screen>
  );
}
