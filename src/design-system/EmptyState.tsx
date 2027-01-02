import type { ReactNode } from 'react';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

interface EmptyStateProps {
  illustration: string;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ illustration, title, description, action }: EmptyStateProps) {
  return (
    <Stack sx={{ alignItems: 'center', textAlign: 'center', py: 'clamp(24px, 7vh, 80px)' }}>
      <img src={illustration} alt="" width={192} height={160} />
      <Typography
        component="h2"
        variant="h4"
        sx={{ mt: 2, color: 'var(--heading)', fontSize: { xs: 26, sm: 32 } }}
      >
        {title}
      </Typography>
      <Typography sx={{ mt: 1, mb: 3, maxWidth: '40ch', color: 'var(--muted)', textWrap: 'balance' }}>
        {description}
      </Typography>
      {action}
    </Stack>
  );
}
