import { ReactNode } from 'react';
import { Button } from '../../ui/button';
import { Callout, CalloutTone } from '../../ui/callout';
import { listOf, pluginCommand, pluginsIn, pluginTitles } from './cli-plugins';
import { CliPlugin, DockerInTerminal, TerminalSetup } from './types';

interface NoticeProps {
  isBusy: boolean;
  onConnect: () => void;
}

interface NoticeWithActionProps extends NoticeProps {
  tone: CalloutTone;
  title: string;
  action: string;
  children: ReactNode;
}

function NoticeWithAction({
  tone,
  title,
  action,
  isBusy,
  onConnect,
  children,
}: NoticeWithActionProps) {
  return (
    <Callout tone={tone} title={title}>
      <div className="wrap-anywhere">{children}</div>
      <Button
        className="mt-3"
        variant="outline"
        size="sm"
        onClick={onConnect}
        disabled={isBusy}
      >
        {action}
      </Button>
    </Callout>
  );
}

const ANOTHER_ENGINE = 'docker commands in your terminal use another engine';

function EngineNotice({
  docker,
  ...action
}: NoticeProps & { docker: DockerInTerminal }) {
  const endpoint = docker.endpoint ? ` (${docker.endpoint})` : '';

  switch (docker.engine) {
    case 'nookat_engine':
      return null;
    case 'another_engine':
      return (
        <NoticeWithAction
          tone="warning"
          title={ANOTHER_ENGINE}
          action="Use Nookat Engine"
          {...action}
        >
          The current Docker context is &quot;{docker.context}&quot;{endpoint}.
        </NoticeWithAction>
      );
    case 'set_by_the_shell':
      return (
        <NoticeWithAction
          tone="warning"
          title={ANOTHER_ENGINE}
          action="Check again"
          {...action}
        >
          Your shell sets DOCKER_HOST or DOCKER_CONTEXT, which overrides the
          Docker context &quot;nookat&quot;. Commands go to the context &quot;
          {docker.context}&quot;{endpoint}. Remove the variable from your shell
          files to use Nookat Engine.
        </NoticeWithAction>
      );
  }
}

function BrokenPluginNotice({
  plugins,
  ...action
}: NoticeProps & { plugins: CliPlugin[] }) {
  const isOne = plugins.length === 1;
  return (
    <NoticeWithAction
      tone="warning"
      title={`${listOf(plugins.map(pluginCommand))} ${isOne ? 'does' : 'do'} not work in your terminal`}
      action="Check again"
      {...action}
    >
      {listOf(plugins.map(plugin => plugin.path))}{' '}
      {isOne
        ? 'is a link to a program that no longer exists. Delete it'
        : 'are links to programs that no longer exist. Delete them'}
      , and Nookat adds its own {pluginTitles(plugins)}.
    </NoticeWithAction>
  );
}

export function TerminalNotices({
  setup,
  ...action
}: NoticeProps & { setup: TerminalSetup }) {
  const broken = pluginsIn(setup, 'kept_broken_link');
  const missing = pluginsIn(setup, 'can_be_linked');

  return (
    <>
      {setup.docker && <EngineNotice docker={setup.docker} {...action} />}
      {broken.length > 0 && <BrokenPluginNotice plugins={broken} {...action} />}
      {missing.length > 0 && (
        <NoticeWithAction
          tone="info"
          title={`${pluginTitles(missing)} can be added to your terminal`}
          action={missing.length === 1 ? 'Add it' : 'Add them'}
          {...action}
        >
          Nookat links {missing.length === 1 ? 'it' : 'them'} in
          ~/.docker/cli-plugins.
        </NoticeWithAction>
      )}
    </>
  );
}
