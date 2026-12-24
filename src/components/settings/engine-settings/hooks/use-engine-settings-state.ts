import { useState, useEffect, useCallback, useRef } from 'react';
import { useEngineStatus } from '../../../../hooks/use-engine-status';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { toast } from 'sonner';
import { DockerInfo } from '../../../../types/docker-info';
import { errorMessage } from '../../../../utils/error-message';
import {
  InstallationOperation,
  InstallationStep,
  InstallationProgress,
  ColimaEngineStopProgressType,
  ChangeColimaVmSetting,
  ConnectedEngine,
  ColimaVm,
  ColimaVmSettings,
  ColimaVmSettingsChanges,
  EditableColimaVmSetting,
  EngineConnection,
  StopStep,
} from '../types';

const SUPPORT_UNKNOWN = null;
const ENGINE_VALIDATION_MS = 2000;
const STOP_RESULT_SHOWN_MS = 2000;

function withSettingChange<K extends EditableColimaVmSetting>(
  changes: ColimaVmSettingsChanges,
  setting: K,
  value: ColimaVmSettings[K],
  current: ColimaVmSettings | undefined
): ColimaVmSettingsChanges {
  const next = { ...changes, [setting]: value };
  if (current?.[setting] === value) {
    delete next[setting];
  }
  return next;
}

const validatingEngine =
  (completedLog: string) =>
  (previous: InstallationProgress): InstallationProgress => ({
    ...previous,
    step: 'Validating engine...',
    message: 'Testing Docker connectivity and engine status',
    percentage: 95,
    logs: [...previous.logs, completedLog],
  });

function connectionTo(engine: ConnectedEngine | null): EngineConnection {
  return engine ? { kind: 'connected', engine } : { kind: 'disconnected' };
}

export interface EngineSettingsState {
  colimaSupported: boolean | typeof SUPPORT_UNKNOWN;
  colimaSupportError: string | null;
  installationOperation: InstallationOperation;
  installationStep: InstallationStep;
  stopStep: StopStep;
  colimaAvailable: boolean | null;
  colimaVm: ColimaVm | null;
  colimaVmError: string | null;
  changes: ColimaVmSettingsChanges;
  installationProgress: InstallationProgress;
  stopProgress: ColimaEngineStopProgressType;
  error: string | null;
  dockerInfo: DockerInfo | null;
  engineConnection: EngineConnection;
  showEngineConfig: boolean;
  isSwitchingDockerContext: boolean;
  dockerContextError: string | null;
}

export interface EngineSettingsActions {
  setInstallationStep: (step: InstallationStep) => void;
  setStopStep: (step: StopStep) => void;
  changeSetting: ChangeColimaVmSetting;
  setError: (error: string | null) => void;
  setShowEngineConfig: (show: boolean) => void;
  handleStartEngine: () => Promise<void>;
  handleRetry: () => void;
  fetchEngineDetails: () => Promise<void>;
  fetchColimaVm: () => Promise<void>;
  readColimaAgain: () => Promise<void>;
  handleStopEngine: () => Promise<void>;
  handleRestartEngine: () => Promise<void>;
  checkColimaSupport: () => Promise<void>;
  switchDockerToColima: () => Promise<void>;
}

