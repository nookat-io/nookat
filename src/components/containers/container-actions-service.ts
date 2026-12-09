import { invoke } from '@tauri-apps/api/core';
import { toast } from 'sonner';
import { errorMessage } from '../../utils/error-message';
import { BulkOutcome, describeFailures } from '../../types/bulk-outcome';
import { Container } from './container-types';
import {
  canDeleteContainer,
  canPauseContainer,
  canRestartContainer,
  canResumeContainer,
  canStartContainer,
  canStopContainer,
  formatContainerName,
} from './container-utils';
import { describeStates } from './container-status';
import { toastFailures } from '../common/failure-toast';

type ContainerAction =
  'start' | 'stop' | 'pause' | 'resume' | 'restart' | 'remove';

const PAST_TENSE: Record<ContainerAction, string> = {
  start: 'Started',
  stop: 'Stopped',
  pause: 'Paused',
  resume: 'Resumed',
  restart: 'Restarted',
  remove: 'Removed',
};

const describeContainers = (count: number) =>
  count === 1 ? 'container' : `${count} containers`;

const describeFailedContainers = (failed: number, requested: number) =>
  failed === requested
    ? describeContainers(failed)
    : `${failed} of ${requested} containers`;

async function runContainerAction(
  action: ContainerAction,
  command: string,
  target: { id: string }
): Promise<boolean> {
  try {
    await invoke(command, target);
    toast.success(`${PAST_TENSE[action]} container`);
    return true;
  } catch (error) {
    console.error(`Failed to ${action} container:`, error);
    toast.error(`Failed to ${action} container: ${errorMessage(error)}`);
    return false;
  }
}

const shortId = (id: string) => id.slice(0, 12);

const describeSkipped = (skipped: Container[]) =>
  `Skipped ${describeStates(skipped)}`;

const containerLabeler = (containers: Container[]) => {
  const names = new Map(
    containers.map(container => [container.id, formatContainerName(container)])
  );
  return (id: string) => names.get(id) || shortId(id);
};

async function runBulkContainerAction(
  action: ContainerAction,
  command: string,
  selection: Container[],
  appliesTo: (container: Container) => boolean
): Promise<string[]> {
  const containers = selection.filter(appliesTo);
  const skipped = selection.filter(container => !appliesTo(container));
  const skippedNote = skipped.length > 0 ? describeSkipped(skipped) : null;
  const ids = containers.map(container => container.id);
  let outcome: BulkOutcome;
  try {
    outcome = await invoke<BulkOutcome>(command, { ids });
  } catch (error) {
    const containers = describeContainers(ids.length);
    console.error(`Failed to ${action} ${containers}:`, error);
    toast.error(`Failed to ${action} ${containers}: ${errorMessage(error)}`);
    return [];
  }

  const { succeeded, failed } = outcome;
  if (failed.length === 0) {
    const done = `${PAST_TENSE[action]} ${describeContainers(ids.length)}`;
    if (skippedNote === null) {
      toast.success(done);
    } else {
      toast.success(done, { description: skippedNote });
    }
  } else {
    const failedContainers = describeFailedContainers(
      failed.length,
      ids.length
    );
    console.error(`Failed to ${action} ${failedContainers}:`, failed);
    toastFailures(`Failed to ${action} ${failedContainers}`, [
      ...describeFailures(failed, containerLabeler(containers)),
      ...(skippedNote === null ? [] : [skippedNote]),
    ]);
  }
  return succeeded;
}

export class ContainerActionService {
  static startContainer(id: string) {
    return runContainerAction('start', 'start_container', { id });
  }

  static stopContainer(id: string) {
    return runContainerAction('stop', 'stop_container', { id });
  }

  static pauseContainer(id: string) {
    return runContainerAction('pause', 'pause_container', { id });
  }

  static resumeContainer(id: string) {
    return runContainerAction('resume', 'unpause_container', { id });
  }

  static restartContainer(id: string) {
    return runContainerAction('restart', 'restart_container', { id });
  }

  static deleteContainer(id: string, force: boolean) {
    const command = force ? 'force_remove_container' : 'remove_container';
    return runContainerAction('remove', command, { id });
  }

  static bulkStartContainers(selection: Container[]) {
    return runBulkContainerAction(
      'start',
      'bulk_start_containers',
      selection,
      canStartContainer
    );
  }

  static bulkStopContainers(selection: Container[]) {
    return runBulkContainerAction(
      'stop',
      'bulk_stop_containers',
      selection,
      canStopContainer
    );
  }

  static bulkPauseContainers(selection: Container[]) {
    return runBulkContainerAction(
      'pause',
      'bulk_pause_containers',
      selection,
      canPauseContainer
    );
  }

  static bulkResumeContainers(selection: Container[]) {
    return runBulkContainerAction(
      'resume',
      'bulk_unpause_containers',
      selection,
      canResumeContainer
    );
  }

  static bulkRestartContainers(selection: Container[]) {
    return runBulkContainerAction(
      'restart',
      'bulk_restart_containers',
      selection,
      canRestartContainer
    );
  }

  static bulkDeleteContainers(selection: Container[], force: boolean) {
    const command = force
      ? 'bulk_force_remove_containers'
      : 'bulk_remove_containers';
    return runBulkContainerAction(
      'remove',
      command,
      selection,
      canDeleteContainer
    );
  }

  static async openTerminal(containerId: string) {
    try {
      await invoke('open_terminal', { id: containerId });
      toast.success('Terminal opened');
    } catch (error) {
      console.error('Error opening terminal:', error);
      toast.error(`Failed to open terminal: ${errorMessage(error)}`);
    }
  }

  static async pruneContainers() {
    try {
      await invoke('prune_containers');
      toast.success('Pruned stopped containers');
    } catch (error) {
      console.error('Error pruning containers:', error);
      toast.error(`Failed to prune containers: ${errorMessage(error)}`);
    }
  }
}
