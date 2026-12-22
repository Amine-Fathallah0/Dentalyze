import { useEffect, useState } from 'react';

/** The current time, refreshed every half minute, so a visit stops being "next" once it starts. */
export const useNow = (): Date => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
};
