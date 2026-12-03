import type { ButtonHTMLAttributes, PropsWithChildren } from 'react';

type ButtonTone = 'primary' | 'secondary' | 'danger' | 'ghost';
type ButtonSize = 'default' | 'sm';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: ButtonTone;
  size?: ButtonSize;
}

export function Button({
  children,
  className = '',
  tone = 'primary',
  size = 'default',
  ...props
}: PropsWithChildren<ButtonProps>) {
  const sizeClass = size === 'sm' ? 'btn-sm' : '';
  return (
    <button
      className={`btn btn-${tone} ${sizeClass} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}