export function useEngineSettingsState(): [
  EngineSettingsState,
  EngineSettingsActions,
] {
  const [colimaSupported, setColimaSupported] =
    useState<EngineSettingsState['colimaSupported']>(SUPPORT_UNKNOWN);
  const [colimaSupportError, setColimaSupportError] = useState<string | null>(
    null
  );
  const [installationOperation, setInstallationOperation] =
    useState<InstallationOperation>('start');
  const [installationStep, setInstallationStep] =
    useState<InstallationStep>('idle');
  const [stopStep, setStopStep] = useState<StopStep>('idle');
  const [colimaAvailable, setColimaAvailable] = useState<boolean | null>(null);
  const [colimaVm, setColimaVm] = useState<ColimaVm | null>(null);
  const [colimaVmError, setColimaVmError] = useState<string | null>(null);
  const [changes, setChanges] = useState<ColimaVmSettingsChanges>({});
  const [installationProgress, setInstallationProgress] =
    useState<InstallationProgress>({
      step: '',
      message: '',
      percentage: 0,
      logs: [],
    });
  const [stopProgress, setStopProgress] =
    useState<ColimaEngineStopProgressType>({
      step: '',
      message: '',
      percentage: 0,
      logs: [],
    });
  const [error, setError] = useState<string | null>(null);
  const [dockerInfo, setDockerInfo] = useState<DockerInfo | null>(null);
  const [engineConnection, setEngineConnection] = useState<EngineConnection>({
    kind: 'checking',
  });
  const latestColimaCheck = useRef(0);
  const latestColimaVmRequest = useRef(0);
  const latestEngineDetailsRequest = useRef(0);
  const holdsEngineDetailsWhileRestarting = useRef(false);
  const [showEngineConfig, setShowEngineConfig] = useState(false);
  const { status: engineStatus } = useEngineStatus();
  const engineAnswers =
    typeof engineStatus === 'object' && 'Running' in engineStatus;
  const [isSwitchingDockerContext, setIsSwitchingDockerContext] =
    useState(false);
  const [dockerContextError, setDockerContextError] = useState<string | null>(
    null
  );

  const probeColimaSupport = useCallback(
    () =>
      invoke<boolean>('is_colima_supported').then(setColimaSupported, err => {
        console.error('Error checking Colima platform support:', err);
        setColimaSupported(SUPPORT_UNKNOWN);
        setColimaSupportError(errorMessage(err));
      }),
    []
  );

  useEffect(() => {
    probeColimaSupport();
  }, [probeColimaSupport]);

  const checkColimaSupport = async () => {
    setColimaSupportError(null);
    await probeColimaSupport();
  };

  const fetchEngineDetails = useCallback(() => {
    const request = ++latestEngineDetailsRequest.current;
    const unlessSuperseded =
      <T>(apply: (value: T) => void) =>
      (value: T) => {
        if (
          request === latestEngineDetailsRequest.current &&
          !holdsEngineDetailsWhileRestarting.current
        ) {
          apply(value);
        }
      };

    return Promise.all([
      invoke<DockerInfo | null>('get_docker_info').then(
        unlessSuperseded(setDockerInfo),
        unlessSuperseded(err => {
          console.error('Error fetching Docker info:', err);
          setDockerInfo(null);
        })
      ),
      invoke<ConnectedEngine | null>('get_connected_engine').then(
        unlessSuperseded(engine => setEngineConnection(connectionTo(engine))),
        unlessSuperseded(err => {
          console.error('Error describing the connected engine:', err);
          setEngineConnection({
            kind: 'unidentified',
            error: errorMessage(err),
          });
        })
      ),
    ]).then(() => undefined);
  }, []);

  const fetchColimaVm = useCallback(() => {
    const request = ++latestColimaVmRequest.current;
    const isLatest = () => request === latestColimaVmRequest.current;

    return invoke<ColimaVm>('get_colima_vm').then(
      vm => {
        if (isLatest()) {
          setColimaVm(vm);
          setColimaVmError(null);
        }
      },
      err => {
        console.error('Error reading the Colima profile:', err);
        if (isLatest()) {
          setColimaVmError(errorMessage(err));
        }
      }
    );
  }, []);

  const refreshColimaVmAfterStart = useCallback(
    () => fetchColimaVm().then(() => setChanges({})),
    [fetchColimaVm]
  );

  const readColima = useCallback(() => {
    const check = ++latestColimaCheck.current;
    return invoke<boolean>('check_colima_availability')
      .catch(err => {
        console.error('Error checking availability:', err);
        return false;
      })
      .then(async isAvailable => {
        if (check !== latestColimaCheck.current) {
          return;
        }
        setColimaAvailable(isAvailable);
        if (isAvailable) {
          await fetchColimaVm();
        }
      });
  }, [fetchColimaVm]);

  const readColimaAgain = async () => {
    latestColimaVmRequest.current += 1;
    setColimaAvailable(null);
    setColimaVm(null);
    setColimaVmError(null);
    setChanges({});
    setDockerContextError(null);
    setDockerInfo(null);
    setEngineConnection({ kind: 'checking' });
    handleRetry();
    await Promise.all([readColima(), fetchEngineDetails()]);
  };

  useEffect(() => {
    readColima();
  }, [readColima]);

  const isOperating =
    installationStep === 'starting-vm' ||
    installationStep === 'restarting' ||
    installationStep === 'validating' ||
    stopStep === 'stopping-vm' ||
    stopStep === 'complete';
  const engineStatusKey = JSON.stringify(engineStatus);
  const lastEngineStatusKey = useRef(engineStatusKey);
  useEffect(() => {
    const statusChanged = lastEngineStatusKey.current !== engineStatusKey;
    lastEngineStatusKey.current = engineStatusKey;
    if (statusChanged && !isOperating) {
      readColima();
    }
  }, [engineStatusKey, isOperating, readColima]);

  const operationFailed = installationStep === 'error' || stopStep === 'error';
  useEffect(() => {
    if (operationFailed) {
      readColima();
    }
  }, [operationFailed, readColima]);

  useEffect(() => {
    fetchEngineDetails();
  }, [engineAnswers, fetchEngineDetails]);

  useEffect(() => {
    const unlisten = listen('engine-connected', () => fetchEngineDetails());
    return () => {
      unlisten.then(stop => stop());
    };
  }, [fetchEngineDetails]);

  useEffect(() => {
    if (installationStep !== 'starting-vm') {
      return;
    }

    const unlistenPromises = [
      listen<InstallationProgress>('vm-startup-progress', event =>
        setInstallationProgress(event.payload)
      ),
      listen('vm-startup-complete', () => {
        setInstallationStep('validating');
        setInstallationProgress(
          validatingEngine('[INFO] Engine startup completed successfully')
        );
      }),
      listen<string>('vm-startup-error', event => {
        setError(event.payload);
        setInstallationStep('error');
      }),
    ];

    return () => {
      unlistenPromises.forEach(unlisten => {
        unlisten.then(cleanup => cleanup());
      });
    };
  }, [installationStep]);

  useEffect(() => {
    if (installationStep !== 'validating') {
      return;
    }

    const restarted = installationOperation === 'restart';
    const engineReady = setTimeout(() => {
      setInstallationStep('complete');
      holdsEngineDetailsWhileRestarting.current = false;
      fetchEngineDetails().catch(() => {});
      refreshColimaVmAfterStart();
      setInstallationProgress(prev => ({
        ...prev,
        step: 'Engine Ready!',
        message: 'Colima engine is ready to use',
        percentage: 100,
        logs: [
          ...prev.logs,
          restarted
            ? '[INFO] Engine restarted successfully'
            : '[INFO] Engine started successfully',
        ],
      }));
      if (restarted) {
        toast.success('Engine restarted');
      }
    }, ENGINE_VALIDATION_MS);

    return () => clearTimeout(engineReady);
  }, [
    installationStep,
    installationOperation,
    fetchEngineDetails,
    refreshColimaVmAfterStart,
  ]);

  useEffect(() => {
    if (installationStep !== 'restarting') {
      return;
    }

    let stopLogs: string[] = [];
    const unlistenPromises = [
      listen<ColimaEngineStopProgressType>('vm-stop-progress', event => {
        stopLogs = event.payload.logs;
        setInstallationProgress({ ...event.payload, percentage: null });
      }),
      listen<InstallationProgress>('vm-startup-progress', event =>
        setInstallationProgress({
          ...event.payload,
          logs: [...stopLogs, ...event.payload.logs],
        })
      ),
    ];

    return () => {
      unlistenPromises.forEach(unlisten => {
        unlisten.then(cleanup => cleanup());
      });
    };
  }, [installationStep]);

  useEffect(() => {
    if (stopStep !== 'stopping-vm') {
      return;
    }

    const unlistenPromises = [
      listen<ColimaEngineStopProgressType>('vm-stop-progress', event =>
        setStopProgress(event.payload)
      ),
      listen<ColimaEngineStopProgressType | null>('vm-stop-complete', event => {
        setStopStep('complete');
        toast.success('Engine stopped');
        const progressReportedByBackend = event.payload;
        setStopProgress(
          prev => progressReportedByBackend ?? { ...prev, percentage: 100 }
        );
      }),
      listen<string>('vm-stop-error', event => {
        setError(event.payload);
        setStopStep('error');
      }),
    ];

    return () => {
      unlistenPromises.forEach(unlisten => {
        unlisten.then(cleanup => cleanup());
      });
    };
  }, [stopStep]);

  useEffect(() => {
    if (stopStep !== 'complete') {
      return;
    }

    const backToIdle = setTimeout(() => {
      fetchEngineDetails().catch(() => {});
      fetchColimaVm();
      setStopStep('idle');
    }, STOP_RESULT_SHOWN_MS);

    return () => clearTimeout(backToIdle);
  }, [stopStep, fetchEngineDetails, fetchColimaVm]);

  const handleStartEngine = async () => {
    setInstallationOperation('start');
    setInstallationStep('starting-vm');
    setError(null);
    setInstallationProgress({
      step: 'Starting Engine...',
      message: 'Initializing Colima virtual machine',
      percentage: null,
      logs: ['[INFO] Starting Colima engine...'],
    });

    try {
      await invoke('start_colima_vm_command', { changes });
    } catch (error) {
      console.error('Engine startup failed:', error);
      setError(errorMessage(error));
      setInstallationStep('error');
    }
  };

  const handleStopEngine = async () => {
    setStopStep('stopping-vm');
    setError(null);
    setStopProgress({
      step: 'Stopping Engine...',
      message: 'Stopping Colima virtual machine',
      percentage: 0,
      logs: ['[INFO] Stopping Colima engine...'],
    });

    try {
      await invoke('stop_colima_vm_command');
    } catch (error) {
      console.error('Engine stop failed:', error);
      setError(errorMessage(error));
      setStopStep('error');
    }
  };

  const handleRestartEngine = async () => {
    holdsEngineDetailsWhileRestarting.current = true;
    setInstallationOperation('restart');
    setInstallationStep('restarting');
    setError(null);
    setInstallationProgress({
      step: 'Restarting Engine...',
      message: 'Stopping the Colima virtual machine to start it again',
      percentage: null,
      logs: ['[INFO] Restarting Colima engine...'],
    });

    try {
      await invoke('restart_colima_vm_command', { changes });
      setInstallationStep('validating');
      setInstallationProgress(
        validatingEngine('[INFO] Engine restart completed successfully')
      );
    } catch (error) {
      console.error('Engine restart failed:', error);
      setError(errorMessage(error));
      setInstallationStep('error');
      holdsEngineDetailsWhileRestarting.current = false;
      fetchEngineDetails().catch(() => {});
    }
  };

  const switchDockerToColima = () => {
    setIsSwitchingDockerContext(true);
    setDockerContextError(null);
    return invoke('use_colima_docker_context_command')
      .then(
        async () => {
          await Promise.all([fetchColimaVm(), fetchEngineDetails()]);
        },
        err => {
          console.error('Error switching the Docker context to Colima:', err);
          setDockerContextError(errorMessage(err));
        }
      )
      .finally(() => setIsSwitchingDockerContext(false));
  };

  const changeSetting: ChangeColimaVmSetting = (setting, value) => {
    setChanges(previous =>
      withSettingChange(previous, setting, value, colimaVm?.profile.settings)
    );
  };

  const handleRetry = () => {
    setInstallationStep('idle');
    setStopStep('idle');
    setError(null);
    setInstallationProgress({
      step: '',
      message: '',
      percentage: 0,
      logs: [],
    });
    setStopProgress({
      step: '',
      message: '',
      percentage: 0,
      logs: [],
    });
  };

  const state: EngineSettingsState = {
    colimaSupported,
    colimaSupportError,
    installationOperation,
    installationStep,
    stopStep,
    colimaAvailable,
    colimaVm,
    colimaVmError,
    changes,
    installationProgress,
    stopProgress,
    error,
    dockerInfo,
    engineConnection,
    showEngineConfig,
    isSwitchingDockerContext,
    dockerContextError,
  };

  const actions: EngineSettingsActions = {
    setInstallationStep,
    setStopStep,
    changeSetting,
    setError,
    setShowEngineConfig,
    handleStartEngine,
    handleRetry,
    fetchEngineDetails,
    fetchColimaVm,
    readColimaAgain,
    handleStopEngine,
    handleRestartEngine,
    checkColimaSupport,
    switchDockerToColima,
  };

  return [state, actions];
}
