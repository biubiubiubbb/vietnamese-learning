import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import Icon from './Icons';

/** 统一的轻量弹层：Esc 关闭、焦点回到触发按钮，不让说明文字占据主页面。 */
export default function Popover({ open, onClose, label, children, className = '' }: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLElement>('button, input, a, [tabindex="0"]')?.focus();
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeRef.current();
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const items = [...panelRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, a, [tabindex="0"]')];
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <>
      <button type="button" className="popover-scrim" aria-label="关闭" onClick={onClose} tabIndex={-1} />
      <div ref={panelRef} className={`popover-panel ${className}`} role="dialog" aria-label={label}>
        <button type="button" className="icon-btn popover-close" aria-label="关闭" onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
        {children}
      </div>
    </>,
    document.body,
  );
}
