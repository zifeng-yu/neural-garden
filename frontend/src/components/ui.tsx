import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X, ArrowRight, Leaf, AlertCircle } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Source } from '../types';
import type { GraphReturn } from '../graph-types';
export function Status({
  children,
  error = false,
  action,
}: {
  children: ReactNode;
  error?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className={`status ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}>
      <AlertCircle size={18} />
      <div>
        {children}
        {action && <div className="status-action">{action}</div>}
      </div>
    </div>
  );
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <Leaf size={32} strokeWidth={1.3} />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
let modalLocks = 0;
let originalOverflow = '';

export function Drawer({
  title,
  children,
  onClose,
  className = '',
  desktop = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
  desktop?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [wide, setWide] = useState(
    () => desktop && window.matchMedia('(min-width:1440px)').matches,
  );
  useEffect(() => {
    const media = window.matchMedia('(min-width:1440px)');
    const update = () => setWide(desktop && media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [desktop]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const element = ref.current!;
    const get = () =>
      Array.from(
        element.querySelectorAll<HTMLElement>(
          'button:not([disabled]),a[href],input,textarea,select,[tabindex="0"]',
        ),
      );
    get()[0]?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close.current();
      }
      if (!wide && e.key === 'Tab') {
        const nodes = get();
        const first = nodes[0],
          last = nodes.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    element.addEventListener('keydown', key);
    if (!wide) {
      if (modalLocks++ === 0) originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    return () => {
      element.removeEventListener('keydown', key);
      if (!wide && --modalLocks === 0) document.body.style.overflow = originalOverflow;
      previous?.focus({ preventScroll: true });
    };
  }, [wide]);
  return (
    <div
      className={`drawer-backdrop ${className} ${wide ? 'desktop-panel' : ''}`}
      onClick={wide ? undefined : onClose}
    >
      <section
        ref={ref}
        className="drawer"
        role={wide ? 'complementary' : 'dialog'}
        aria-modal={wide ? undefined : true}
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>{title}</h2>
          <button className="icon-button" aria-label={`关闭${title}`} onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
export function OpenSource({
  source,
  children = '打开原文',
  className = 'text-button',
  showArrow = true,
  graphContext,
}: {
  source: Source;
  children?: ReactNode;
  className?: string;
  showArrow?: boolean;
  graphContext?: GraphReturn;
}) {
  const nav = useNavigate(),
    location = useLocation();
  return (
    <button
      className={className}
      onClick={() =>
        nav(`/documents/${source.documentId}`, {
          state: {
            source,
            showSource: location.search.includes('mode=ask'),
            from: location.pathname + location.search,
            ...((graphContext ?? location.state?.graphReturn)
              ? { graphReturn: graphContext ?? location.state?.graphReturn }
              : {}),
          },
        })
      }
    >
      {children}
      {showArrow && <ArrowRight size={15} />}
    </button>
  );
}
export function Pagination({
  page,
  total,
  onChange,
  unit,
  pageSize = 20,
}: {
  page: number;
  total: number;
  onChange: (n: number) => void;
  unit?: string;
  pageSize?: number;
}) {
  const count = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pagination">
      <span>
        共 {total} {unit ?? (location.pathname.startsWith('/notes') ? '条笔记' : '篇文档')}
      </span>
      <div>
        <button disabled={page <= 1} onClick={() => onChange(page - 1)}>
          上一页
        </button>
        <span>
          {page} / {count}
        </span>
        <button disabled={page >= count} onClick={() => onChange(page + 1)}>
          下一页
        </button>
      </div>
    </div>
  );
}
export function date(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}
export const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
