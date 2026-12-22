import { Container, MountPointType } from '../containers/container-types';
import { formatContainerName } from '../containers/container-utils';
import { Volume, VolumeSizes } from './volume-types';

const ANONYMOUS_LABEL = 'com.docker.volume.anonymous';
const GENERATED_NAME = /^[0-9a-f]{64}$/;

export type VolumeUsers = Record<string, string[]>;

const hasAnonymousLabel = (volume: Volume) =>
  volume.labels?.[ANONYMOUS_LABEL] !== undefined;

export const isAnonymousVolume = (volume: Volume) =>
  hasAnonymousLabel(volume) || GENERATED_NAME.test(volume.name);

export const isRemovedByPrune = (volume: Volume) =>
  hasAnonymousLabel(volume) && !volume.in_use;

export const deletableVolumes = (volumes: Volume[]) =>
  volumes.filter(volume => !volume.in_use);

export const sizeOf = (sizes: VolumeSizes, name: string) =>
  Object.prototype.hasOwnProperty.call(sizes, name) ? sizes[name] : undefined;

export const usersByVolume = (containers: Container[]): VolumeUsers => {
  const users: VolumeUsers = {};
  for (const container of containers) {
    for (const mount of container.mounts ?? []) {
      if (mount.mount_type === MountPointType.Volume && mount.name) {
        users[mount.name] = [
          ...(users[mount.name] ?? []),
          formatContainerName(container),
        ];
      }
    }
  }
  return users;
};

export const usersOf = (users: VolumeUsers, name: string) =>
  Object.prototype.hasOwnProperty.call(users, name) ? users[name] : [];
