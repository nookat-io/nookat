import { Play, Square } from 'lucide-react';
import { Button } from '../../../ui/button';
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
  if (!isEngineRunning) {
    return (
      <Button onClick={onStartEngine} disabled={isBusy}>
        <Play className="h-4 w-4 mr-2" aria-hidden="true" />
        Start Engine
      </Button>
    );
  }

  return (
    <Button variant="outline" onClick={onStopEngine} disabled={isBusy}>
      <Square className="h-4 w-4 mr-2" aria-hidden="true" />
      {isStopping ? 'Stopping...' : 'Stop Engine'}
    </Button>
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
