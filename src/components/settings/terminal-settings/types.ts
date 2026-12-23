export type CliPluginState =
  | 'linked'
  | 'can_be_linked'
  | 'kept_existing'
  | 'kept_broken_link'
  | 'not_installed';

export interface CliPlugin {
  name: string;
  path: string;
  state: CliPluginState;
}

export interface TerminalFiles {
  connected: boolean;
  shell_files: string[];
  plugins: CliPlugin[];
}

export type DockerCommandsEngine =
  'nookat_engine' | 'another_engine' | 'set_by_the_shell';

export interface DockerInTerminal {
  context: string;
  endpoint: string | null;
  engine: DockerCommandsEngine;
}

export interface TerminalSetup {
  nookat_engine_chosen: boolean;
  files: TerminalFiles;
  shell_files_to_change: string[];
  docker: DockerInTerminal | null;
}
