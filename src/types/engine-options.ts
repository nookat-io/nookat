import { EngineChoice } from './config';

export type NookatEngineState = 'NotSetUp' | 'Running' | 'Stopped';

export type DetectedEngineState = 'Running' | 'Stopped' | 'NotAnswering';

export interface DetectedEngineOption {
  name: string;
  endpoint: string;
  state: DetectedEngineState;
  is_managed_colima: boolean;
}

export interface EngineOptions {
  choice: EngineChoice | null;
  nookat_engine: { state: NookatEngineState | null };
  detected_engine: DetectedEngineOption | null;
}
