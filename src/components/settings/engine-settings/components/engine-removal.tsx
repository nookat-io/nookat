import { Ref, useState } from 'react';
import { useReturnFocus } from '../../../../hooks/use-return-focus';
import { EngineState } from '../../../../types/engine-state';
import { DeletionListItem } from '../../../common/deletion-list';
import { DestructiveConfirmDialog } from '../../../common/destructive-confirm-dialog';
import { formatContainerName } from '../../../containers/container-utils';
import { imageName } from '../../../images/image-prune';
import { Button } from '../../../ui/button';
import { Callout } from '../../../ui/callout';
import {
  SettingsGroup,
  SettingsRow,
  SettingsSection,
} from '../../settings-section';
import { NOOKAT_ENGINE_NAME } from '../engine-options';
import {
  EngineRemovalControl,
  EngineRemovalOperation,
} from '../hooks/use-engine-removal';

export type EngineContents = Pick<
  EngineState,
  'containers' | 'images' | 'volumes'
>;

interface EngineRemovalSectionProps {
  control: EngineRemovalControl;
  isInUse: boolean;
  contents: EngineContents | null;
  otherEngineName: string | null;
  isEngineBusy: boolean;
}

function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function itemsInTheVm(contents: EngineContents | null): DeletionListItem[] {
  if (!contents) {
    return [
      {
        id: 'vm',
        name: 'Virtual machine',
        detail:
          'With every container, image and volume in it. Nookat can list them only while it uses this engine and the engine runs.',
      },
    ];
  }

  const containers = Object.values(contents.containers);
  const volumes = Object.values(contents.volumes);
  const images = Object.values(contents.images);
  return [
    {
      id: 'vm',
      name: 'Virtual machine',
      detail: `${countOf(containers.length, 'container')}, ${countOf(volumes.length, 'volume')} and ${countOf(images.length, 'image')}`,
    },
    ...containers.map(container => ({
      id: `container ${container.id}`,
      name: formatContainerName(container),
      note: 'Container',
    })),
    ...volumes.map(volume => ({
      id: `volume ${volume.name}`,
      name: volume.name,
      note: 'Volume',
    })),
    ...images.map(image => ({
      id: `image ${image.id}`,
      name: imageName(image),
      note: 'Image',
    })),
  ];
}

const PROGRAMS: DeletionListItem = {
  id: 'programs',
  name: 'Programs in ~/.nookat/engine',
  detail:
    'Colima, Lima, the Docker CLI, Docker Compose and Docker Buildx. They stay only if your own Colima needs them.',
};

function engineAfterRemoval(
  isInUse: boolean,
  otherEngineName: string | null
): string {
  if (!otherEngineName) {
    return 'Nookat then offers to set it up again.';
  }
  return isInUse
    ? `Nookat then uses ${otherEngineName}.`
    : `Nookat keeps using ${otherEngineName}.`;
}

export function EngineRemovalSection({
  control,
  isInUse,
  contents,
  otherEngineName,
  isEngineBusy,
}: EngineRemovalSectionProps) {
  const { operation, failure, reset, remove } = control;
  const [confirming, setConfirming] = useState<EngineRemovalOperation | null>(
    null
  );
  const [itemsInDeletion, setItemsInDeletion] = useState<
    DeletionListItem[] | null
  >(null);
  const [resetRef, returnFocusToReset] = useReturnFocus<HTMLButtonElement>();
  const [removeRef, returnFocusToRemove] = useReturnFocus<HTMLButtonElement>();
  const isDisabled = isEngineBusy || operation !== null;
  const vm = itemsInDeletion ?? itemsInTheVm(contents);

  const confirm = (operation: EngineRemovalOperation) => {
    setItemsInDeletion(null);
    setConfirming(operation);
  };
  const closeAfter = async (work: () => Promise<void>) => {
    setItemsInDeletion(vm);
    await work();
    setConfirming(null);
  };

  return (
    <SettingsSection
      title={
        isInUse
          ? `Reset or remove ${NOOKAT_ENGINE_NAME}`
          : `Remove ${NOOKAT_ENGINE_NAME}`
      }
    >
      {failure && (
        <Callout tone="danger" title={failure.title}>
          <p className="wrap-anywhere">{failure.reason}</p>
        </Callout>
      )}
      <SettingsGroup>
        {isInUse && (
          <RemovalRow
            label="Reset to an empty engine"
            description="Replace the virtual machine with a new one. CPU, memory and disk go back to the defaults."
            action="Reset"
            isPending={operation === 'reset'}
            pendingLabel="Resetting..."
            isDisabled={isDisabled}
            buttonRef={resetRef}
            onClick={() => confirm('reset')}
          />
        )}
        <RemovalRow
          label="Remove from this Mac"
          description="Delete the virtual machine and the programs Nookat downloaded for it."
          action="Remove"
          isPending={operation === 'remove'}
          pendingLabel="Removing..."
          isDisabled={isDisabled}
          buttonRef={removeRef}
          onClick={() => confirm('remove')}
        />
      </SettingsGroup>
      <DestructiveConfirmDialog
        open={confirming === 'reset'}
        onOpenChange={() => setConfirming(null)}
        onCloseAutoFocus={returnFocusToReset}
        title={`Reset ${NOOKAT_ENGINE_NAME}?`}
        consequence="Nookat deletes the virtual machine with everything in it and creates an empty one. CPU, memory and disk go back to the defaults. This cannot be undone."
        itemsLabel="What is deleted"
        items={vm}
        confirmPhrase={NOOKAT_ENGINE_NAME}
        confirmText="Reset"
        pendingText="Resetting..."
        isPending={operation === 'reset'}
        onConfirm={() => closeAfter(reset)}
      />
      <DestructiveConfirmDialog
        open={confirming === 'remove'}
        onOpenChange={() => setConfirming(null)}
        onCloseAutoFocus={returnFocusToRemove}
        title={`Remove ${NOOKAT_ENGINE_NAME}?`}
        consequence={`Nookat deletes the virtual machine with everything in it and the programs, and disconnects docker in your terminal from this engine. ${engineAfterRemoval(isInUse, otherEngineName)} This cannot be undone.`}
        itemsLabel="What is deleted"
        items={[vm[0], PROGRAMS, ...vm.slice(1)]}
        confirmPhrase={NOOKAT_ENGINE_NAME}
        confirmText="Remove"
        pendingText="Removing..."
        isPending={operation === 'remove'}
        onConfirm={() => closeAfter(remove)}
      />
    </SettingsSection>
  );
}

function RemovalRow({
  label,
  description,
  action,
  isPending,
  pendingLabel,
  isDisabled,
  buttonRef,
  onClick,
}: {
  label: string;
  description: string;
  action: string;
  isPending: boolean;
  pendingLabel: string;
  isDisabled: boolean;
  buttonRef: Ref<HTMLButtonElement>;
  onClick: () => void;
}) {
  return (
    <SettingsRow label={label} description={description}>
      <Button
        ref={buttonRef}
        variant="outline"
        size="sm"
        aria-label={isPending ? undefined : `${action} ${NOOKAT_ENGINE_NAME}`}
        disabled={isDisabled}
        onClick={onClick}
      >
        {isPending ? pendingLabel : action}
      </Button>
    </SettingsRow>
  );
}
