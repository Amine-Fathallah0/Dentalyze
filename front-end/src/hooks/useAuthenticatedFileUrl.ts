import { useEffect, useState } from 'react';
import api from '../lib/api';

interface AuthenticatedFileUrlState {
  objectUrl: string | null;
  loading: boolean;
  error: boolean;
}

const IDLE: AuthenticatedFileUrlState = { objectUrl: null, loading: false, error: false };
const LOADING: AuthenticatedFileUrlState = { objectUrl: null, loading: true, error: false };

/**
 * Fetches a private file (e.g. a CT scan) through the authenticated axios
 * client and exposes it as a `blob:` object URL safe to drop into <img src>.
 *
 * Why this exists: a plain <img src="..."> request never carries the JWT
 * Authorization header, so it can't reach an authenticated endpoint. Fetching
 * with axios + responseType:'blob' lets the request interceptor attach the
 * token; the resulting blob is wrapped in a temporary object URL.
 */
export function useAuthenticatedFileUrl(src: string | null | undefined): AuthenticatedFileUrlState {
  const [state, setState] = useState<AuthenticatedFileUrlState>(src ? LOADING : IDLE);
  const [prevSrc, setPrevSrc] = useState(src);

  // Reset during render when src changes (React's pattern for adjusting state to a new prop),
  // so callers never see the previous file's URL, which the effect cleanup has revoked.
  if (src !== prevSrc) {
    setPrevSrc(src);
    setState(src ? LOADING : IDLE);
  }

  useEffect(() => {
    if (!src) return;

    let cancelled = false;
    let createdUrl: string | null = null;

    api
      .get<Blob>(src, { responseType: 'blob' })
      .then((response) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(response.data);
        setState({ objectUrl: createdUrl, loading: false, error: false });
      })
      .catch(() => {
        if (cancelled) return;
        setState({ objectUrl: null, loading: false, error: true });
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src]);

  return state;
}
