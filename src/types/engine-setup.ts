export type EngineSetupStatus = 'Running' | 'Failed' | 'Complete';

export type EngineSetupStep =
  'DownloadPrograms' | 'InstallPrograms' | 'DownloadImage' | 'StartVm';

export interface EngineSetupDownload {
  component: string;
  received_bytes: number;
  total_bytes: number;
}

export interface EngineSetup {
  status: EngineSetupStatus;
  step: EngineSetupStep;
  download: EngineSetupDownload | null;
  error: string | null;
  logs: string[];
}
