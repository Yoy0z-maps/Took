import { PersonPage } from '@/components/PersonPage';
import { useSession } from '@/lib/session';

export default function MeTab() {
  const { profile } = useSession();
  return profile ? <PersonPage userId={profile.user_id} /> : null;
}
