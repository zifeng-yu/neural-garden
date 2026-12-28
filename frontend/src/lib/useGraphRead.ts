import { useEffect, useRef, useState } from 'react';
// Every read owns cancellation, a 10s hint and a 30s deadline; stale responses cannot publish.
export function useGraphRead<T>(
  load: (signal: AbortSignal) => Promise<T>,
  key: string,
  enabled = true,
) {
  const current = useRef(load);
  current.current = load;
  const [retry, setRetry] = useState(0),
    [state, setState] = useState<{ data?: T; loading: boolean; slow: boolean; error: string }>({
      loading: enabled,
      slow: false,
      error: '',
    });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!enabled) {
      setState({ loading: false, slow: false, error: '' });
      return;
    }
    let active = true;
    const controller = new AbortController();
    abort.current = controller;
    setState({ loading: true, slow: false, error: '' });
    const slow = setTimeout(() => {
      if (active) setState((s) => ({ ...s, slow: true }));
    }, 10000);
    const deadline = setTimeout(() => {
      if (active) {
        active = false;
        controller.abort();
        setState({ loading: false, slow: false, error: '等待已超过 30 秒，请重试。' });
      }
    }, 30000);
    current
      .current(controller.signal)
      .then((data) => {
        if (active) setState({ data, loading: false, slow: false, error: '' });
      })
      .catch((error) => {
        if (active)
          setState({
            loading: false,
            slow: false,
            error: error.name === 'AbortError' ? '已停止等待，可重新加载。' : error.message,
          });
      })
      .finally(() => {
        clearTimeout(slow);
        clearTimeout(deadline);
      });
    return () => {
      active = false;
      controller.abort();
      clearTimeout(slow);
      clearTimeout(deadline);
    };
  }, [key, retry, enabled]);
  return { ...state, retry: () => setRetry((n) => n + 1), stop: () => abort.current?.abort() };
}
