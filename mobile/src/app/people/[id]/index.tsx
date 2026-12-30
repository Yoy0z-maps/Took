import { useLocalSearchParams } from 'expo-router';
import { PersonPage } from '@/components/PersonPage';

export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PersonPage userId={id} />;
}
