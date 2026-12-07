"use client";

import { useEffect, useRef } from "react";

/**
 * A fresh idempotency key for one form submission, filled in the browser after mount.
 * Generating the key during the render (server and client each ran randomUUID) made the
 * two markups differ and broke hydration on the screen that used it.
 */
export function IdempotencyKeyField() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.value = crypto.randomUUID();
  }, []);
  return <input ref={ref} type="hidden" name="idempotency_key" defaultValue="" />;
}
