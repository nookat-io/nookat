import { EngineChoice } from '../../../types/config';
import { EngineOptions } from '../../../types/engine-options';
import { EngineScreenKind } from '../../engine/engine-diagnosis';
import { EngineSetupControl } from '../../engine/use-engine-setup';

export const NOOKAT_ENGINE_NAME = 'Nookat Engine';

const LOCAL_SOCKET = 'unix://';

export interface RunningUnusedEngine {
  choice: EngineChoice;
  name: string;
  nameInUse: string;
  canBeStopped: boolean;
}

export function offersAChoice(options: EngineOptions): boolean {
  return (
    options.choice === EngineChoice.NookatEngine ||
    (options.choice === EngineChoice.DetectedEngine &&
      options.detected_engine !== null)
  );
}

export function runningUnusedEngine({
  choice,
  nookat_engine: nookatEngine,
  detected_engine: detectedEngine,
}: EngineOptions): RunningUnusedEngine | null {
  if (!detectedEngine) {
    return null;
  }
  if (choice === EngineChoice.DetectedEngine) {
    return nookatEngine.state === 'Running'
      ? {
          choice: EngineChoice.NookatEngine,
          name: NOOKAT_ENGINE_NAME,
          nameInUse: detectedEngine.name,
          canBeStopped: true,
        }
      : null;
  }
  const runsOnThisMac = detectedEngine.endpoint.startsWith(LOCAL_SOCKET);
  return detectedEngine.state === 'Running' && runsOnThisMac
    ? {
        choice: EngineChoice.DetectedEngine,
        name: detectedEngine.name,
        nameInUse: NOOKAT_ENGINE_NAME,
        canBeStopped: detectedEngine.is_managed_colima,
      }
    : null;
}

export function isSetupGoingOn({
  setup,
  isBusy,
  commandError,
}: Pick<EngineSetupControl, 'setup' | 'isBusy' | 'commandError'>): boolean {
  const isUnfinished = setup ? setup.status !== 'Complete' : isBusy;
  return isUnfinished || commandError !== null;
}

interface PageSituation {
  options: EngineOptions | null | undefined;
  optionsAreUnreadable: boolean;
  colimaIsSupported: boolean;
  colimaIsMissing: boolean;
  usesOtherEngine: boolean;
  setupGoesOn: boolean;
  setupIsRunning: boolean;
  diagnosis: EngineScreenKind;
}

export function visibleSections({
  options,
  optionsAreUnreadable,
  colimaIsSupported,
  colimaIsMissing,
  usesOtherEngine,
  setupGoesOn,
  setupIsRunning,
  diagnosis,
}: PageSituation) {
  const optionsAreLoading = options === undefined && !optionsAreUnreadable;
  const hasAChoice = !!options && offersAChoice(options);
  const usesNookatEngine = options?.choice === EngineChoice.NookatEngine;
  const setupNeedsAConfirmedSwitch = hasAChoice && !usesNookatEngine;

  const showsRequestedSetup =
    setupGoesOn && !(usesNookatEngine && diagnosis === 'running');
  const hasNothingToConfigure = colimaIsMissing && !usesOtherEngine;
  const setupIsTheOnlyWay = diagnosis === 'setup' || hasNothingToConfigure;
  const setupWaitsForTheOptions = setupIsTheOnlyWay && optionsAreLoading;
  const offersSetup =
    setupIsTheOnlyWay && !optionsAreLoading && !setupNeedsAConfirmedSwitch;
  const setup = showsRequestedSetup || offersSetup;
  const nookatEngineExists =
    !!options && options.nookat_engine.state !== 'NotSetUp';

  return {
    choice: colimaIsSupported && (options === undefined || hasAChoice),
    setup,
    configuration: !setup && !setupWaitsForTheOptions && !hasNothingToConfigure,
    removal: colimaIsSupported && nookatEngineExists && !setupIsRunning,
  };
}
