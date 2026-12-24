import { Square } from 'lucide-react';
import { Button } from '../../../ui/button';
import { Callout } from '../../../ui/callout';
import { RunningUnusedEngine } from '../engine-options';

interface RunningEngineNoteProps {
  engine: RunningUnusedEngine;
  isDisabled: boolean;
  isStopping: boolean;
  onStop: () => void;
}

export function RunningEngineNote({
  engine,
  isDisabled,
  isStopping,
  onStop,
}: RunningEngineNoteProps) {
  const { name, nameInUse, canBeStopped } = engine;

  return (
    <Callout tone="info" title={`${name} is running too`}>
      <p>
        It takes memory while Nookat uses {nameInUse}.{' '}
        {canBeStopped
          ? 'Stopping it also stops its containers and deletes nothing.'
          : 'Nookat cannot stop it, so quit it yourself if you do not need it.'}
      </p>
      {canBeStopped && (
        <Button
          className="mt-3"
          variant="outline"
          size="sm"
          onClick={onStop}
          disabled={isDisabled}
        >
          <Square className="h-4 w-4 mr-2" aria-hidden="true" />
          {isStopping ? 'Stopping...' : `Stop ${name}`}
        </Button>
      )}
    </Callout>
  );
}
