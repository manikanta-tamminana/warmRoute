import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

type Kind = 'success' | 'error' | 'info';
interface T { id: number; kind: Kind; text: string }
const Ctx = createContext<(kind: Kind, text: string) => void>(() => {});
export const useToast = () => useContext(Ctx);

const styles: Record<Kind, { box: string; icon: IconName; tone: string }> = {
  success: { box: 'border-emerald-700 bg-emerald-50 text-emerald-900', icon: 'check', tone: 'text-emerald-700' },
  error: { box: 'border-red-700 bg-red-50 text-red-900', icon: 'alert', tone: 'text-red-700' },
  info: { box: 'border-frost-500 bg-ice-100 text-frost-900', icon: 'info', tone: 'text-frost-600' },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<T[]>([]);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback((kind: Kind, text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => dismiss(id), kind === 'error' ? 8000 : 4500);
  }, [dismiss]);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex animate-slide items-start gap-3 rounded-xl border-l-4 px-4 py-3 text-sm shadow-lift ${styles[t.kind].box}`}>
            <Icon name={styles[t.kind].icon} className={`mt-0.5 h-4 w-4 ${styles[t.kind].tone}`} />
            <p className="min-w-0 flex-1 break-words">{t.text}</p>
            <button type="button" aria-label="Dismiss notification" className="rounded p-0.5 hover:bg-black/5" onClick={() => dismiss(t.id)}>
              <Icon name="close" className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
