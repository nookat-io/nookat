import { useEffect, useId, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { toast } from 'sonner';
import { errorMessage } from '../../../../utils/error-message';
import { Button } from '../../../ui/button';
import { settingDescriptionId } from '../../setting-description-id';
import {
  SettingsGroup,
  SettingsRow,
  SettingsSection,
} from '../../settings-section';
import { EngineLicense } from '../types';

async function openLicense(url: string) {
  try {
    await openUrl(url);
  } catch (error) {
    console.error('Failed to open license URL:', error);
    toast.error(`Failed to open ${url}: ${errorMessage(error)}`);
  }
}

function LicenseRow({ name, version, license, url }: EngineLicense) {
  const buttonId = useId();

  return (
    <SettingsRow
      label={`${name} ${version}`}
      description={license}
      controlId={buttonId}
    >
      <Button
        id={buttonId}
        variant="outline"
        size="sm"
        aria-label={`View license of ${name}`}
        aria-describedby={settingDescriptionId(buttonId)}
        onClick={() => openLicense(url)}
      >
        View license
      </Button>
    </SettingsRow>
  );
}

export function EngineLicenses() {
  const [licenses, setLicenses] = useState<EngineLicense[]>([]);

  useEffect(() => {
    invoke<EngineLicense[]>('get_engine_licenses').then(setLicenses, error =>
      console.error('Failed to list the licenses of Nookat Engine:', error)
    );
  }, []);

  if (licenses.length === 0) {
    return null;
  }

  return (
    <SettingsSection
      title="Open source licenses"
      description="Nookat Engine is built from these open source programs. Nookat downloads them from their official releases, and each one keeps its own license."
    >
      <SettingsGroup>
        {licenses.map(license => (
          <LicenseRow key={license.name} {...license} />
        ))}
      </SettingsGroup>
    </SettingsSection>
  );
}
