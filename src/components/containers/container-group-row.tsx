import { TableCell, TableRow } from '../ui/table';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { StatusBadge } from '../ui/status-badge';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Container, ContainerState } from './container-types';
import { ContainerGroupActions } from './container-group-actions';
import { ContainerRow } from './container-row';
import { groupStatus } from './container-status';

interface ContainerGroupRowProps {
  projectName: string;
  containers: Container[];
  isExpanded: boolean;
  selectedContainers: string[];
  onToggleGroup: (projectName: string) => void;
  onSelectionChange: (containerId: string, checked: boolean) => void;
  onOpenLogs: (container: Container) => void;
}

export function ContainerGroupRow({
  projectName,
  containers,
  isExpanded,
  selectedContainers,
  onToggleGroup,
  onSelectionChange,
  onOpenLogs,
}: ContainerGroupRowProps) {
  const hasRunningContainers = containers.some(
    c => c.state === ContainerState.Running
  );
  const allStopped = containers.every(c => c.state !== ContainerState.Running);

  if (containers.length === 0) return null;

  const status = groupStatus(containers);

  return (
    <>
      <TableRow className="bg-muted/30">
        <TableCell>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onToggleGroup(projectName)}
            className="p-0 h-auto"
            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${projectName}`}
            aria-expanded={isExpanded}
          >
            {isExpanded ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </Button>
        </TableCell>
        <TableCell className="font-semibold">
          <div className="truncate max-w-full" title={projectName}>
            {projectName}
          </div>
        </TableCell>
        <TableCell className="text-muted-foreground">
          <Badge variant="outline" className="text-xs">
            {containers.length} containers
          </Badge>
        </TableCell>
        <TableCell>
          <StatusBadge
            tone={status.tone}
            mixedWith={status.mixedWith}
            title={status.breakdown}
          >
            {status.label}
          </StatusBadge>
        </TableCell>
        <TableCell className="text-muted-foreground">-</TableCell>
        <TableCell className="text-muted-foreground">-</TableCell>
        <TableCell className="text-left">
          <ContainerGroupActions
            containers={containers}
            hasRunningContainers={hasRunningContainers}
            allStopped={allStopped}
          />
        </TableCell>
      </TableRow>

      {isExpanded &&
        containers.map(container => (
          <ContainerRow
            key={container.id}
            container={container}
            isNested={true}
            isSelected={selectedContainers.includes(container.id)}
            onSelectionChange={onSelectionChange}
            onOpenLogs={onOpenLogs}
          />
        ))}
    </>
  );
}
