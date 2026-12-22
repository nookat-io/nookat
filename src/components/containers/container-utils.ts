import { Container, ContainerState } from './container-types';

export interface ContainerGroup {
  projectName: string;
  containers: Container[];
  isExpanded: boolean;
}

export const getProjectName = (container: Container): string | null => {
  return (
    (container.labels && container.labels['com.docker.compose.project']) || null
  );
};

export const organizeContainers = (
  containers: Container[],
  expandedGroups: Set<string>
) => {
  const individualContainers: Container[] = [];
  const containersByProject = new Map<string, Container[]>();

  containers.forEach(container => {
    const projectName = getProjectName(container);
    if (!projectName) {
      individualContainers.push(container);
      return;
    }
    const projectContainers = containersByProject.get(projectName) ?? [];
    projectContainers.push(container);
    containersByProject.set(projectName, projectContainers);
  });

  const groupedContainers: ContainerGroup[] = Array.from(
    containersByProject,
    ([projectName, projectContainers]) => ({
      projectName,
      containers: projectContainers,
      isExpanded: expandedGroups.has(projectName),
    })
  );

  return { individualContainers, groupedContainers };
};

const isInState = (container: Container, states: ContainerState[]) =>
  container.state !== undefined && states.includes(container.state);

export const canStartContainer = (container: Container) =>
  isInState(container, [ContainerState.Exited, ContainerState.Created]);

export const canStopContainer = (container: Container) =>
  isInState(container, [ContainerState.Running, ContainerState.Restarting]);

export const canRestartContainer = canStopContainer;

export const isContainerRunning = (container: Container) =>
  container.state === ContainerState.Running;

export const canPauseContainer = isContainerRunning;

export const canOpenContainerTerminal = isContainerRunning;

export const canResumeContainer = (container: Container) =>
  container.state === ContainerState.Paused;

export const deletesWithoutForce = (container: Container) =>
  isInState(container, [
    ContainerState.Exited,
    ContainerState.Created,
    ContainerState.Dead,
  ]);

export const needsForceToDelete = (container: Container) =>
  isInState(container, [
    ContainerState.Running,
    ContainerState.Paused,
    ContainerState.Restarting,
    ContainerState.Stopping,
  ]);

export const canDeleteContainer = (container: Container) =>
  deletesWithoutForce(container) || needsForceToDelete(container);

export const asksBeforeDeleting = (containers: Container[]) =>
  containers.length > 1 || containers.some(needsForceToDelete);

export const shortContainerId = (id: string) => id.slice(0, 12);

export const formatContainerName = (container: Container): string => {
  const firstName = container.names?.[0]?.replace(/^\//, '');
  return firstName || shortContainerId(container.id);
};

export const formatContainerImage = (image: string): string => {
  if (image && image.includes('@')) {
    return image.split('@')[0];
  }
  return image;
};
