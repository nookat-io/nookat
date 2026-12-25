import { Download } from 'lucide-react';
import { useUpdater } from '../../hooks/use-updater';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { Progress } from '../ui/progress';

const megabytes = (bytes: number) =>
  Math.round((bytes / 1024 / 1024) * 100) / 100;

export function UpdateInstallationStatus({
  progressClassName,
}: {
  progressClassName?: string;
}) {
  const { isDownloading, isInstalling, progress } = useUpdater();

  if (isDownloading && progress) {
    return (
      <div className={cn('space-y-1.5', progressClassName)}>
        <Progress
          value={progress.percentage}
          aria-label="Update download"
          className="h-1.5"
        />
        <p className="text-xs tabular-nums">
          {megabytes(progress.downloaded)} MB of {megabytes(progress.total)} MB
        </p>
      </div>
    );
  }

  return isInstalling
    ? 'Installing the update...'
    : 'Nookat restarts to finish the update';
}

export function InstallUpdateButton({
  disabled = false,
  className,
}: {
  disabled?: boolean;
  className?: string;
}) {
  const { downloadAndInstall, isBusy, isDownloading, isInstalling } =
    useUpdater();

  return (
    <Button
      size="sm"
      onClick={downloadAndInstall}
      disabled={isBusy || disabled}
      className={className}
    >
      <Download className="h-4 w-4 mr-2" aria-hidden="true" />
      {isDownloading
        ? 'Downloading...'
        : isInstalling
          ? 'Installing...'
          : 'Install Update'}
    </Button>
  );
}
