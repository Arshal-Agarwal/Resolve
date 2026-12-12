import { useEffect, useState } from "react";
import { BackendApiError } from "@/services/backendApi";
export function useFeed<T>(load: (s: AbortSignal) => Promise<T>, seconds: number, paused = false) {
  const [tick, refresh] = useState(0);
  const [state, save] = useState<{ source: typeof load; data?: T; error?: string; busy: boolean }>({
    source: load,
    busy: true,
  });
  useEffect(() => {
    let active = true,
      timer: number,
      failures = 0;
    const controller = new AbortController();
    async function run() {
      save((old) => (old.source === load ? { ...old, busy: true } : { source: load, busy: true }));
      const timeout = AbortSignal.timeout(15000);
      try {
        const data = await load(AbortSignal.any([controller.signal, timeout]));
        if (!active) return;
        failures = 0;
        save({ source: load, data, busy: false });
      } catch (e) {
        if (!active) return;
        failures++;
        const denied = e instanceof BackendApiError && [401, 403].includes(e.status);
        save({
          source: load,
          busy: false,
          error: denied
            ? "Access denied. Check your session and permissions."
            : "Update failed. Check service availability and retry.",
        });
        if (denied) return;
      }
      if (seconds) timer = window.setTimeout(poll, seconds * 1000 * Math.min(4, 2 ** failures));
    }
    function poll() {
      if (document.hidden || paused) timer = window.setTimeout(poll, 5000);
      else void run();
    }
    if (!paused) void run();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [load, tick, seconds, paused]);
  return {
    ...(state.source === load ? state : { busy: true, data: undefined, error: undefined }),
    refresh: () => refresh((t) => t + 1),
  };
}
