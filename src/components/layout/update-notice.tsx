import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Download, X } from 'lucide-react';
import { toast } from 'sonner';
import { useUpdater } from '../../hooks/use-updater';
import { errorMessage } from '../../utils/error-message';
import {
  InstallUpdateButton,
  UpdateInstallationStatus,
} from '../common/update-installation';
import { Button } from '../ui/button';

const HIDDEN_UPDATE_KEY = 'nookat-hidden-update';
const GENERAL_SETTINGS_PATH = '/settings?tab=general';

function readHiddenVersion(): string | null {
  try {
    return localStorage.getItem(HIDDEN_UPDATE_KEY);
  } catch (error) {
    console.warn('Failed to read the hidden update:', error);
    return null;
  }
}

function saveHiddenVersion(version: string) {
  try {
    localStorage.setItem(HIDDEN_UPDATE_KEY, version);
  } catch (error) {
    console.warn('Failed to remember the hidden update:', error);
  }
}

async function openReleasePage(version: string) {
  const url = `https://github.com/nookat-io/nookat/releases/tag/v${version}`;

  try {
    await openUrl(url);
  } catch (error) {
    console.error('Failed to open release URL:', error);
    toast.error(`Failed to open ${url}: ${errorMessage(error)}`);
  }
}

export function UpdateNotice({ collapsed }: { collapsed: boolean }) {
  const { hasUpdate, currentUpdate, isDownloading, isInstalling } =
    useUpdater();
  const [hiddenVersion, setHiddenVersion] = useState(readHiddenVersion);
  const navigate = useNavigate();
  const titleId = useId();

  if (!hasUpdate || !currentUpdate || currentUpdate.version === hiddenVersion) {
    return null;
  }

  const { version } = currentUpdate;
  const title = `Nookat ${version} is available`;

  if (collapsed) {
    return (
      <div className="flex justify-center border-t p-4">
        <Button
          variant="outline"
          size="icon"
          title={title}
          aria-label={title}
          onClick={() => navigate(GENERAL_SETTINGS_PATH)}
        >
          <Download className="h-5 w-5 text-link" aria-hidden="true" />
        </Button>
      </div>
    );
  }

  const hideVersion = () => {
    saveHiddenVersion(version);
    setHiddenVersion(version);
  };

  return (
    <section aria-labelledby={titleId} className="space-y-3 border-t p-4">
      <div className="flex items-start justify-between gap-2">
        <p id={titleId} className="min-w-0 break-words text-sm font-medium">
          {title}
        </p>
        {!isDownloading && !isInstalling && (
          <Button
            variant="ghost"
            size="icon"
            className="-mr-1 -mt-1 h-7 w-7 shrink-0"
            title="Hide this update"
            aria-label="Hide this update"
            onClick={hideVersion}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>
      <div className="text-xs text-muted-foreground">
        <UpdateInstallationStatus />
      </div>
      <InstallUpdateButton className="w-full" />
      <Button
        variant="link"
        className="h-auto w-full p-0 text-xs text-link"
        onClick={() => openReleasePage(version)}
      >
        What&apos;s new
      </Button>
    </section>
  );
}
