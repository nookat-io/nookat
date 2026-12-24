import { EngineChoice } from '../types/config';
import {
  DetectedEngineOption,
  EngineOptions,
  NookatEngineState,
} from '../types/engine-options';
import { CommandHandlers } from './containers';

export const ORBSTACK_OPTION: DetectedEngineOption = {
  name: 'OrbStack',
  endpoint: 'unix:///Users/me/.orbstack/run/docker.sock',
  state: 'Running',
  is_managed_colima: false,
};

export const COLIMA_OPTION: DetectedEngineOption = {
  name: 'Colima',
  endpoint: 'unix:///Users/me/.colima/default/docker.sock',
  state: 'Running',
  is_managed_colima: true,
};

export const usingDetectedEngine = (
  nookatEngine: NookatEngineState | null = 'Stopped',
  detected: DetectedEngineOption | null = ORBSTACK_OPTION
): EngineOptions => ({
  choice: EngineChoice.DetectedEngine,
  nookat_engine: { state: nookatEngine },
  detected_engine: detected,
});

export const usingNookatEngine = (
  detected: DetectedEngineOption | null = ORBSTACK_OPTION,
  nookatEngine: NookatEngineState | null = 'Running'
): EngineOptions => ({
  choice: EngineChoice.NookatEngine,
  nookat_engine: { state: nookatEngine },
  detected_engine: detected,
});

export const CONFIG_COMMANDS: CommandHandlers = {
  get_config: () => ({ startup: { start_on_system_startup: false } }),
  'plugin:autostart|is_enabled': () => false,
};
