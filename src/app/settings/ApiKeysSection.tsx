import { KeySettingsSection, type Provider } from '../../keys';
import { useAppBackends } from '../backends/AppBackendsProvider';
import type { RejectedKeyFlags } from './useKeyCheck';

export interface ApiKeysSectionProps {
  rejectedKeys: RejectedKeyFlags; // settings R4: keys a provider refused after they were saved
  onKeySaved: (provider: Provider) => void;
}

// Settings R3: the key section of api-keys, with the vault and the password question the app owns.
export function ApiKeysSection({ rejectedKeys, onKeySaved }: ApiKeysSectionProps): React.JSX.Element {
  const backends = useAppBackends();
  return <KeySettingsSection vault={backends.keys} prompt={backends.passwordPrompt} rejectedKeys={rejectedKeys} onKeySaved={onKeySaved} />;
}
