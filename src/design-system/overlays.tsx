import { InDialog } from './focus.ts';
import { Dialog as Modal } from '@base-ui/react/dialog';
import { Menu as Dropdown } from '@base-ui/react/menu';
import { Popover as Panel } from '@base-ui/react/popover';
import { Tooltip as Hint } from '@base-ui/react/tooltip';
import { useRef, type ComponentProps, type ReactNode, type ReactElement } from 'react';

interface DialogProps extends ComponentProps<'div'> {
  open: boolean;
  onClose?: () => void;
  maxWidth?: 'xs' | 'sm' | 'md';
}
export function Dialog({ open, onClose, maxWidth = 'sm', className = '', ...props }: DialogProps) {
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Modal.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose?.();
      }}
    >
      <Modal.Portal>
        <Modal.Backdrop className="scrim" />
        <InDialog.Provider value>
          <Modal.Popup
            {...props}
            ref={popup}
            className={'dialog ' + className}
            data-width={maxWidth}
            initialFocus={() =>
              popup.current?.querySelector<HTMLElement>('[data-initial-focus]:enabled') ??
              (popup.current?.contains(document.activeElement) ? false : true)
            }
          />
        </InDialog.Provider>
      </Modal.Portal>
    </Modal.Root>
  );
}
export function DialogTitle({ className = '', ...props }: ComponentProps<'h2'>) {
  return <Modal.Title className={'dialog-title ' + className} {...props} />;
}
export function DialogContent({ className = '', ...props }: ComponentProps<'div'>) {
  return <div className={'dialog-content ' + className} {...props} />;
}
export function DialogActions({ className = '', ...props }: ComponentProps<'div'>) {
  return <div className={'dialog-actions ' + className} {...props} />;
}

// Anchor both header surfaces below the entire navigation, including its second row.
const navigation = () => document.querySelector<HTMLElement>('.site-nav');
type PopupProps = { trigger: ReactElement; children: ReactNode };
export function Menu({ trigger, children, header }: PopupProps & { header?: boolean }) {
  return (
    <Dropdown.Root>
      <Dropdown.Trigger render={trigger} />
      <Dropdown.Portal>
        <Dropdown.Positioner
          className="floating"
          anchor={header ? navigation : undefined}
          align="end"
          sideOffset={9}
          collisionPadding={12}
        >
          <Dropdown.Popup className="dropdown">{children}</Dropdown.Popup>
        </Dropdown.Positioner>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
export function MenuItem({ className = '', ...props }: ComponentProps<typeof Dropdown.Item>) {
  return <Dropdown.Item {...props} className={'menu-item ' + className} />;
}

export function Popover({ trigger, children, label }: PopupProps & { label: string }) {
  return (
    <Panel.Root modal>
      <Panel.Trigger render={trigger} />
      <Panel.Portal>
        <Panel.Positioner
          className="floating"
          anchor={navigation}
          align="end"
          sideOffset={9}
          collisionPadding={12}
        >
          <Panel.Popup aria-label={label} className="floating-panel">
            {children}
          </Panel.Popup>
        </Panel.Positioner>
      </Panel.Portal>
    </Panel.Root>
  );
}
export function Tooltip({
  title,
  children,
}: {
  title: string;
  children: ReactElement<{ 'aria-label'?: string }>;
}) {
  return (
    <Hint.Root>
      <Hint.Trigger render={children} aria-label={children.props['aria-label'] ?? title} />
      <Hint.Portal>
        <Hint.Positioner className="floating" sideOffset={6}>
          <Hint.Popup className="hint">{title}</Hint.Popup>
        </Hint.Positioner>
      </Hint.Portal>
    </Hint.Root>
  );
}
