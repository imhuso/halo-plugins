import { badgeText } from "../shared/badges";
import "./unreadBadge.css";

export function UnreadBadge({ label }: { label?: string }): JSX.Element | null {
  const text = badgeText(label);
  if (text === null) return null;
  return <span className={`unread-badge${text ? "" : " unread-dot"}`} role="status" aria-label={`应用角标：${label}`}>{text}</span>;
}
