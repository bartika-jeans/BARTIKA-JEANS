import { hasPermission, requireUser } from "@/lib/auth";
import { cairoDate, cairoDateTime } from "@/lib/cairo-time";
import { money } from "@/lib/money";
import { Shell } from "@/components/shell";
import { PageHeader } from "@/components/page-header";
import { openCashSession, closeCashSession, addExpense } from "@/app/actions";
import { ActionForm } from "@/components/action-form";

export default async function Cash() {
  const { supabase, user, profile } = await requireUser();
  const isAdmin = profile.role === "admin";
  const canReadExpenses = await hasPermission(
    supabase,
    profile.role,
    "expenses.read",
  );

  const [{ data: sessions, error: sessionsError }, { data: expenses, error: expensesError }] =
    await Promise.all([
      supabase
        .from("cash_sessions")
        .select("id,seller_id,opening_cash,expected_cash,counted_cash,variance,status,opened_at,closed_at")
        .order("opened_at", { ascending: false })
        .limit(30),
      canReadExpenses
        ? supabase
            .from("expenses")
            .select("id,category,description,amount,payment_method,cash_session_id,created_at")
            .order("created_at", { ascending: false })
            .limit(50)
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (sessionsError || expensesError) {
    throw new Error(sessionsError?.message || expensesError?.message);
  }

  const sellerIds = Array.from(new Set((sessions || []).map((session) => session.seller_id)));
  const { data: sellers } = sellerIds.length
    ? await supabase.from("profiles").select("id,full_name").in("id", sellerIds)
    : { data: [] as { id: string; full_name: string | null }[] };
  const sellerName = (id: string) =>
    sellers?.find((seller) => seller.id === id)?.full_name?.trim() || id.slice(0, 8);

  // An open shift has no stored expected_cash yet, and showing ٠٫٠٠ next to real money in the
  // drawer is how a cashier miscounts. Read the same figure the close will write, before counting.
  const liveExpected = new Map<string, number>();
  await Promise.all(
    (sessions || [])
      .filter((session) => session.status === "open")
      .map(async (session) => {
        const { data } = await supabase.rpc("cash_session_expected", { p_session_id: session.id });
        const expected = (data as { expected?: number } | null)?.expected;
        if (typeof expected === "number") liveExpected.set(session.id, expected);
      }),
  );
  const expectedFor = (session: { id: string; status: string; expected_cash: number | string | null }) => {
    if (session.status === "open") return liveExpected.get(session.id) ?? null;
    return session.expected_cash === null ? null : Number(session.expected_cash);
  };

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <PageHeader title="الخزينة والورديات" subtitle="فتح وردية، عدّ الدرج، وإغلاق اليوم" />

      <ActionForm action={openCashSession} className="panel mb-5 flex flex-wrap items-end gap-3 p-5">
        <label className="min-w-52 flex-1 text-sm">
          رصيد بداية الوردية
          <input
            className="field mt-1"
            name="opening_cash"
            type="number"
            min="0"
            step="0.01"
            defaultValue="0"
          />
        </label>
        <button className="btn btn-primary">فتح وردية جديدة</button>
      </ActionForm>

      <div className="panel table-wrap p-4">
        <h3 className="mb-3 font-black">الورديات</h3>
        <table>
          <thead>
            <tr>
              <th>البداية</th>
              <th>رصيد البداية</th>
              <th>المتوقع</th>
              <th>الفعلي</th>
              <th>الفرق</th>
              <th>الحالة</th>
              <th>إغلاق</th>
            </tr>
          </thead>
          <tbody>
            {(sessions || []).map((session) => (
              <tr key={session.id}>
                <td>{cairoDateTime(session.opened_at)}</td>
                <td>{money(Number(session.opening_cash))}</td>
                <td>
                  {(() => {
                    const expected = expectedFor(session);
                    return money(expected === null ? "—" : expected);
                  })()}
                </td>
                <td>{money(session.counted_cash === null ? "—" : Number(session.counted_cash))}</td>
                <td>{money(session.variance === null ? "—" : Number(session.variance))}</td>
                <td>{session.status === "open" ? "مفتوحة" : "مغلقة"}</td>
                <td>
                  {session.status === "open" && (session.seller_id === user.id || isAdmin) ? (
                    <ActionForm
                      action={closeCashSession}
                      className="flex gap-2"
                      confirm={`إغلاق وردية ${sellerName(session.seller_id)} المفتوحة ${cairoDateTime(session.opened_at)}؟`}
                    >
                      <input type="hidden" name="session_id" value={session.id} />
                      <input
                        className="field w-28"
                        name="counted_cash"
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="النقد الفعلي"
                        required
                      />
                      <button className="btn btn-gold">إغلاق</button>
                    </ActionForm>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!isAdmin && (
          <p className="muted mt-3 text-xs">
            يمكنك فتح وإغلاق ورديتك فقط. عرض ورديات بقية الموظفين يحتاج صلاحية cash.read_all.
          </p>
        )}
      </div>

      {isAdmin && (
        <ActionForm action={addExpense} className="panel my-5 grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
          <h3 className="font-black sm:col-span-2 xl:col-span-4">تسجيل مصروف</h3>
          <input className="field" name="category" placeholder="التصنيف" required />
          <input className="field" name="description" placeholder="وصف المصروف" required />
          <input className="field" name="amount" type="number" min="0.01" step="0.01" placeholder="القيمة" required />
          <select className="field" name="method">
            <option value="cash">كاش</option>
            <option value="instapay">InstaPay</option>
            <option value="visa">فيزا</option>
          </select>
          <select className="field" name="cash_session_id" defaultValue="">
            <option value="">مصروف عام من خزينة المحل</option>
            {(sessions || [])
              .filter((session) => session.status === "open")
              .map((session) => (
                <option key={session.id} value={session.id}>
                  وردية الموظف · {session.seller_id.slice(0, 8)}
                </option>
              ))}
          </select>
          <p className="muted text-xs sm:col-span-2 xl:col-span-4">
            المصروف العام لا يُخصم من درج أي بائع. اربط المصروف النقدي بورديّة محددة فقط عندما يكون المبلغ خارجًا من درجها.
          </p>
          <button className="btn btn-primary">حفظ المصروف</button>
        </ActionForm>
      )}

      {canReadExpenses && (
        <div className="panel table-wrap p-4">
          <h3 className="mb-3 font-black">المصروفات</h3>
          <table>
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>التصنيف</th>
                <th>الوصف</th>
                <th>القيمة</th>
                <th>الدفع</th>
                <th>مصدر النقدية</th>
              </tr>
            </thead>
            <tbody>
              {(expenses || []).map((expense) => (
                <tr key={expense.id}>
                  <td>{cairoDate(expense.created_at)}</td>
                  <td>{expense.category}</td>
                  <td>{expense.description}</td>
                  <td>{money(Number(expense.amount))}</td>
                  <td>{expense.payment_method}</td>
                  <td>
                    {expense.cash_session_id
                      ? `وردية · ${expense.cash_session_id.slice(0, 8)}`
                      : "خزينة المحل"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}
