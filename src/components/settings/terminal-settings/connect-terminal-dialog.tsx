import { ReactNode } from 'react';
import { ConfirmDialog } from '../../common/ConfirmDialog';
import { Dialog } from '../../ui/dialog';
import { listOf, pluginCommand, pluginsIn, pluginTitles } from './cli-plugins';
import { TerminalSetup } from './types';

interface ConnectTerminalDialogProps {
  open: boolean;
  setup: TerminalSetup;
  onConnect: () => void;
  onCancel: () => void;
}

const FileName = ({ children }: { children: ReactNode }) => (
  <code className="font-mono text-xs wrap-anywhere text-foreground">
    {children}
  </code>
);

function FileNames({ names }: { names: string[] }) {
  return names.map((name, index) => (
    <span key={name}>
      {index > 0 && (index === names.length - 1 ? ' and ' : ', ')}
      <FileName>{name}</FileName>
    </span>
  ));
}

function ContextChange({ docker }: Pick<TerminalSetup, 'docker'>) {
  if (docker?.engine === 'nookat_engine') {
    return null;
  }
  return (
    <li>
      Create the Docker context &quot;nookat&quot; and make it the current one
      {docker && ` instead of "${docker.context}"`}. Docker commands in every
      terminal then use Nookat Engine.
    </li>
  );
}

function ShellFileChange({ files }: { files: string[] }) {
  if (files.length === 0) {
    return null;
  }
  return (
    <li>
      Add <FileName>~/.nookat/bin</FileName> to the end of the PATH in{' '}
      <FileNames names={files} />.
    </li>
  );
}

function PluginChanges({ setup }: { setup: TerminalSetup }) {
  const linked = pluginsIn(setup, 'can_be_linked');
  const kept = pluginsIn(setup, 'kept_existing');
  const broken = pluginsIn(setup, 'kept_broken_link');

  return (
    <>
      {linked.length > 0 && (
        <li>
          Link {pluginTitles(linked)} in{' '}
          <FileName>~/.docker/cli-plugins</FileName>.
        </li>
      )}
      {kept.length > 0 && (
        <li>
          Keep the {pluginTitles(kept)} that you already have in{' '}
          <FileName>~/.docker/cli-plugins</FileName>.
        </li>
      )}
      {broken.length > 0 && (
        <li>
          Leave <FileNames names={broken.map(plugin => plugin.path)} /> as{' '}
          {broken.length === 1 ? 'it is' : 'they are'}.{' '}
          {broken.length === 1
            ? 'The link leads to a program that no longer exists'
            : 'The links lead to programs that no longer exist'}
          , so {listOf(broken.map(pluginCommand))} will not work until you
          delete {broken.length === 1 ? 'it' : 'them'}.
        </li>
      )}
    </>
  );
}

export function ConnectTerminalDialog({
  open,
  setup,
  onConnect,
  onCancel,
}: ConnectTerminalDialogProps) {
  return (
    <Dialog open={open} onOpenChange={isOpen => !isOpen && onCancel()}>
      <ConfirmDialog
        title="Connect the terminal to Nookat Engine?"
        description={
          <>
            <p>Nookat makes these changes on this Mac:</p>
            <ul className="list-disc space-y-2 pl-5">
              <ContextChange docker={setup.docker} />
              <ShellFileChange files={setup.shell_files_to_change} />
              <PluginChanges setup={setup} />
            </ul>
            <p>
              You can undo them here with Disconnect. Docker then returns to the
              context it uses now.
            </p>
          </>
        }
        confirmText="Connect"
        confirmVariant="default"
        onConfirm={onConnect}
        onCancel={onCancel}
      />
    </Dialog>
  );
}
