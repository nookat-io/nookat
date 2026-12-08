import { ThemeToggle } from '../ui/theme-toggle';
import { useEngineStatus } from '../../hooks/use-engine-status';
import {
  describeTimeline,
  diagnoseEngine,
  EngineTone,
} from '../engine/engine-diagnosis';

const TONE_DOTS: Record<EngineTone, string> = {
  neutral: 'bg-neutral-dot',
  ok: 'bg-success-dot',
  warning: 'bg-warning-dot',
  error: 'bg-danger-dot',
};

export function Header() {
  const { status, isChecking, colimaManaged, operatingSystem, timeline } =
    useEngineStatus();
  const diagnosis = diagnoseEngine(status, {
    isChecking,
    colimaManaged,
    operatingSystem,
  });
  const explanation = [
    diagnosis.title,
    diagnosis.nextStep,
    describeTimeline(diagnosis, timeline, new Date()),
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <header className="flex items-center justify-end px-6 py-4 border-b bg-card">
      <div
        className="flex items-center space-x-3 mr-8"
        title={explanation}
        role="status"
        aria-label={`Engine ${diagnosis.label}. ${explanation}`}
      >
        <span
          className={`w-3 h-3 rounded-full ${TONE_DOTS[diagnosis.tone]}`}
          aria-hidden="true"
        />
        <p className="text-xs text-muted-foreground">{diagnosis.label}</p>
      </div>
      <ThemeToggle />
    </header>
  );
}
