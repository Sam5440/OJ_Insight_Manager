import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export default function DrawerShell({ open, title, eyebrow, subtitle, onClose, children, className = '' }: {
  open: boolean;
  title: string;
  eyebrow: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab') return;
      const dialog = closeRef.current?.closest('[role="dialog"]');
      const nodes = dialog?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])');
      if (!nodes?.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', onKey); };
  }, [open, onClose]);
  if (!open) return null;
  return <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside className={`drawer${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="drawer-head"><div><small>{eyebrow}</small><h3>{title}</h3>{subtitle && <span className="drawer-sub">{subtitle}</span>}</div>
        <button ref={closeRef} type="button" className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
      </div>
      {children}
    </aside>
  </div>;
}
