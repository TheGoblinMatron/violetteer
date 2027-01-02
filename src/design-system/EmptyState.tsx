import type { ReactNode } from 'react';

interface EmptyStateProps {
  illustration: string;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ illustration, title, description, action }: EmptyStateProps) {
  return (
    <div className="stack center-items center-text" style={{ paddingBlock: 'clamp(24px, 7vh, 80px)' }}>
      <img src={illustration} alt="" width={192} height={160} />
      <h2 className="page-title responsive-title">{title}</h2>
      <p className="body-copy mt-8 mb-24 muted" style={{ maxWidth: '40ch', textWrap: 'balance' }}>
        {description}
      </p>
      {action}
    </div>
  );
}
