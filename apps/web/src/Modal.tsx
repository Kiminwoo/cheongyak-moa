import React, { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export function Modal({
  children,
  onClose,
  label,
  variant = 'center',
}: {
  children: ReactNode;
  onClose: () => void;
  label: string;
  /** sheet: 휴대폰은 아래에서, 태블릿·PC는 오른쪽에서 열려 목록을 옆에 둡니다. */
  variant?: 'center' | 'sheet';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current,
      previous = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={variant === 'sheet' ? 'app-dialog app-dialog--sheet' : 'app-dialog'}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dialog-inner">{children}</div>
    </dialog>
  );
}
