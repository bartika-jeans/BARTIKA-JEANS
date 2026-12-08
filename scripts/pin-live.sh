#!/bin/bash
# Live rule pins. These are the rules that live in the database itself, in PL/pgSQL, where a unit
# test cannot reach them: the guards inside create_sale and process_sale_exchange, and the fact
# that the nightly backup actually ran.
#
# This is deliberately NOT part of scripts/gate.sh. The gate must stay offline and deterministic;
# a gate that can fail because a network call failed stops being a gate people trust. Run this
# before a release, and put its result in the release report.
#
#   bash scripts/pin-live.sh
#
# Exit codes: 0 every pin holds, 1 a pin failed, 2 no credentials to run it.
set -u

# The rules this pins were read out of the functions themselves, not assumed. One thing that is
# deliberately not pinned: a sale does not require an open cash shift. create_sale never touches
# the shift tables; the shift guards belong to the cash operations and to the exchange settlement.
# A pin for something the code never claimed would fail for the wrong reason.

REF=${SUPABASE_PROJECT_REF:-ltmjpqpuqaknnfjdgflp}
TOKEN=${SUPABASE_ACCESS_TOKEN:-}
if [ -z "$TOKEN" ]; then
  VAULT=/home/sandbox/.vault/supabase-access-token-newest-bartika-account-pat-7f5b8d/password
  if [ -f "$VAULT" ]; then TOKEN=$(cat "$VAULT"); fi
fi
if [ -z "$TOKEN" ]; then
  echo "pin-live: no Supabase access token in SUPABASE_ACCESS_TOKEN or the vault; nothing was checked."
  exit 2
fi

run_sql() {
  local sql="$1"
  python3 - "$TOKEN" "$REF" "$sql" <<'PY'
import json, sys, urllib.error, urllib.request
token, ref, sql = sys.argv[1], sys.argv[2], sys.argv[3]
request = urllib.request.Request(
    f"https://api.supabase.com/v1/projects/{ref}/database/query",
    data=json.dumps({"query": sql}).encode(),
    headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
)
try:
    print(urllib.request.urlopen(request, timeout=60).read().decode())
except urllib.error.HTTPError as error:
    sys.stderr.write(error.read().decode() + "\n")
    sys.exit(3)
PY
}

GUARDS_SQL=$(cat <<'SQL'
with f as (
  select p.proname, pg_get_functiondef(p.oid) as src
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
), want(name, fn, needle) as (
  values
    ('create_sale: refuses an inactive account', 'create_sale', 'الحساب غير مفعل'),
    ('create_sale: refuses an account without the selling permission', 'create_sale', 'لا يملك صلاحية البيع'),
    ('create_sale: refuses a discount outside 0..100', 'create_sale', 'نسبة الخصم يجب أن تكون بين 0 و100'),
    ('create_sale: refuses a payment that is not positive and known', 'create_sale', 'راجع وسيلة الدفع والمبلغ'),
    ('create_sale: refuses store credit on an invoice with no customer', 'create_sale', 'رصيد المتجر يحتاج عميلًا'),
    ('create_sale: refuses store credit beyond the balance', 'create_sale', 'رصيد العميل لا يكفي'),
    ('create_sale: refuses points on an invoice with no customer', 'create_sale', 'النقاط تحتاج عميلًا'),
    ('create_sale: refuses points beyond the customer balance', 'create_sale', 'نقاط العميل لا تكفي'),
    ('exchange: refuses without an open cash shift', 'process_sale_exchange', 'افتح وردية نقدية'),
    ('exchange: refuses store credit on an invoice with no customer', 'process_sale_exchange', 'الفاتورة الأصلية بدون عميل'),
    ('exchange: refuses a voluntary return after its window', 'process_sale_exchange', 'انتهت مدة الاستبدال الطوعي'),
    ('exchange: refuses another seller''s invoice', 'process_sale_exchange', 'لا يمكنك استبدال فاتورة بائع آخر'),
    ('exchange: refuses a return quantity above what is left', 'process_sale_exchange', 'كمية المرتجع أكبر من الكمية المتبقية'),
    ('layaway: refuses a payment above what is left', 'guard_layaway_payment', 'الدفعة أكبر من الباقي'),
    ('layaway: refuses a payment on a closed order', 'guard_layaway_payment', 'الطلب مقفول')
)
select want.name as pin,
       exists (select 1 from f where f.proname = want.fn) as fn_present,
       coalesce((select position(want.needle in f.src) > 0 from f where f.proname = want.fn), false) as guard_present
from want
order by want.name;
SQL
)

BACKUP_SQL=$(cat <<'SQL'
select 'nightly backup produced a file in the last 26 hours' as pin,
       exists (
         select 1 from backup_runs
         where source = 'cron' and ok = true and bytes > 0 and started_at > now() - interval '26 hours'
       ) as guard_present;
SQL
)

echo "== database rules"
guards=$(run_sql "$GUARDS_SQL") || { echo "pin-live: the database did not answer; nothing was checked."; exit 2; }
echo "$guards" | python3 -c '
import json, sys
rows = json.load(sys.stdin)
bad = 0
for row in rows:
    ok = row["fn_present"] and row["guard_present"]
    if not ok:
        bad += 1
    print(("   HOLD  " if ok else "   FAIL  ") + row["pin"])
print(f"   {len(rows) - bad} of {len(rows)} database rule pins hold")
sys.exit(1 if bad else 0)
'
guard_status=$?

echo "== backup table list"
# A table name in EXPORT_TABLES that the database does not have would fail the nightly backup at
# its read stage, and the shop would only find out the next morning. This checks every name.
TABLES=$(awk '/export const EXPORT_TABLES = \[/{inside=1;next} inside && /^\]/{exit} inside' src/lib/backup.ts | grep -E '^[[:space:]]*"[a-z_]+",?[[:space:]]*$' | tr -d ' ",' | sort -u)
if [ -z "$TABLES" ]; then
  echo "   FAIL  could not read EXPORT_TABLES from src/lib/backup.ts"
  exit 1
fi
LIST=$(echo "$TABLES" | sed "s/.*/'&'/" | paste -sd, -)
TABLES_SQL="select t as pin, exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = t) as guard_present from unnest(array[$LIST]) as t order by t;"
tables=$(run_sql "$TABLES_SQL") || { echo "pin-live: the database did not answer; nothing was checked."; exit 2; }
echo "$tables" | python3 -c '
import json, sys
rows = json.load(sys.stdin)
missing = [r["pin"] for r in rows if not r["guard_present"]]
for name in missing:
    print("   FAIL  backup table missing from the database: " + name)
print(f"   {len(rows) - len(missing)} of {len(rows)} backup tables exist")
sys.exit(1 if missing else 0)
'
tables_status=$?

echo "== nightly backup"
backup=$(run_sql "$BACKUP_SQL") || { echo "pin-live: the database did not answer; nothing was checked."; exit 2; }
echo "$backup" | python3 -c '
import json, sys
row = json.load(sys.stdin)[0]
print(("   HOLD  " if row["guard_present"] else "   FAIL  ") + row["pin"])
sys.exit(0 if row["guard_present"] else 1)
'
backup_status=$?

if [ "$guard_status" -ne 0 ] || [ "$tables_status" -ne 0 ] || [ "$backup_status" -ne 0 ]; then
  echo "LIVE PINS FAILED"
  exit 1
fi
echo "LIVE PINS HELD"
