export interface DeletionListItem {
  id: string;
  name: string;
  note?: string;
}

interface DeletionListProps {
  items: DeletionListItem[];
  label?: string;
}

export function DeletionList({ items, label }: DeletionListProps) {
  return (
    <ul
      aria-label={label}
      className="max-h-48 overflow-y-auto rounded-md bg-muted py-1 text-sm"
    >
      {items.map(item => (
        <li
          key={item.id}
          className="flex items-baseline justify-between gap-3 px-3 py-1.5"
        >
          <span className="min-w-0 font-mono break-all text-foreground">
            {item.name}
          </span>
          {item.note && (
            <span className="shrink-0 text-xs text-muted-foreground">
              {item.note}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
