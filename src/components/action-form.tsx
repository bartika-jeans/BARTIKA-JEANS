"use client";

import { useActionState } from "react";
import type { ReactNode } from "react";
import { initialActionState, type ActionState } from "@/lib/action-result";

type Props = {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
  successMessage?: string;
};

/**
 * A form whose server action returns an ActionState. The message the action
 * returns is shown under the form instead of taking the whole page down.
 */
export function ActionForm({ action, children, className, successMessage }: Props) {
  const [state, formAction, pending] = useActionState(action, initialActionState);
  return (
    <form action={formAction} className={className}>
      {children}
      {state.message ? (
        <p
          role="alert"
          className={
            "mt-2 w-full rounded-xl px-3 py-2 text-xs font-bold " +
            (state.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-800")
          }
        >
          {state.message}
        </p>
      ) : state.ok && state.ts > 0 && successMessage ? (
        <p role="status" className="mt-2 w-full rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">
          {successMessage}
        </p>
      ) : null}
      {pending ? <p className="mt-2 w-full text-xs text-emerald-800">جارٍ التنفيذ…</p> : null}
    </form>
  );
}
