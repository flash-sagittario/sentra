import { supabase } from "./supabase";

const API_URL = import.meta.env.VITE_API_URL;

// The request got no answer in time (timeoutMs) and was stopped.
export class RequestTimeoutError extends Error {}
// The request could not reach the server at all: it is down, or there is no connection.
export class ServerUnreachableError extends Error {}

interface ApiOptions extends RequestInit {
  /** stop waiting after this many milliseconds; no limit when left out */
  timeoutMs?: number;
}

export async function apiFetch(path: string, { timeoutMs, ...options }: ApiOptions = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  // One controller serves the timeout and any signal the caller passed in.
  const controller = new AbortController();
  const callerSignal = options.signal;
  callerSignal?.addEventListener("abort", () => controller.abort(), { once: true });
  let timedOut = false;
  const timer =
    timeoutMs === undefined
      ? undefined
      : window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs);

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch (err) {
    if (timedOut) throw new RequestTimeoutError("The request timed out");
    // Stopped by the caller on purpose: not a connection problem.
    if (callerSignal?.aborted) throw err;
    throw new ServerUnreachableError("Could not reach the server");
  } finally {
    window.clearTimeout(timer);
  }

  if (res.status === 401) {
    await supabase.auth.signOut();
  }
  return res;
}
