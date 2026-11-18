import { useEffect, useState } from "react";

const PREFIX = "airesumehub:filters:";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    // Only reuse a stored value with the same shape as the default.
    if (typeof parsed !== typeof fallback || Array.isArray(parsed) !== Array.isArray(fallback)) {
      return fallback;
    }
    if (parsed && typeof parsed === "object" && fallback && typeof fallback === "object") {
      return { ...fallback, ...(parsed as object) };
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}

/** useState that remembers its value in this browser (for filters and view choices). */
export function usePersistentState<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => read(key, fallback));
  useEffect(() => {
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // Storage can be unavailable (private mode, blocked site data); filters just reset.
    }
  }, [key, value]);
  return [value, setValue] as const;
}
