import { router } from 'expo-router';
import { DrawAndSend } from '@/components/DrawAndSend';
import { t } from '@/i18n';
import { api } from '@/lib/api';

export default function NewStory() {
  return (
    <DrawAndSend
      note={t.stories.note}
      label={t.stories.post}
      busyLabel={t.stories.posting}
      send={async (id, png) => {
        await api.addStory(id, png);
        router.back();
      }}
    />
  );
}
