import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client.ts";

/** GET `path` on mount; `reload()` refetches. */
export function useApi<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState("");
  const reload = useCallback(
    () => api<T>(path).then((d) => { setData(d); setErr(""); }).catch((e: Error) => setErr(e.message)),
    [path],
  );
  useEffect(() => { reload(); }, [reload]);
  return { data, err, setErr, reload };
}
