export function formatINR(amount: number): string {
  const absRounded = Number(Math.abs(amount).toFixed(2));
  const hasFraction = absRounded % 1 !== 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(absRounded);
  return amount < 0 ? `-₹${formatted}` : `₹${formatted}`;
}

export function isSameDay(isoString: string, compareDate: Date = new Date()): boolean {
  const date = new Date(isoString);
  return (
    date.getFullYear() === compareDate.getFullYear() &&
    date.getMonth() === compareDate.getMonth() &&
    date.getDate() === compareDate.getDate()
  );
}

export function formatTransactionDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown time';
  }
  const now = new Date();
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);

  const timeStr = date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  if (isSameDay(isoString, now)) {
    return `Today · ${timeStr}`;
  }
  if (isSameDay(isoString, yesterday)) {
    return `Yesterday · ${timeStr}`;
  }

  const dateStr = date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
  return `${dateStr} · ${timeStr}`;
}
