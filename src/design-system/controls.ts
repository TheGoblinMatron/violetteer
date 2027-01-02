import { useInitialFocus } from './focus.ts';
import { createElement, type ComponentProps } from 'react';

function control<Tag extends 'input' | 'select' | 'button'>(tag: Tag, base: string) {
  return function Control({ className = '', ...props }: ComponentProps<Tag>) {
    const focus = useInitialFocus(props.autoFocus);
    return createElement(tag, { ...props, ...focus, className: base + ' ' + className });
  };
}
export const FieldInput = control('input', 'field-input');
export const FieldSelect = control('select', 'field-input field-select');
export const ChoiceButton = control('button', 'field-input choice-button');
