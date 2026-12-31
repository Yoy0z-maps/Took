import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Check } from '@/components/Agreements';
import { Body, Button, Card, Field, Note, Screen, TextButton, Title } from '@/components/ui';
import { t } from '@/i18n';
import { type Consent, GIF_AGE, isAtLeast, NO_CONSENT, readBorn, saveBorn, saveConsent, useAge } from '@/lib/age';
import { openPrivacy } from '@/lib/legal';
import { useSession } from '@/lib/session';

/** GIF를 쓰기 전에 나이를 적고 KLIPY로 보내는 것에 동의한다. 나이 제한을 피해 고쳐 적지 못하게, 나이는 저장한 뒤 보기만 한다. */
export default function Age() {
  const { profile } = useSession();
  const { born, consent, gifs } = useAge();
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');
  const [ticked, setTicked] = useState(NO_CONSENT);
  if (!profile) return null;
  if (born) {
    return (
      <Screen>
        <Card>
          <Title>{t.age.born(born.year, born.month)}</Title>
          <Body>{gifs === 'blocked' ? t.age.cannotUse(GIF_AGE) : t.age.canUse}</Body>
          <Note>{t.age.onlyHere}</Note>
        </Card>
        {gifs === 'blocked' ? null : <Consents value={consent} onChange={(next) => saveConsent(profile.user_id, next)} />}
      </Screen>
    );
  }
  const typed = readBorn(year, month);
  const save = () =>
    typed &&
    Alert.alert(t.age.born(typed.year, typed.month), t.age.once, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.decorate.save,
        onPress: () => {
          saveBorn(profile.user_id, typed);
          if (!isAtLeast(GIF_AGE, typed)) return;
          saveConsent(profile.user_id, ticked);
          router.back();
        },
      },
    ]);
  return (
    <Screen>
      <Body>{t.age.why(GIF_AGE)}</Body>
      <View style={styles.row}>
        <View style={{ flex: 3 }}>
          <Field accessibilityLabel={t.age.year} placeholder={t.age.year} keyboardType="number-pad" maxLength={4} value={year} onChangeText={setYear} />
        </View>
        <View style={{ flex: 2 }}>
          <Field accessibilityLabel={t.age.month} placeholder={t.age.month} keyboardType="number-pad" maxLength={2} value={month} onChangeText={setMonth} />
        </View>
      </View>
      <Note>{t.age.onlyHere}</Note>
      {typed && isAtLeast(GIF_AGE, typed) ? <Consents value={ticked} onChange={setTicked} /> : null}
      <Button label={t.decorate.save} disabled={!typed} onPress={save} />
    </Screen>
  );
}

/** GIF와 광고의 동의를 따로 받는다. */
const Consents = ({ value, onChange }: { value: Consent; onChange: (value: Consent) => void }) => (
  <>
    <Card>
      <Check on={value.gifs} label={t.age.gifs.agree} onPress={() => onChange({ gifs: !value.gifs, ads: value.ads && !value.gifs })} />
      <Note>{t.age.gifs.notice.join('\n')}</Note>
      <TextButton label={t.join.privacy} onPress={openPrivacy} />
    </Card>
    <Card>
      <Check on={value.ads} disabled={!value.gifs} label={t.age.ads.agree} onPress={() => onChange({ ...value, ads: !value.ads })} />
      <Note>{t.age.ads.notice.join('\n')}</Note>
    </Card>
  </>
);

const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: 12 } });
