import { IsoDateString } from './iso-date-string';

export enum Theme {
  Light = 'light',
  Dark = 'dark',
  System = 'system',
}

export enum Language {
  English = 'en',
  Russian = 'ru',
}

export interface TelemetrySettings {
  send_anonymous_usage_data: boolean;
  error_reporting: boolean;
}

export interface StartupSettings {
  start_on_system_startup: boolean;
  minimize_to_tray: boolean;
  check_for_updates: boolean;
  last_update_check?: IsoDateString;
  auto_update_settings: boolean;
}

export enum EngineChoice {
  NookatEngine = 'nookat_engine',
  DetectedEngine = 'detected_engine',
}

export interface EngineSettings {
  choice: EngineChoice | null;
  docker_context_before_nookat: string | null;
  setup_unfinished: boolean;
}

export interface AppConfig {
  theme: Theme;
  language: Language;
  telemetry: TelemetrySettings;
  startup: StartupSettings;
  sidebar_collapsed: boolean;
  engine: EngineSettings;
}
