/**
 * One page header for every admin screen: title on the right, one action on the left,
 * a quiet rule under it. Same size, same spacing, same colour everywhere.
 */
export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-[var(--bartika-line)] pb-4">
      <div>
        <h2 className="text-2xl font-black tracking-tight text-emerald-950">{title}</h2>
        {subtitle ? <p className="muted mt-1 text-sm">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex items-center gap-2">{action}</div> : null}
    </header>
  );
}
