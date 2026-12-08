import { useState } from 'react';
import { Play, Square } from 'lucide-react';
import { Button } from '../../../ui/button';
import { Dialog, DialogTrigger } from '../../../ui/dialog';
import { Callout } from '../../../ui/callout';
import { ConfirmDialog } from '../../../common/ConfirmDialog';
import {
  ColimaEngineStopProgressType,
  InstallationOperation,
  InstallationProgress as InstallationProgressType,
  InstallationStep,
  StopStep,
} from '../types';
import { InstallationProgress } from './installation-progress';

interface EngineActionsProps {
  isEngineRunning: boolean;
  isBusy: boolean;
  isStopping: boolean;
  onStartEngine: () => void;
  onStopEngine: () => void;
}

export function EngineActions({
  isEngineRunning,
  isBusy,
  isStopping,
  onStartEngine,
  onStopEngine,
}: EngineActionsProps) {
  const [isStopDialogOpen, setIsStopDialogOpen] = useState(false);

  if (!isEngineRunning) {
    return (
      <Button onClick={onStartEngine} disabled={isBusy}>
        <Play className="h-4 w-4 mr-2" aria-hidden="true" />
        Start Engine
      </Button>
    );
  }

  return (
    <Dialog open={isStopDialogOpen} onOpenChange={setIsStopDialogOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={isBusy}>
          <Square className="h-4 w-4 mr-2" aria-hidden="true" />
          {isStopping ? 'Stopping...' : 'Stop Engine'}
        </Button>
      </DialogTrigger>
      <ConfirmDialog
        title="Stop Engine"
        description={
          <div className="space-y-3">
            <div className="text-sm text-muted-foreground">
              This will stop the Docker engine and all running containers will
              be stopped.
            </div>
            <Callout tone="warning">
              <p>
                Stopping the engine will halt all Docker operations and
                containers.
              </p>
              <p className="mt-1">Are you sure you want to continue?</p>
            </Callout>
          </div>
        }
        showCancel
        confirmText={isStopping ? 'Stopping...' : 'Stop Engine'}
        onConfirm={() => {
          onStopEngine();
          setIsStopDialogOpen(false);
        }}
        onCancel={() => setIsStopDialogOpen(false)}
        confirmDisabled={isStopping}
      />
    </Dialog>
  );
}

interface EngineProgressProps {
  installationOperation: InstallationOperation;
  installationStep: InstallationStep;
  installationProgress: InstallationProgressType;
  stopStep: StopStep;
  stopProgress: ColimaEngineStopProgressType;
  error: string | null;
  onRetry?: () => void;
}

export function EngineProgress({
  installationOperation,
  installationStep,
  installationProgress,
  stopStep,
  stopProgress,
  error,
  onRetry,
}: EngineProgressProps) {
  if (installationStep === 'idle' && stopStep === 'idle') {
    return null;
  }

  return (
    <div className="space-y-3">
      {installationStep !== 'idle' && (
        <InstallationProgress
          operation={installationOperation}
          step={installationStep}
          progress={installationProgress}
          error={error}
          onRetry={onRetry}
        />
      )}
      {stopStep !== 'idle' && (
        <InstallationProgress
          operation="stop"
          step={stopStep}
          progress={stopProgress}
          error={error}
          onRetry={onRetry}
        />
      )}
    </div>
  );
}
