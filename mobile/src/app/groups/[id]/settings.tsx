import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Share } from 'react-native';
import { Check } from '@/components/Agreements';
import { PersonRow } from '@/components/Avatars';
import { Button, Card, Loading, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api, type Profile } from '@/lib/api';
import { inviteUrl } from '@/lib/invite';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/useLoad';
import { pushAllowed, registerDevice } from '@/push';

export default function GroupSettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useSession();
  const { data: group, error, reload } = useLoad(useCallback(() => api.group(id), [id]));
  const { busy, error: failed, run } = useAction();
  const allowed = usePushAllowed();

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
      { text: t.common.cancel, style: 'cancel' },
      { text: action, style: 'destructive', onPress: () => run(work) },
    ]);
  const kick = (member: Profile) =>
    ask(t.settings.askKick(member.nickname), t.settings.kickMeans, t.settings.kick, async () => {
      await api.removeMember(id, member.user_id);
      await reload();
    });

  return (
    <Screen>
      <Card>
        <Note>{t.settings.code}</Note>
        <Title>{group.join_code}</Title>
        <Button
          label={t.settings.send}
          onPress={() => Share.share({ message: t.settings.message(group.name, group.join_code, inviteUrl(group.join_code)) })}
        />
        <CopyCode code={group.join_code} />
        {owner ? (
          <TextButton
            label={t.settings.rotate}
            disabled={busy}
            onPress={() =>
              ask(t.settings.askRotate, t.settings.rotateMeans, t.settings.rotateYes, async () => {
                await api.rotateCode(id);
                await reload();
              })
            }
          />
        ) : null}
      </Card>
      {group.notify === undefined ? null : (
        <Card>
          <Check
            on={group.notify}
            disabled={busy}
            label={t.settings.notify}
            onPress={() =>
              run(async () => {
                await api.saveNotify(id, !group.notify);
                await reload();
              })
            }
          />
          <Note>{allowed ? t.settings.notifyWhat : t.settings.notifyBlocked}</Note>
          {allowed ? null : <TextButton label={t.settings.openSettings} onPress={() => Linking.openSettings()} />}
        </Card>
      )}
      {group.on_home === undefined ? null : (
        <Card>
          <Check
            on={group.on_home}
            disabled={busy}
            label={t.settings.onHome}
            onPress={() =>
              run(async () => {
                await api.saveOnHome(id, !group.on_home);
                await reload();
              })
            }
          />
          <Note>{t.settings.onHomeWhat}</Note>
        </Card>
      )}
      <Card>
        <Note>{t.settings.members(group.members.length)}</Note>
        {group.members.map((member, i) => (
          <PersonRow key={member.user_id} person={member} index={i} onPress={() => router.push({ pathname: '/people/[id]', params: { id: member.user_id } })}>
            {member.user_id === group.owner_id ? t.settings.owner : owner ? <TextButton label={t.settings.kick} disabled={busy} onPress={() => kick(member)} /> : null}
          </PersonRow>
        ))}
      </Card>
      <Problem error={failed} />
      <Button
        label={t.settings.leave}
        kind="plain"
        disabled={busy}
        onPress={() =>
          ask(t.settings.askLeave, t.settings.leaveMeans, t.settings.leaveYes, async () => {
            await api.removeMember(id, profile!.user_id);
            router.dismissTo('/groups');
          })
        }
      />
    </Screen>
  );
}

/** 휴대폰에서 알림을 허용했는지. 설정에서 켜고 돌아오면 바로 이 기기를 등록한다. */
function usePushAllowed() {
  const [allowed, setAllowed] = useState(true);
  useEffect(() => {
    let before = true;
    const check = async () => {
      const now = await pushAllowed();
      if (now && !before) registerDevice();
      before = now;
      setAllowed(now);
    };
    check();
    const subscription = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => subscription.remove();
  }, []);
  return allowed;
}

/** 복사했다는 표시는 잠깐만 보여 준다. */
function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      label={copied ? t.settings.copied : t.settings.copy}
      kind="plain"
      onPress={async () => setCopied(await Clipboard.setStringAsync(code))}
    />
  );
}
