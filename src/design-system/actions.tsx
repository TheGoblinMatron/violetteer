import { useInitialFocus } from './focus.ts';
import { type ReactNode, type ComponentProps } from 'react';
import { Link as RouterLink } from 'react-router';
import {
  CircleAlert,
  CircleCheck,
  Info,
  TriangleAlert,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';

type Tone = 'default' | 'primary' | 'success' | 'error' | 'warning' | 'info';

type Action =
  | (ComponentProps<'button'> & { to?: never; href?: never })
  | (ComponentProps<'a'> & { href: string; to?: never })
  | ComponentProps<typeof RouterLink>;
type ButtonProps = Action & {
  color?: Tone;
  variant?: 'primary' | 'outline' | 'quiet';
  icon?: ReactNode;
  size?: 'small' | 'large';
  fullWidth?: boolean;
  loading?: boolean;
};
export function Button({
  variant = 'quiet',
  color = 'primary',
  icon,
  size,
  loading,
  fullWidth,
  className = '',
  children,
  ...props
}: ButtonProps) {
  const attrs = {
    ...useInitialFocus(props.autoFocus),
    className: 'action ' + className,
    'data-tone': color,
    'data-variant': variant,
    'data-size': size,
    'data-wide': fullWidth,
  };
  const content = (
    <>
      {loading ? <CircularProgress size={17} /> : icon}
      {children}
    </>
  );
  if ('to' in props && props.to !== undefined)
    return (
      <RouterLink {...props} {...attrs}>
        {content}
      </RouterLink>
    );
  if ('href' in props && props.href !== undefined)
    return (
      <a {...props} {...attrs}>
        {content}
      </a>
    );
  return (
    <button type="button" {...props} {...attrs} aria-busy={loading} disabled={loading || props.disabled}>
      {content}
    </button>
  );
}

type IconProps = (
  (ComponentProps<'button'> & { href?: never }) | (ComponentProps<'a'> & { href: string })
) & { size?: 'small'; color?: Tone };
export function IconButton({ color = 'default', size, className = '', ...props }: IconProps) {
  const attrs = { className: 'icon-action ' + className, 'data-size': size, 'data-tone': color };
  if (props.href !== undefined) return <a {...props} {...attrs} />;
  return <button type="button" {...props} {...attrs} />;
}

const symbols = { error: CircleAlert, warning: TriangleAlert, success: CircleCheck, info: Info };
export function Alert({
  severity = 'info',
  action,
  children,
  onClose,
  closeText = 'Dismiss',
  className = '',
  ...props
}: ComponentProps<'div'> & {
  severity?: keyof typeof symbols;
  action?: ReactNode;
  onClose?: () => void;
  closeText?: string;
}) {
  const Symbol = symbols[severity];
  return (
    <div
      role="alert"
      {...props}
      data-tone={severity}
      data-action={action ? true : undefined}
      className={'alert ' + className}
    >
      <Symbol size={19} aria-hidden />
      <div className="alert-message">{children}</div>
      {action}
      {onClose && (
        <IconButton size="small" aria-label={closeText} onClick={onClose}>
          <X size={17} />
        </IconButton>
      )}
    </div>
  );
}

export function Chip({
  label,
  icon,
  size,
  color = 'default',
  outlined,
  onDelete,
  disabled,
  className = '',
  style,
}: {
  label: ReactNode;
  icon?: ReactNode;
  size?: 'small';
  color?: Tone;
  outlined?: boolean;
  onDelete?: () => void;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const attrs = {
    className: 'chip ' + className,
    style,
    'data-tone': color,
    'data-size': size,
    'data-outlined': outlined,
  };
  const body = (
    <>
      {icon}
      <span className="truncate">{label}</span>
    </>
  );
  return onDelete ? (
    <button
      type="button"
      disabled={disabled}
      {...attrs}
      onClick={onDelete}
      onKeyDown={(event) => {
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          onDelete();
        }
      }}
    >
      {body}
      <X size={15} />
    </button>
  ) : (
    <span {...attrs}>{body}</span>
  );
}

export function Divider({ className = '', ...props }: ComponentProps<'hr'>) {
  return <hr {...props} className={'rule ' + className} />;
}
export function CircularProgress({ size = 24, ...props }: ComponentProps<'span'> & { size?: number }) {
  return (
    <span
      role="progressbar"
      aria-label="Loading"
      className="spinner"
      style={{ width: size, height: size }}
      {...props}
    />
  );
}
export function LinearProgress({
  variant,
  value,
  ...props
}: ComponentProps<'progress'> & { variant: 'determinate' | 'indeterminate' }) {
  return <progress max={100} value={variant === 'determinate' ? value : undefined} {...props} />;
}

export function Pagination({
  page,
  count,
  onChange,
}: {
  page: number;
  count: number;
  onChange: (page: number) => void;
}) {
  const start = Math.max(1, Math.min(page - 1, count - 2));
  function control(target: number, label: string, content: ReactNode, disabled: boolean) {
    return (
      <IconButton
        key={label}
        size="small"
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(target)}
      >
        {content}
      </IconButton>
    );
  }
  return (
    <nav className="pagination" aria-label="Pagination">
      {control(1, 'Go to first page', <ChevronsLeft />, page === 1)}
      {control(page - 1, 'Go to previous page', <ChevronLeft />, page === 1)}
      {Array.from({ length: Math.min(count, 3) }, (_, i) => start + i).map((number) => (
        <IconButton
          key={number}
          size="small"
          aria-label={'Page ' + number}
          aria-current={number === page ? 'page' : undefined}
          onClick={() => onChange(number)}
        >
          {number}
        </IconButton>
      ))}
      {control(page + 1, 'Go to next page', <ChevronRight />, page === count)}
      {control(count, 'Go to last page', <ChevronsRight />, page === count)}
    </nav>
  );
}

export function InlineButton({ className = '', ...props }: ComponentProps<'button'>) {
  return <button type="button" {...props} className={'inline-button ' + className} />;
}
