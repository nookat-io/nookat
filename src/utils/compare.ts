const naturalOrder = new Intl.Collator(undefined, { numeric: true });

export const compareNaturally = (left: string, right: string) =>
  naturalOrder.compare(left, right);
