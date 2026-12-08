interface InfoItemProps {
  label: string;
  value: string | number | null | undefined;
  fallback?: string;
}

export const InfoItem = ({
  label,
  value,
  fallback = 'Unknown',
}: InfoItemProps) => (
  <div className="min-w-0 space-y-0.5">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="text-sm break-words">{value ?? fallback}</dd>
  </div>
);
