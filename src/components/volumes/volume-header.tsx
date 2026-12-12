import { VolumeActions } from './volume-actions';
import { Volume, VolumeSizes } from './volume-types';
import { VolumeUsers } from './volume-utils';

interface VolumeHeaderProps {
  selectedVolumes: string[];
  volumes: Volume[];
  sizes: VolumeSizes;
  users: VolumeUsers;
  onSelectionChange?: (selected: string[]) => void;
}

export function VolumeHeader({
  selectedVolumes,
  volumes,
  sizes,
  users,
  onSelectionChange,
}: VolumeHeaderProps) {
  return (
    <div className="border border-border/50 rounded-2xl p-6 dark:bg-card/50 w-full flex flex-col items-start justify-start">
      <div className="flex items-start justify-between w-full">
        <div className="flex flex-col items-start justify-start">
          <h1 className="text-title font-semibold">Volumes</h1>
          <p className="text-muted-foreground mt-2">
            Manage your volumes
            {volumes.length > 0 &&
              ` - ${volumes.length} volume${volumes.length !== 1 ? 's' : ''} found`}
          </p>
        </div>
        <div className="flex items-start">
          <VolumeActions
            selectedVolumes={selectedVolumes}
            volumes={volumes}
            sizes={sizes}
            users={users}
            onSelectionChange={onSelectionChange}
          />
        </div>
      </div>
    </div>
  );
}
