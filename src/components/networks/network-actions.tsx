import { bulkRemoveNetworks } from './network-actions-service';
import { useState } from 'react';
import { NetworkCreateDialog } from './network-create-dialog';
import { DeleteSelectedButton } from '../common/delete-selected-button';

interface NetworkActionsProps {
  selectedNetworks: string[];
  networkNames: readonly string[];
  onSelectionChange?: (selected: string[]) => void;
}

export function NetworkActions({
  selectedNetworks,
  networkNames,
  onSelectionChange,
}: NetworkActionsProps) {
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteSelected = async () => {
    if (selectedNetworks.length === 0) return;

    setIsDeleting(true);
    try {
      const deletedNames = await bulkRemoveNetworks(selectedNetworks);
      onSelectionChange?.(
        selectedNetworks.filter(name => !deletedNames.includes(name))
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <NetworkCreateDialog existingNetworkNames={networkNames} />
      {selectedNetworks.length > 0 && (
        <DeleteSelectedButton
          isDeleting={isDeleting}
          onClick={handleDeleteSelected}
        />
      )}
    </div>
  );
}
