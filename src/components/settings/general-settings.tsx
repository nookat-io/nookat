import { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Switch } from '../ui/switch';
import { Button } from '../ui/button';
import { Progress } from '../ui/progress';
import { Callout } from '../ui/callout';
import { useConfig } from '../../hooks/use-config';
import { useUpdater } from '../../hooks/use-updater';
import { TelemetrySettings } from '../../types/config';
import { errorMessage } from '../../utils/error-message';
import {
  SettingsGroup,
  SettingsRow,
  SettingsSection,
} from './settings-section';
import { settingDescriptionId } from './setting-description-id';

const TELEMETRY_SETTING_NAMES: Record<keyof TelemetrySettings, string> = {
  send_anonymous_usage_data: 'Anonymous usage statistics',
  error_reporting: 'Crash reporting',
};

const megabytes = (bytes: number) =>
  Math.round((bytes / 1024 / 1024) * 100) / 100;

export function GeneralSettings() {
  const {
    config,
    loading,
    error,
    updateTelemetrySettings,
    updateStartupSettings,
  } = useConfig();
  const {
    isChecking,
    updateAvailable,
    currentUpdate,
    checkForUpdates,
    downloadAndInstall,
    isBusy,
    isDownloading,
    isInstalling,
    progress,
  } = useUpdater();
  const [saving, setSaving] = useState(false);

  const currentVersion = import.meta.env.VITE_APP_VERSION || 'unknown';

  const handleTelemetryChange = async (
    key: keyof TelemetrySettings,
    value: boolean
  ) => {
    if (!config) return;

    setSaving(true);
    try {
      await updateTelemetrySettings({ ...config.telemetry, [key]: value });

      const action = value ? 'enabled' : 'disabled';
      toast.success(`${TELEMETRY_SETTING_NAMES[key]} ${action}`);
    } catch (error) {
      console.error('Failed to update telemetry settings:', error);
      toast.error(errorMessage(error, 'Failed to update telemetry settings'));
    } finally {
      setSaving(false);
    }
  };

  const handleStartupChange = async (key: string, value: boolean | string) => {
    if (!config) return;

    setSaving(true);
    try {
      const updatedSettings = {
        ...config.startup,
        [key]: value,
      };
      await updateStartupSettings(updatedSettings);

      const settingNames: Record<string, string> = {
        start_on_system_startup: 'Start on system boot',
        minimize_to_tray: 'Close to tray',
        check_for_updates: 'Check for updates',
        auto_update_settings: 'Automatic updates',
      };

      const settingName = settingNames[key] || key;
      const action = value ? 'enabled' : 'disabled';
      toast.success(`${settingName} ${action}`);
    } catch (error) {
      console.error('Failed to update startup settings:', error);
      toast.error(errorMessage(error, 'Failed to update startup settings'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="animate-pulse">
          <div className="h-8 bg-muted rounded w-1/4 mb-4"></div>
          <div className="space-y-4">
            <div className="h-32 bg-muted rounded"></div>
            <div className="h-32 bg-muted rounded"></div>
            <div className="h-32 bg-muted rounded"></div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-3">
        <Callout tone="danger">Failed to load settings: {error}</Callout>
        <Button variant="outline" onClick={() => window.location.reload()}>
          Retry
        </Button>
      </div>
    );
  }

  if (!config) {
    return null;
  }

  const lastCheck = config.startup.last_update_check;

  return (
    <div className="space-y-8">
      <SettingsSection title="Startup and tray">
        <SettingsGroup>
          <SettingsRow
            label="Start Nookat on system boot"
            description="Automatically launch Nookat when your system starts"
            controlId="start-on-boot"
          >
            <Switch
              id="start-on-boot"
              aria-describedby={settingDescriptionId('start-on-boot')}
              checked={config.startup.start_on_system_startup}
              onCheckedChange={checked =>
                handleStartupChange('start_on_system_startup', checked)
              }
              disabled={saving}
            />
          </SettingsRow>
          <SettingsRow
            label="Close to tray"
            description="Keep Nookat running in the menu bar or system tray when the window is closed"
            controlId="close-to-tray"
          >
            <Switch
              id="close-to-tray"
              aria-describedby={settingDescriptionId('close-to-tray')}
              checked={config.startup.minimize_to_tray}
              onCheckedChange={checked =>
                handleStartupChange('minimize_to_tray', checked)
              }
              disabled={saving}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Updates">
        <SettingsGroup>
          <SettingsRow
            label={`Nookat ${currentVersion}`}
            description={
              lastCheck
                ? `Last checked ${new Date(lastCheck).toLocaleDateString()}`
                : 'Not checked yet'
            }
          >
            <Button
              variant="outline"
              size="sm"
              onClick={checkForUpdates}
              disabled={isChecking || saving}
            >
              <RefreshCw
                className={`h-4 w-4 mr-2 ${isChecking ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {isChecking ? 'Checking...' : 'Check Now'}
            </Button>
          </SettingsRow>
          {updateAvailable && currentUpdate && (
            <SettingsRow
              label={`Nookat ${currentUpdate.version} is available`}
              description={
                isDownloading && progress ? (
                  <div className="mt-1 w-64 space-y-1.5">
                    <Progress value={progress.percentage} className="h-1.5" />
                    <p className="text-xs tabular-nums">
                      {megabytes(progress.downloaded)} MB of{' '}
                      {megabytes(progress.total)} MB
                    </p>
                  </div>
                ) : isInstalling ? (
                  'Installing the update...'
                ) : (
                  'Nookat restarts to finish the update'
                )
              }
            >
              <Button
                size="sm"
                onClick={downloadAndInstall}
                disabled={isBusy || saving}
              >
                <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                {isDownloading
                  ? 'Downloading...'
                  : isInstalling
                    ? 'Installing...'
                    : 'Install Update'}
              </Button>
            </SettingsRow>
          )}
          <SettingsRow
            label="Check for updates"
            description="Automatically check for new versions"
            controlId="check-for-updates"
          >
            <Switch
              id="check-for-updates"
              aria-describedby={settingDescriptionId('check-for-updates')}
              checked={config.startup.check_for_updates}
              onCheckedChange={checked =>
                handleStartupChange('check_for_updates', checked)
              }
              disabled={saving}
            />
          </SettingsRow>
          <SettingsRow
            label="Automatic updates"
            description="Automatically download and install updates"
            controlId="auto-update"
          >
            <Switch
              id="auto-update"
              aria-describedby={settingDescriptionId('auto-update')}
              checked={config.startup.auto_update_settings}
              onCheckedChange={checked =>
                handleStartupChange('auto_update_settings', checked)
              }
              disabled={saving}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Privacy">
        <SettingsGroup>
          <SettingsRow
            label="Send anonymous usage statistics"
            description="Anonymous data about which pages you use, to help improve Nookat"
            controlId="send-usage-stats"
          >
            <Switch
              id="send-usage-stats"
              aria-describedby={settingDescriptionId('send-usage-stats')}
              checked={config.telemetry.send_anonymous_usage_data}
              onCheckedChange={checked =>
                handleTelemetryChange('send_anonymous_usage_data', checked)
              }
              disabled={saving}
            />
          </SettingsRow>
          <SettingsRow
            label="Crash reporting"
            description="Lets the Nookat team see errors and crashes, so they get fixed"
            controlId="crash-reporting"
          >
            <Switch
              id="crash-reporting"
              aria-describedby={settingDescriptionId('crash-reporting')}
              checked={config.telemetry.error_reporting}
              onCheckedChange={checked =>
                handleTelemetryChange('error_reporting', checked)
              }
              disabled={saving}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
    </div>
  );
}
