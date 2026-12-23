import { type ReactNode } from 'react';
import { Sheet } from '@/components/ui';

/** Backwards-compatible wrapper backed by responsive Base UI Sheet (side on desktop, bottom on mobile). */
export default function DrawerShell({
  open,
  title,
  eyebrow,
  subtitle,
  onClose,
  children,
  className = '',
}: {
  open: boolean;
  title: string;
  eyebrow: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      eyebrow={eyebrow}
      title={title}
      subtitle={subtitle}
      className={className}
    >
      {children}
    </Sheet>
  );
}
