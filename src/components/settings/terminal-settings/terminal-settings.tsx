import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '../../ui/button';
import { Callout } from '../../ui/callout';
import { StatusBadge } from '../../ui/status-badge';
import {
  SettingsGroup,
  SettingsRow,
  SettingsSection,
} from '../settings-section';
import { ConnectTerminalDialog } from './connect-terminal-dialog';
import { TerminalNotices } from './terminal-notices';
import { TerminalSetup } from './types';
import { useTerminalSetup } from './use-terminal-setup';

function describe({ files, docker, nookat_engine_chosen }: TerminalSetup) {
  if (!files.connected) {
    return 'Use docker, docker compose and docker buildx in your terminal with Nookat Engine.';
  }
  if (!nookat_engine_chosen) {
    return 'Nookat uses another engine now, but your terminal is still connected to Nookat Engine.';
  }
  if (docker?.engine === 'nookat_engine') {
    return 'docker commands in a new terminal window use Nookat Engine.';
  }
  return 'The docker tools of Nookat Engine are on your PATH.';
}

export function TerminalSettings({
  engineEndpoint,
}: {
  engineEndpoint: string | null;
}) {
  const { setup, readError, operation, failure, read, connect, disconnect } =
    useTerminalSetup(engineEndpoint);
  const [isConfirming, setIsConfirming] = useState(false);

  if (readError) {
    return (
      <SettingsSection title="Docker in the terminal">
        <Callout
          tone="danger"
          title="Could not read how your terminal is set up"
        >
          <p className="wrap-anywhere">{readError}</p>
          <Button className="mt-3" onClick={read} variant="outline" size="sm">
            <RefreshCw className="h-4 w-4 mr-2" />
            Retry
          </Button>
        </Callout>
      </SettingsSection>
    );
  }

  if (!setup) {
    return null;
  }

  const isBusy = operation !== null;
  const isInUse =
    setup.nookat_engine_chosen && setup.docker?.engine === 'nookat_engine';

  const connectAfterConsent = () => {
    setIsConfirming(false);
    connect();
  };

  return (
    <SettingsSection title="Docker in the terminal">
      <SettingsGroup>
        <SettingsRow label="Nookat Engine" description={describe(setup)}>
          {setup.files.connected ? (
            <>
              {isInUse && <StatusBadge tone="running">Connected</StatusBadge>}
              <Button
                variant="outline"
                size="sm"
                onClick={disconnect}
                disabled={isBusy}
              >
                {operation === 'disconnect' ? 'Disconnecting...' : 'Disconnect'}
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsConfirming(true)}
              disabled={isBusy}
            >
              {isBusy ? 'Connecting...' : 'Connect'}
            </Button>
          )}
        </SettingsRow>
      </SettingsGroup>
      {failure && (
        <Callout tone="danger" title={failure.title}>
          <p className="wrap-anywhere">{failure.reason}</p>
        </Callout>
      )}
      {setup.files.connected && setup.nookat_engine_chosen && (
        <TerminalNotices setup={setup} isBusy={isBusy} onConnect={connect} />
      )}
      <ConnectTerminalDialog
        open={isConfirming}
        setup={setup}
        onConnect={connectAfterConsent}
        onCancel={() => setIsConfirming(false)}
      />
    </SettingsSection>
  );
}
