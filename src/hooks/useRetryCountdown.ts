import { useEffect, useState } from 'react';

export function useRetryCountdown() {
  const [deadline, setDeadline] = useState(0);
  const [seconds, setSeconds] = useState(0);

  function start(delay: number) {
    const duration = Math.max(1000, delay);
    setDeadline(Date.now() + duration);
    setSeconds(Math.ceil(duration / 1000));
  }

  useEffect(() => {
    if (!deadline) return;
    // Recompute from the deadline so background tabs don't extend the wait.
    function tick() {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining) setDeadline(0);
    }
    const interval = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [deadline]);

  return { seconds, start };
}
