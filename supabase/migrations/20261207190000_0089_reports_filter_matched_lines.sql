-- 0089: product type/style columns and the filtered financial report.
-- The invoice-level totals stay the cash he took; matched_* keys add what the
-- filtered products actually sold on the matching lines only.

alter table public.products add column if not exists product_type text;
alter table public.products add column if not exists style text;

create or replace function public.get_financial_report_filtered(
  p_from timestamptz,
  p_to timestamptz,
  p_category text default null,
  p_type text default null,
  p_style text default null
) returns jsonb
language plpgsql
stable
set search_path to 'public'
as $function$
declare
  v_cat text := nullif(btrim(coalesce(p_category, '')), '');
  v_type text := nullif(btrim(coalesce(p_type, '')), '');
  v_style text := nullif(btrim(coalesce(p_style, '')), '');
  v_filter_active boolean;
  v_sales_count bigint := 0;
  v_sales_total numeric := 0;
  v_paid_total numeric := 0;
  v_due_total numeric := 0;
  v_discount_total numeric := 0;
  v_cogs_total numeric := null;
  v_cogs_missing bigint := null;
  v_gross numeric := null;
  v_expenses numeric := null;
  v_net numeric := null;
  v_matched_lines bigint := 0;
  v_matched_total numeric := 0;
  v_matched_cogs numeric := null;
  v_matched_missing bigint := null;
  v_matched_gross numeric := null;
  v_admin boolean := public.is_admin();
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول';
  end if;
  if not v_admin and not public.has_permission('reports.read') then
    raise exception 'غير مصرح بعرض التقارير';
  end if;
  if p_from is null or p_to is null or p_to <= p_from then
    raise exception 'الفترة الزمنية للتقرير غير صحيحة';
  end if;

  v_filter_active := (v_cat is not null or v_type is not null or v_style is not null);

  -- Invoice level: the cash he actually took. Unchanged by this version.
  with matched as (
    select s.id
    from public.sales s
    where s.status = 'completed'
      and s.created_at >= p_from
      and s.created_at < p_to
      and (
        (v_cat is null and v_type is null and v_style is null)
        or exists (
          select 1
          from public.sale_items i
          join public.product_variants v on v.id = i.variant_id
          join public.products pr on pr.id = v.product_id
          where i.sale_id = s.id
            and (v_cat is null or pr.category = v_cat)
            and (v_type is null or pr.product_type = v_type)
            and (v_style is null or pr.style = v_style)
        )
      )
  )
  select count(*), coalesce(sum(s.total), 0), coalesce(sum(s.paid), 0),
         coalesce(sum(s.due), 0), coalesce(sum(s.discount_amount), 0)
  into v_sales_count, v_sales_total, v_paid_total, v_due_total, v_discount_total
  from public.sales s
  join matched m on m.id = s.id;

  -- Matching lines only: what the filtered products actually sold. Each sale's
  -- goods value (its total less shipping) is split across its lines by line
  -- value, so with no filter the matching total equals the invoice total and
  -- a mixed basket is not counted whole under two styles.
  with matched as (
    select s.id
    from public.sales s
    where s.status = 'completed'
      and s.created_at >= p_from
      and s.created_at < p_to
      and (
        (v_cat is null and v_type is null and v_style is null)
        or exists (
          select 1
          from public.sale_items i
          join public.product_variants v on v.id = i.variant_id
          join public.products pr on pr.id = v.product_id
          where i.sale_id = s.id
            and (v_cat is null or pr.category = v_cat)
            and (v_type is null or pr.product_type = v_type)
            and (v_style is null or pr.style = v_style)
        )
      )
  ),
  per_sale as (
    select s.id,
           coalesce(s.total, 0) - coalesce(s.shipping_amount, 0) as base_total,
           coalesce(sum(i.line_total - coalesce(i.discount_amount, 0)), 0) as all_line_net,
           coalesce(sum(
             case when (v_cat is null or pr.category = v_cat)
                   and (v_type is null or pr.product_type = v_type)
                   and (v_style is null or pr.style = v_style)
                  then i.line_total - coalesce(i.discount_amount, 0)
                  else 0 end), 0) as matched_line_net,
           count(*) filter (where (v_cat is null or pr.category = v_cat)
                   and (v_type is null or pr.product_type = v_type)
                   and (v_style is null or pr.style = v_style)) as matched_lines
    from public.sales s
    join matched m on m.id = s.id
    join public.sale_items i on i.sale_id = s.id
    join public.product_variants v on v.id = i.variant_id
    join public.products pr on pr.id = v.product_id
    group by s.id, s.total, s.shipping_amount
  )
  select coalesce(sum(matched_lines), 0),
         coalesce(sum(
           case when all_line_net > 0
                then base_total * matched_line_net / all_line_net
                else 0 end), 0)
  into v_matched_lines, v_matched_total
  from per_sale;

  if v_admin then
    with matched as (
      select s.id
      from public.sales s
      where s.status = 'completed'
        and s.created_at >= p_from
        and s.created_at < p_to
        and (
          (v_cat is null and v_type is null and v_style is null)
          or exists (
            select 1
            from public.sale_items i
            join public.product_variants v on v.id = i.variant_id
            join public.products pr on pr.id = v.product_id
            where i.sale_id = s.id
              and (v_cat is null or pr.category = v_cat)
              and (v_type is null or pr.product_type = v_type)
              and (v_style is null or pr.style = v_style)
          )
        )
    )
    select count(*) filter (where cost.sale_item_id is null),
           coalesce(sum(cost.unit_cost_snapshot * item.quantity)
             filter (where cost.sale_item_id is not null), 0)
    into v_cogs_missing, v_cogs_total
    from public.sales sale
    join matched m on m.id = sale.id
    join public.sale_items item on item.sale_id = sale.id
    left join public.sale_item_costs cost on cost.sale_item_id = item.id;

    with matched as (
      select s.id
      from public.sales s
      where s.status = 'completed'
        and s.created_at >= p_from
        and s.created_at < p_to
        and (
          (v_cat is null and v_type is null and v_style is null)
          or exists (
            select 1
            from public.sale_items i
            join public.product_variants v on v.id = i.variant_id
            join public.products pr on pr.id = v.product_id
            where i.sale_id = s.id
              and (v_cat is null or pr.category = v_cat)
              and (v_type is null or pr.product_type = v_type)
              and (v_style is null or pr.style = v_style)
          )
        )
    ),
    matching_lines as (
      select i.id as item_id, i.quantity
      from public.sales s
      join matched m on m.id = s.id
      join public.sale_items i on i.sale_id = s.id
      join public.product_variants v on v.id = i.variant_id
      join public.products pr on pr.id = v.product_id
      where (v_cat is null or pr.category = v_cat)
        and (v_type is null or pr.product_type = v_type)
        and (v_style is null or pr.style = v_style)
    )
    select count(*) filter (where cost.sale_item_id is null),
           coalesce(sum(cost.unit_cost_snapshot * matching_lines.quantity)
             filter (where cost.sale_item_id is not null), 0)
    into v_matched_missing, v_matched_cogs
    from matching_lines
    left join public.sale_item_costs cost on cost.sale_item_id = matching_lines.item_id;

    select coalesce(sum(expense.amount), 0)
    into v_expenses
    from public.expenses expense
    where expense.created_at >= p_from and expense.created_at < p_to;

    if v_cogs_missing = 0 then
      v_gross := v_sales_total - v_cogs_total;
      v_net := v_gross - v_expenses;
    else
      v_cogs_total := null;
    end if;

    if v_matched_missing = 0 then
      v_matched_gross := v_matched_total - v_matched_cogs;
    else
      v_matched_cogs := null;
    end if;
  end if;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'sales_count', v_sales_count,
    'sales_total', v_sales_total,
    'paid_total', v_paid_total,
    'due_total', v_due_total,
    'discount_total', v_discount_total,
    'is_admin', v_admin,
    'cogs_total', v_cogs_total,
    'cogs_complete', case when v_admin then v_cogs_missing = 0 else null end,
    'cost_snapshot_missing_items', v_cogs_missing,
    'gross_profit', v_gross,
    'expenses_total', v_expenses,
    'net_profit', v_net,
    'filter_category', v_cat,
    'filter_type', v_type,
    'filter_style', v_style,
    'filter_active', v_filter_active,
    'matched_items_count', v_matched_lines,
    'matched_total', v_matched_total,
    'matched_cogs_total', v_matched_cogs,
    'matched_cogs_complete', case when v_admin then v_matched_missing = 0 else null end,
    'matched_cost_snapshot_missing_items', v_matched_missing,
    'matched_gross_profit', v_matched_gross
  );
end;
$function$;
