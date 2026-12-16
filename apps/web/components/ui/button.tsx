import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { clsx } from 'clsx';
import type { ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';

const buttonVariants = cva('button', { variants: { variant: {
  default: 'button-default', outline: 'button-outline', ghost: 'button-ghost', icon: 'button-icon',
} }, defaultVariants: { variant: 'outline' } });

export function Button({ className, variant, asChild, ...props }: ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Component = asChild ? Slot : 'button';
  return <Component data-slot="button" className={twMerge(clsx(buttonVariants({ variant, className })))} {...props} />;
}
