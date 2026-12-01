import type { ReactNode } from 'react';
import { statusBadge, type BadgeStatus } from '@core/domain/presentation';

export function StatusBadge({ status }: { status: BadgeStatus }) {
  const badge = statusBadge(status);
  const tone = status === 'addendum' ? 'addendum' : status;
  return (
    <span className={`badge ${tone}`} aria-label={badge.locked ? `${badge.label}, locked` : badge.label}>
      {badge.locked ? <LockIcon /> : null}
      <span aria-hidden="true">{badge.label}</span>
    </span>
  );
}

function LockIcon() {
  return (
    <svg className="badge-lock" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3.2" y="7" width="9.6" height="6.4" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M5.3 7V5.1a2.7 2.7 0 0 1 5.4 0V7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function EmptyState({ message, action, onAction, buttonId }: { message: string; action: string; onAction: () => void; buttonId?: string }) {
  return (
    <div className="empty-state">
      <p>{message}</p>
      <button type="button" className="btn primary" id={buttonId} onClick={onAction}>{action}</button>
    </div>
  );
}

export function LearnMore({ children, about }: { children: ReactNode; about: string }) {
  return (
    <details className="learn-more">
      <summary aria-label={`Learn more about ${about}`}>Learn more</summary>
      <div className="learn-more-body">{children}</div>
    </details>
  );
}
