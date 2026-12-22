export interface BulkFailure {
  id: string;
  error: string;
}

export interface BulkOutcome {
  succeeded: string[];
  failed: BulkFailure[];
}

export const distinctReasons = (failed: BulkFailure[]) => [
  ...new Set(failed.map(failure => failure.error)),
];

const NAMED_PER_REASON = 5;

const nameTheFirst = (labels: string[]) => {
  const named = labels.slice(0, NAMED_PER_REASON).join(', ');
  const unnamed = labels.length - NAMED_PER_REASON;
  return unnamed > 0 ? `${named} and ${unnamed} more` : named;
};

export const describeFailures = (
  failed: BulkFailure[],
  label: (id: string) => string
) => {
  const labelsByReason = new Map<string, string[]>();
  for (const { id, error } of failed) {
    labelsByReason.set(error, [
      ...(labelsByReason.get(error) ?? []),
      label(id),
    ]);
  }
  return [...labelsByReason].map(
    ([reason, labels]) => `${nameTheFirst(labels)}: ${reason}`
  );
};
