import { useEffect, useRef } from 'react';
import { Button } from '../../../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../ui/card';
import { Progress } from '../../../ui/progress';
import { Badge } from '../../../ui/badge';
import { AlertCircle, CheckCircle, Loader2, RefreshCw } from 'lucide-react';
import {
  EngineOperation,
  InstallationProgress as ProgressType,
  InstallationStep,
  StopStep,
  ColimaEngineStopProgressType,
} from '../types';
import { Callout } from '../../../ui/callout';

const FAILURE_TITLES: Record<EngineOperation, string> = {
  install: 'Installation failed',
  start: 'Engine start failed',
  restart: 'Engine restart failed',
  stop: 'Engine stop failed',
};

interface InstallationProgressProps {
  operation: EngineOperation;
  step: InstallationStep | StopStep;
  progress: ProgressType | ColimaEngineStopProgressType;
  error: string | null;
  onRetry?: () => void;
  className?: string;
}

export function InstallationProgress({
  operation,
  step,
  progress,
  error,
  onRetry,
  className = '',
}: InstallationProgressProps) {
  const logs = progress.logs ?? [];
  const logBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = logBox.current;
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
  }, [progress.logs]);

  const isActive =
    step === 'installing' ||
    step === 'starting-vm' ||
    step === 'restarting' ||
    step === 'validating' ||
    step === 'stopping-vm';
  const isComplete = step === 'complete';
  const hasError = step === 'error';

  if (!isActive && !isComplete && !hasError) {
    return null;
  }

  const getStepIcon = () => {
    if (hasError) return <AlertCircle className="h-5 w-5 text-danger" />;
    if (isComplete) return <CheckCircle className="h-5 w-5 text-success" />;
    return <Loader2 className="h-5 w-5 animate-spin text-info" />;
  };

  const getStepColor = () => {
    return hasError ? 'text-danger' : '';
  };

  const hasPercentage = typeof progress.percentage === 'number';

  return (
    <Card className={className}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2">
          {getStepIcon()}
          <span className={getStepColor()}>
            {progress.step || 'Processing...'}
          </span>
          {isActive && hasPercentage && (
            <Badge className="ml-auto">{progress.percentage}%</Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {isActive && (
          <div className="space-y-2">
            <Progress value={progress.percentage} className="h-2" />
            <p className="text-sm text-muted-foreground">{progress.message}</p>
          </div>
        )}

        {hasError && (
          <div className="space-y-3">
            <Callout tone="danger" title={FAILURE_TITLES[operation]}>
              {error || 'An unexpected error occurred'}
            </Callout>
            {onRetry && (
              <Button onClick={onRetry} variant="outline" size="sm">
                <RefreshCw className="h-4 w-4 mr-2" />
                Retry
              </Button>
            )}
          </div>
        )}

        {logs.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-sm font-medium text-muted-foreground">Logs</h4>
            <div
              ref={logBox}
              role="log"
              className="bg-muted/50 rounded-md p-3 max-h-32 overflow-y-auto"
            >
              <div className="space-y-1">
                {logs.map((log, index) => (
                  <div
                    key={index}
                    className="text-xs font-mono text-muted-foreground wrap-anywhere"
                  >
                    {log}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
