import {
  DetectedEngineOption,
  NookatEngineState,
} from '../../../../types/engine-options';
import { InstallationSummary } from '../../../engine/nookat-engine-setup';
import { ConfirmDialog } from '../../../common/ConfirmDialog';
import { Dialog } from '../../../ui/dialog';
import { NOOKAT_ENGINE_NAME } from '../engine-options';

interface EngineSwitchDialogProps {
  open: boolean;
  isToNookatEngine: boolean;
  nookatEngineState: NookatEngineState | null;
  detectedEngine: DetectedEngineOption;
  isDisabled: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

function WhatStays({ from, to }: { from: string; to: string }) {
  return (
    <p>
      Images, containers and volumes stay in {from}. Nookat does not copy them,
      and you do not see them here while Nookat uses {to}.
    </p>
  );
}

function ToNookatEngine({
  state,
  detectedName,
}: {
  state: NookatEngineState | null;
  detectedName: string;
}) {
  return (
    <>
      <WhatStays from={detectedName} to={NOOKAT_ENGINE_NAME} />
      <p>
        Nookat does not stop or change {detectedName}. You can switch back to it
        here at any time.
      </p>
      {state === 'NotSetUp' && (
        <>
          <p>
            Nookat Engine is not set up yet, so its setup starts now. Nookat
            stays on {detectedName} until it is finished.
          </p>
          <p className="wrap-anywhere">
            What will be installed: <InstallationSummary />
          </p>
        </>
      )}
      {(state === 'Stopped' || state === null) && (
        <p>
          Nookat starts Nookat Engine first and stays on {detectedName} until it
          runs.
        </p>
      )}
    </>
  );
}

function ToDetectedEngine({ engine }: { engine: DetectedEngineOption }) {
  const isStoppedColima =
    engine.is_managed_colima && engine.state === 'Stopped';

  return (
    <>
      <WhatStays from={NOOKAT_ENGINE_NAME} to={engine.name} />
      <p>
        Nookat does not stop or remove Nookat Engine. You can switch back to it
        here at any time.
      </p>
      {isStoppedColima && (
        <p>
          {engine.name} is stopped. You can start it on this page after the
          switch.
        </p>
      )}
      {!isStoppedColima && engine.state !== 'Running' && (
        <p>
          {engine.name} does not answer now. Nookat connects to it as soon as it
          does.
        </p>
      )}
    </>
  );
}

export function EngineSwitchDialog({
  open,
  isToNookatEngine,
  nookatEngineState,
  detectedEngine,
  isDisabled,
  onConfirm,
  onCancel,
  onCloseAutoFocus,
}: EngineSwitchDialogProps) {
  const targetName = isToNookatEngine
    ? NOOKAT_ENGINE_NAME
    : detectedEngine.name;
  const needsSetup = isToNookatEngine && nookatEngineState === 'NotSetUp';

  return (
    <Dialog open={open} onOpenChange={isOpen => !isOpen && onCancel()}>
      <ConfirmDialog
        title={`Switch to ${targetName}?`}
        description={
          isToNookatEngine ? (
            <ToNookatEngine
              state={nookatEngineState}
              detectedName={detectedEngine.name}
            />
          ) : (
            <ToDetectedEngine engine={detectedEngine} />
          )
        }
        confirmText={needsSetup ? 'Set up and switch' : 'Switch'}
        confirmVariant="default"
        confirmDisabled={!open || isDisabled}
        onConfirm={onConfirm}
        onCancel={onCancel}
        onCloseAutoFocus={onCloseAutoFocus}
      />
    </Dialog>
  );
}
