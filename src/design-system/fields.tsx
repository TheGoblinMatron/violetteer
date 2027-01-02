import { Search } from './icons.ts';
import { Button } from './actions.tsx';
import { useInitialFocus } from './focus.ts';
import {
  createContext,
  useContext,
  useId,
  type ReactNode,
  type ComponentProps,
  type ChangeEventHandler,
  type KeyboardEventHandler,
} from 'react';

type TextFieldProps = {
  label: string;
  helperText?: ReactNode;
  prefix?: ReactNode;
  suffix?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  error?: boolean;
  size?: 'small';
  margin?: 'normal';
  fullWidth?: boolean;
  className?: string;
  style?: React.CSSProperties;
  name?: string;
  placeholder?: string;
  autoComplete?: string;
  value?: string;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement | HTMLTextAreaElement>;
} & (
  | { select: true; children: ReactNode; onChange: ChangeEventHandler<HTMLSelectElement> }
  | {
      select?: false;
      multiline?: boolean;
      type?: string;
      rows?: number;
      onChange?: ChangeEventHandler<HTMLInputElement | HTMLTextAreaElement>;
    }
);

export function TextField(props: TextFieldProps) {
  const id = useId();
  const {
    label,
    helperText,
    prefix,
    suffix,
    required,
    autoFocus,
    disabled,
    size,
    margin,
    fullWidth,
    error,
    value,
    name,
    placeholder,
    autoComplete,
    className = '',
    style,
    onKeyDown,
  } = props;
  const input = {
    ...useInitialFocus(autoFocus),
    id,
    value,
    name,
    required,
    disabled,
    placeholder,
    autoComplete,
    'aria-invalid': error || undefined,
    'aria-describedby': helperText ? id + '-hint' : undefined,
  };
  return (
    <div
      className={'field ' + className}
      data-wide={fullWidth}
      data-size={size}
      data-margin={margin}
      data-error={error}
      style={style}
    >
      <label htmlFor={id}>
        {label}
        {required && <span aria-hidden> *</span>}
      </label>
      <div className="field-frame">
        {prefix && <span className="field-icon">{prefix}</span>}
        {props.select ? (
          <select {...input} onChange={props.onChange}>
            {props.children}
          </select>
        ) : props.multiline ? (
          <textarea {...input} rows={props.rows ?? 3} onChange={props.onChange} onKeyDown={onKeyDown} />
        ) : (
          <input
            {...input}
            type={props.type}
            data-empty={value === ''}
            onChange={props.onChange}
            onKeyDown={onKeyDown}
          />
        )}
        {suffix && <span className="field-icon">{suffix}</span>}
      </div>
      {helperText && (
        <div className="field-hint" id={id + '-hint'}>
          {helperText}
        </div>
      )}
    </div>
  );
}

export function DateField(props: Omit<Extract<TextFieldProps, { select?: false }>, 'type' | 'multiline'>) {
  return <TextField {...props} type="date" />;
}

type SearchFieldProps = Pick<ComponentProps<'input'>, 'value' | 'onChange' | 'autoFocus' | 'placeholder'> & {
  label: string;
  submitLabel?: string;
};

export function SearchField({ label, submitLabel, placeholder = label, ...props }: SearchFieldProps) {
  const focus = useInitialFocus(props.autoFocus);
  return (
    <div className="search-field">
      <Search size={18} aria-hidden />
      <input {...props} {...focus} type="search" aria-label={label} placeholder={placeholder} />
      {submitLabel && (
        <Button variant="primary" type="submit">
          {submitLabel}
        </Button>
      )}
    </div>
  );
}

type CheckProps = Omit<ComponentProps<'input'>, 'type' | 'size'>;
export function Checkbox({ compact, className = '', ...props }: CheckProps & { compact?: boolean }) {
  return (
    <input
      {...props}
      {...useInitialFocus(props.autoFocus)}
      type="checkbox"
      className={'check ' + className}
      data-compact={compact}
    />
  );
}
export function Switch({ className = '', ...props }: CheckProps) {
  return (
    <input
      {...props}
      {...useInitialFocus(props.autoFocus)}
      type="checkbox"
      role="switch"
      className={'switch ' + className}
    />
  );
}

export function SwitchField({
  label,
  description,
  className = '',
  ...props
}: Omit<CheckProps, 'id'> & { label: string; description: string }) {
  const id = useId();
  return (
    <div className={'switch-field ' + className}>
      <Switch {...props} id={id} aria-describedby={id + '-hint'} />
      <label htmlFor={id}>{label}</label>
      <span className="caption muted wrap-text" id={id + '-hint'}>
        {description}
      </span>
    </div>
  );
}

const Options = createContext<{
  name: string;
  value: string;
  onChange: ChangeEventHandler<HTMLInputElement>;
} | null>(null);
export function RadioGroup({
  value,
  onChange,
  children,
  ...props
}: {
  value: string;
  onChange: ChangeEventHandler<HTMLInputElement>;
  children: ReactNode;
  'aria-label'?: string;
}) {
  const name = useId();
  return (
    <Options.Provider value={{ name, value, onChange }}>
      <div role="radiogroup" {...props}>
        {children}
      </div>
    </Options.Provider>
  );
}

export function FormControlLabel({
  control,
  label,
  className = '',
}: {
  control: ReactNode;
  label: ReactNode;
  className?: string;
}) {
  return (
    <label className={'check-line ' + className}>
      {control}
      <span>{label}</span>
    </label>
  );
}

export function Radio({ value, label }: { value: string; label: ReactNode }) {
  const group = useContext(Options);
  if (!group) throw new Error('Radio requires a RadioGroup');
  return (
    <FormControlLabel
      label={label}
      control={
        <input
          type="radio"
          className="check"
          name={group.name}
          value={value}
          checked={group.value === value}
          onChange={group.onChange}
        />
      }
    />
  );
}
