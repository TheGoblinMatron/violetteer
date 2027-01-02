import { IconButton } from '../design-system/index.ts';
import { FieldInput } from '../design-system/controls.ts';
import { useState, type ReactNode } from 'react';
import { VisibilityOutlined, VisibilityOffOutlined } from '../design-system/icons.ts';
import './AuthPage.css';

export function AuthLayout({
  artwork,
  children,
}: {
  artwork: 'login' | 'register' | 'forgot' | 'reset' | 'verified';
  children: ReactNode;
}) {
  return (
    <main className="auth-page page-medium">
      <img src={`/${artwork}-violets.webp`} width="1536" height="1024" alt="" />
      {children}
    </main>
  );
}

export function PasswordField({
  name = 'password',
  label = 'Password',
  newPassword = false,
  autoFocus,
  disabled,
  children,
}: {
  name?: string;
  label?: string;
  newPassword?: boolean;
  autoFocus?: boolean;
  disabled: boolean;
  children?: ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const hint = newPassword && name === 'password';
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <div className="auth-password">
        <FieldInput
          id={name}
          autoFocus={autoFocus}
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={newPassword ? 'new-password' : 'current-password'}
          minLength={newPassword ? 8 : undefined}
          aria-describedby={hint ? 'password-help' : undefined}
          required
          disabled={disabled}
        />
        <IconButton
          type="button"
          aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <VisibilityOffOutlined /> : <VisibilityOutlined />}
        </IconButton>
      </div>
      {hint && <small id="password-help">At least 8 characters</small>}
      {children}
    </div>
  );
}
