import { formatDistanceToNow } from 'date-fns';

export function RelativeTime({ date }: { date: Date }) {
  return (
    <time
      dateTime={date.toISOString()}
      title={date.toLocaleString()}
      className="block truncate"
    >
      {formatDistanceToNow(date, { addSuffix: true })}
    </time>
  );
}
