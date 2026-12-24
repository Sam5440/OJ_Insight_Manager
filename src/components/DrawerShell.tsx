import { type ReactNode } from 'react';
import { Sheet } from '@/components/ui';

/** Backwards-compatible wrapper backed by responsive Base UI Sheet (side on desktop, bottom on mobile). */
export default function DrawerShell({
  open,
  title,
  eyebrow,
  subtitle,
  aboveModal = false,
  onClose,
  children,
  className = '',
}: {
  open: boolean;
  title: string;
  eyebrow: string;
  subtitle?: string;
  aboveModal?: boolean;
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
      aboveModal={aboveModal}
      className={className}
    >
      {children}
    </Sheet>
  );
}
