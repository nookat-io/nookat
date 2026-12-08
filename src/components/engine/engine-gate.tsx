import { ReactNode } from 'react';
import { useEngineStatus } from '../../hooks/use-engine-status';
import { diagnoseEngine } from './engine-diagnosis';
import { EngineScreen } from './engine-screen';

export function EngineGate({ children }: { children: ReactNode }) {
  const {
    status,
    isChecking,
    refetch,
    colimaManaged,
    operatingSystem,
    timeline,
  } = useEngineStatus();
  const diagnosis = diagnoseEngine(status, {
    isChecking,
    colimaManaged,
    operatingSystem,
  });

  if (diagnosis.kind === 'running' || diagnosis.kind === 'checking') {
    return <>{children}</>;
  }

  return (
    <EngineScreen
      diagnosis={diagnosis}
      timeline={timeline}
      isChecking={isChecking}
      onRetry={refetch}
    />
  );
}
