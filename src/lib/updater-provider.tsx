import React, { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { check, Update, DownloadEvent } from '@tauri-apps/plugin-updater';
import { toast } from 'sonner';
import { useConfig } from '../hooks/use-config';
import { AppConfig } from '../types/config';
import { errorMessage } from '../utils/error-message';
import {
  UpdateInfo,
  UpdateProgress,
  UpdaterContext,
} from '../contexts/updater-context';

const AUTOMATIC_CHECK_RETRY_MS = 60 * 60 * 1000;
const AUTOMATIC_CHECK_INTERVAL_MS = 4 * AUTOMATIC_CHECK_RETRY_MS;
const AUTOMATIC_CHECK_EVALUATION_MS = 60 * 1000;
const CHECK_FAILED = 'Failed to check for updates';

function firstAutomaticCheckAt({ startup }: AppConfig) {
  if (startup.check_for_updates || !startup.last_update_check) {
    return 0;
  }
  return Date.parse(startup.last_update_check) + AUTOMATIC_CHECK_INTERVAL_MS;
}

async function restartToRunInstalledUpdate() {
  toast.success('Update installed, restarting Nookat');
  try {
    await invoke('restart_app');
  } catch (err) {
    console.error('Failed to restart after the update:', err);
    toast.error(
      `Update installed, but Nookat could not restart: ${errorMessage(err)}. Restart it to finish updating.`
    );
  }
}

export function UpdaterProvider({ children }: { children: React.ReactNode }) {
  const { config, updateLastUpdateCheck } = useConfig();
  const [pendingCheckCount, setPendingCheckCount] = useState(0);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [currentUpdate, setCurrentUpdate] = useState<UpdateInfo | null>(null);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updateInstance, setUpdateInstance] = useState<Update | null>(null);
  const nextAutomaticCheckAt = useRef<number | null>(null);
  const installationRunning = useRef(false);

  const recordLastCheck = useCallback(async () => {
    try {
      await updateLastUpdateCheck();
    } catch (err) {
      console.warn('Failed to update last check timestamp:', err);
    }
  }, [updateLastUpdateCheck]);

  const runCheck = useCallback(async () => {
    setPendingCheckCount(count => count + 1);
    try {
      const update = await check();
      nextAutomaticCheckAt.current = Date.now() + AUTOMATIC_CHECK_INTERVAL_MS;
      setError(null);
      setUpdateAvailable(update !== null);
      setUpdateInstance(update);
      setCurrentUpdate(
        update && {
          version: update.version,
          date: update.date,
          body: update.body,
          pubDate: undefined,
        }
      );
      await recordLastCheck();
      return update;
    } catch (err) {
      console.error('Failed to check for updates:', err);
      setError(errorMessage(err, CHECK_FAILED));
      throw err;
    } finally {
      setPendingCheckCount(count => count - 1);
    }
  }, [recordLastCheck]);

  const checkNow = useCallback(async () => {
    try {
      const update = await runCheck();
      if (update) {
        toast.success(`Update available: v${update.version}`);
      } else {
        toast.info('No updates available');
      }
    } catch (err) {
      toast.error(errorMessage(err, CHECK_FAILED));
    }
  }, [runCheck]);

  const checkForUpdates = useCallback(() => {
    void checkNow();
  }, [checkNow]);

  const checkAutomatically = useCallback(async () => {
    const scheduleRetry = () => {
      nextAutomaticCheckAt.current = Date.now() + AUTOMATIC_CHECK_RETRY_MS;
    };
    scheduleRetry();
    await runCheck().catch(scheduleRetry);
  }, [runCheck]);

  const downloadAndInstall = useCallback(async () => {
    if (!currentUpdate || !updateInstance) {
      toast.error('No update available to install');
      return;
    }
    if (installationRunning.current) {
      return;
    }

    installationRunning.current = true;
    setIsDownloading(true);
    setError(null);

    try {
      const handleDownloadEvent = (event: DownloadEvent) => {
        switch (event.event) {
          case 'Started':
            setIsDownloading(true);
            setProgress(prev => ({
              ...prev,
              downloaded: 0,
              total: event.data.contentLength ?? prev?.total ?? 0,
              percentage: 0,
            }));
            toast.info('Update download started...');
            break;
          case 'Progress':
            setProgress(prev => {
              if (!prev) return prev;
              const newDownloaded =
                (prev.downloaded ?? 0) + event.data.chunkLength;
              const newPercentage =
                prev.total && prev.total > 0
                  ? Math.round((newDownloaded / prev.total) * 100)
                  : 0;
              return {
                ...prev,
                downloaded: newDownloaded,
                percentage: newPercentage,
              };
            });
            break;
          case 'Finished':
            setIsDownloading(false);
            setProgress(null);
            setIsInstalling(true);
            toast.success('Download completed! Installing update...');
            break;
        }
      };

      await updateInstance.downloadAndInstall(handleDownloadEvent);

      setIsInstalling(false);
      setUpdateAvailable(false);
      setCurrentUpdate(null);
      setUpdateInstance(null);

      await restartToRunInstalledUpdate();
    } catch (err) {
      console.error('Failed to install update:', err);
      const message = errorMessage(err, 'Failed to install update');
      setError(message);
      toast.error(message);
      setIsDownloading(false);
      setIsInstalling(false);
      setProgress(null);
    } finally {
      installationRunning.current = false;
    }
  }, [currentUpdate, updateInstance]);

  const latestConfig = useRef(config);
  const latestCheckAutomatically = useRef(checkAutomatically);

  const runAutomaticCheckIfDue = useCallback(() => {
    if (!latestConfig.current) {
      return;
    }
    nextAutomaticCheckAt.current ??= firstAutomaticCheckAt(
      latestConfig.current
    );
    if (
      latestConfig.current.startup.check_for_updates &&
      !installationRunning.current &&
      Date.now() >= nextAutomaticCheckAt.current
    ) {
      void latestCheckAutomatically.current();
    }
  }, []);

  useEffect(() => {
    latestConfig.current = config;
    latestCheckAutomatically.current = checkAutomatically;
    runAutomaticCheckIfDue();
  }, [config, checkAutomatically, runAutomaticCheckIfDue]);

  useEffect(() => {
    const interval = setInterval(
      runAutomaticCheckIfDue,
      AUTOMATIC_CHECK_EVALUATION_MS
    );
    return () => clearInterval(interval);
  }, [runAutomaticCheckIfDue]);

  const isChecking = pendingCheckCount > 0;

  return (
    <UpdaterContext.Provider
      value={{
        isChecking,
        isDownloading,
        isInstalling,
        updateAvailable,
        currentUpdate,
        progress,
        error,
        checkForUpdates,
        downloadAndInstall,
        hasUpdate: updateAvailable && currentUpdate !== null,
        isBusy: isChecking || isDownloading || isInstalling,
      }}
    >
      {children}
    </UpdaterContext.Provider>
  );
}
