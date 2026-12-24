export function badgeText(label: string | undefined): string | null {
  const value = label?.trim();
  if (!value || /^0+$/.test(value)) return null;
  if (/^\d+\+?$/.test(value)) return Number.parseInt(value, 10) > 99 ? "99+" : value;
  return "";
}
