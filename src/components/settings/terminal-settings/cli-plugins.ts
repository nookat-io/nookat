import { CliPlugin, CliPluginState, TerminalSetup } from './types';

const PLUGIN_TITLES: Record<string, string> = {
  'docker-compose': 'Docker Compose',
  'docker-buildx': 'Docker Buildx',
};

export const listOf = (words: string[]) =>
  [words.slice(0, -1).join(', '), ...words.slice(-1)]
    .filter(Boolean)
    .join(' and ');

export const pluginTitles = (plugins: CliPlugin[]) =>
  listOf(plugins.map(plugin => PLUGIN_TITLES[plugin.name] ?? plugin.name));

export const pluginCommand = (plugin: CliPlugin) =>
  plugin.name.replace('-', ' ');

export const pluginsIn = (setup: TerminalSetup, state: CliPluginState) =>
  setup.files.plugins.filter(plugin => plugin.state === state);
