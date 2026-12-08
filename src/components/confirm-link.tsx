"use client";

import Link from "next/link";

/** A link that asks first, for actions that change the day's state. */
export function ConfirmLink({
  href,
  className,
  children,
  confirm,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
  confirm: string;
}) {
  return (
    <Link
      href={href}
      className={className}
      onClick={(event) => {
        if (!window.confirm(confirm)) event.preventDefault();
      }}
    >
      {children}
    </Link>
  );
}
