import { ContainerActions } from './container-actions';
import { Container } from './container-types';
import { CreateContainerDialog } from './create';

interface ContainerHeaderProps {
  selectedContainers: string[];
  containers: Container[];
  onSelectionChange?: (selected: string[]) => void;
}

export function ContainerHeader({
  selectedContainers,
  containers,
  onSelectionChange,
}: ContainerHeaderProps) {
  return (
    <div className="flex items-center justify-between">
      <div className="border border-border/50 rounded-2xl p-6 dark:bg-card/50 w-full flex flex-col items-start justify-start">
        <div className="flex items-start justify-between gap-4 w-full">
          <div className="flex shrink-0 flex-col items-start justify-start">
            <h1 className="text-title font-semibold">Containers</h1>
            <p className="text-muted-foreground mt-2">
              Manage your containers
              {containers.length > 0 &&
                ` - ${containers.length} container${containers.length !== 1 ? 's' : ''} found`}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-start justify-end gap-2">
            <ContainerActions
              selectedContainers={selectedContainers}
              containers={containers}
              onSelectionChange={onSelectionChange}
            />
            <CreateContainerDialog />
          </div>
        </div>
      </div>
    </div>
  );
}
