"use client";

import { useState } from "react";

// A password box that looks like one: visible label, placeholder, a strong border and
// an eye toggle. Used on the login screen and anywhere the same field is needed.
export function PasswordField({
  name,
  label,
  placeholder,
  autoComplete = "current-password",
  defaultValue,
}: {
  name: string;
  label: string;
  placeholder: string;
  autoComplete?: string;
  defaultValue?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <label className="block text-sm font-bold">
      {label}
      <div className="relative mt-2">
        <input
          className="field field-password"
          name={name}
          type={shown ? "text" : "password"}
          placeholder={placeholder}
          autoComplete={autoComplete}
          defaultValue={defaultValue}
          required
        />
        <button
          type="button"
          onClick={() => setShown((v) => !v)}
          className="absolute inset-y-0 left-3 my-auto h-7 rounded-md px-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
          aria-label={shown ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
        >
          {shown ? "إخفاء" : "إظهار"}
        </button>
      </div>
    </label>
  );
}
