/**
 * The result of a server action that a person triggered.
 *
 * A business rule failing (shift already open, stock too low, discount above the
 * allowed limit) is normal operation: the action returns `{ ok: false, message }`
 * and the screen shows that message next to the control. Throwing is reserved for
 * a real bug, which the error boundary catches.
 */
export type ActionState = { ok: boolean; message?: string; ts: number };

export const initialActionState: ActionState = { ok: true, ts: 0 };

export const actionOk = (): ActionState => ({ ok: true, ts: Date.now() });

export const actionFail = (message: string): ActionState => ({ ok: false, message, ts: Date.now() });

export function actionError(e: unknown, fallback = "تعذّر تنفيذ العملية. جرّب تاني."): ActionState {
  const message = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return actionFail(message || fallback);
}

/** Turns a Supabase/Postgres error into a message a person can act on. */
export function dbMessage(e: { message?: string } | null | undefined, fallback?: string): string {
  const message = e?.message || "";
  return message || fallback || "تعذّر تنفيذ العملية. جرّب تاني.";
}
