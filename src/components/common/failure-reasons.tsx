interface FailureReasonsProps {
  reasons: string[];
}

export function FailureReasons({ reasons }: FailureReasonsProps) {
  return (
    <ul className="max-h-40 space-y-1.5 overflow-y-auto">
      {reasons.map(reason => (
        <li key={reason}>{reason}</li>
      ))}
    </ul>
  );
}
