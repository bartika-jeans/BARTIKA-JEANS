-- Storefront availability per variant: the admin decides what a size shows, customers never see quantities.
alter table public.product_variants
  add column if not exists availability text not null default 'available';

alter table public.product_variants
  drop constraint if exists product_variants_availability_check;

alter table public.product_variants
  add constraint product_variants_availability_check
  check (availability in ('available', 'storage', 'out'));

-- Public catalog: returns a status per variant instead of a quantity.
drop function if exists public.get_public_catalog();

create function public.get_public_catalog()
 returns table(product_id uuid, product_sku text, product_name text, product_name_en text, category text, sale_price numeric, image_url text, variant_id uuid, size text, color text, availability text)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform public.expire_stale_online_orders();
  return query
  with base as (
    select
      p.id as product_id, p.sku as product_sku, p.name as product_name, p.name_en as product_name_en,
      p.category, p.sale_price, p.image_url, p.created_at,
      v.id as variant_id, v.size, v.color,
      case
        when v.availability = 'out' then 'out'
        when v.availability = 'storage' then 'storage'
        when greatest(0, coalesce(i.quantity,0) - coalesce(i.reserved_quantity,0)) > 0 then 'available'
        else 'out'
      end as status
    from public.products p
    join public.product_variants v on v.product_id = p.id
    left join public.inventory i on i.variant_id = v.id
    where p.is_active = true
  )
  select b.product_id, b.product_sku, b.product_name, b.product_name_en, b.category, b.sale_price, b.image_url,
         b.variant_id, b.size, b.color, b.status
  from base b
  where b.status <> 'out'
     or exists (select 1 from base b2 where b2.product_id = b.product_id and b2.status <> 'out')
  order by b.created_at desc, b.product_name, b.size, b.color;
end;
$function$;

-- Storage variants stay orderable even when the shelf is empty: the order reserves what exists and the rest is
-- produced/collected later, which is exactly the "available on request" case.
CREATE OR REPLACE FUNCTION public.create_online_order(p_customer_name text, p_customer_phone text, p_delivery_method text, p_delivery_address text, p_customer_notes text, p_items jsonb, p_idempotency_key uuid, p_shipping_zone_id uuid, p_payment_preference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order_id uuid;
  v_order_number bigint;
  v_subtotal numeric(12,2) := 0;
  v_shipping_amount numeric(12,2) := 0;
  v_total numeric(12,2) := 0;
  v_item record;
  v_product record;
  v_quantity integer;
  v_available integer;
  v_line_total numeric(12,2);
  v_phone text := regexp_replace(trim(coalesce(p_customer_phone,'')), '[^0-9+]', '', 'g');
  v_recent_orders integer := 0;
  v_zone_id uuid;
  v_zone_name text;
  v_zone_fee numeric(12,2);
  v_free_threshold numeric(12,2);
  v_company_id uuid;
  v_company_name text;
begin
  if p_idempotency_key is null then
    raise exception 'معرّف الطلب غير صالح';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 1));

  select id, order_number
    into v_order_id, v_order_number
  from public.online_orders
  where idempotency_key = p_idempotency_key;

  if v_order_id is not null then
    return jsonb_build_object(
      'id', v_order_id,
      'order_number', v_order_number,
      'duplicate', true
    );
  end if;

  if length(trim(coalesce(p_customer_name,''))) not between 2 and 160 then
    raise exception 'أدخل اسمًا صحيحًا';
  end if;
  if length(v_phone) not between 8 and 16 then
    raise exception 'أدخل رقم هاتف صحيحًا';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_phone, 0));
  perform public.expire_stale_online_orders();

  select id, order_number
    into v_order_id, v_order_number
  from public.online_orders
  where idempotency_key = p_idempotency_key;

  if v_order_id is not null then
    return jsonb_build_object(
      'id', v_order_id,
      'order_number', v_order_number,
      'duplicate', true
    );
  end if;

  select count(*)::integer
    into v_recent_orders
  from public.online_orders
  where regexp_replace(customer_phone, '[^0-9+]', '', 'g') = v_phone
    and created_at > now() - interval '1 hour';

  if v_recent_orders >= 3 then
    raise exception 'تم استلام عدة طلبات من هذا الرقم مؤخرًا. حاول مرة أخرى لاحقًا أو تواصل مع المتجر.';
  end if;

  if p_delivery_method is null or p_delivery_method not in ('delivery','pickup') then
    raise exception 'طريقة الاستلام غير صحيحة';
  end if;
  if p_payment_preference is null or p_payment_preference not in ('cod','instapay','visa','pickup_cash') then
    raise exception 'طريقة الدفع المختارة غير صحيحة';
  end if;
  if p_delivery_method = 'delivery' then
    if length(trim(coalesce(p_delivery_address,''))) < 5 then
      raise exception 'عنوان التوصيل مطلوب';
    end if;
    if p_shipping_zone_id is null then
      raise exception 'اختر منطقة التوصيل أولًا';
    end if;
    if p_payment_preference = 'pickup_cash' then
      raise exception 'الدفع النقدي عند الاستلام من الفرع غير متاح لطلبات التوصيل';
    end if;

    select
      z.id as zone_id,
      z.name as zone_name,
      z.fee,
      z.free_shipping_threshold,
      c.id as company_id,
      c.name as company_name
    into v_zone_id, v_zone_name, v_zone_fee, v_free_threshold, v_company_id, v_company_name
    from public.shipping_zones as z
    join public.shipping_companies as c on c.id = z.company_id
    where z.id = p_shipping_zone_id
      and z.is_active = true
      and c.is_active = true
    for share of z,c;

    if not found then
      raise exception 'منطقة التوصيل غير متاحة حاليًا؛ اختر منطقة أخرى';
    end if;
  else
    if p_shipping_zone_id is not null then
      raise exception 'لا تختار شركة شحن عند الاستلام من الفرع';
    end if;
    if p_payment_preference = 'cod' then
      raise exception 'اختر الدفع النقدي عند الاستلام من الفرع';
    end if;
    if p_payment_preference not in ('pickup_cash','instapay','visa') then
      raise exception 'طريقة الدفع لا تتوافق مع الاستلام من الفرع';
    end if;
  end if;

  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'الطلب يجب أن يحتوي من 1 إلى 20 صنفًا';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) as entry(value)
    where jsonb_typeof(entry.value) is distinct from 'object'
       or nullif(entry.value->>'variant_id','') is null
       or coalesce(entry.value->>'quantity','') !~ '^[0-9]+$'
  ) then
    raise exception 'بيانات الأصناف والكميات غير صحيحة';
  end if;

  for v_item in
    select
      (entry.value->>'variant_id')::uuid as variant_id,
      sum((entry.value->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry(value)
    group by (entry.value->>'variant_id')::uuid
    order by (entry.value->>'variant_id')::uuid
  loop
    if v_item.quantity <= 0 or v_item.quantity > 10 then
      raise exception 'الحد الأقصى للكمية من المقاس/اللون الواحد في الطلب هو 10';
    end if;

    perform 1
    from public.inventory
    where variant_id = v_item.variant_id
    for update;

    if not found then
      raise exception 'أحد الأصناف غير متاح حاليًا';
    end if;
  end loop;

  for v_item in
    select
      (entry.value->>'variant_id')::uuid as variant_id,
      sum((entry.value->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry(value)
    group by (entry.value->>'variant_id')::uuid
    order by (entry.value->>'variant_id')::uuid
  loop
    select quantity - coalesce(reserved_quantity,0)
      into v_available
    from public.inventory
    where variant_id = v_item.variant_id;

    if coalesce(v_available,0) < v_item.quantity and not exists (
      select 1 from public.product_variants
      where id = v_item.variant_id and availability = 'storage'
    ) then
      raise exception 'الكمية المطلوبة غير متاحة حاليًا';
    end if;
  end loop;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item.value->>'quantity')::integer;

    if v_quantity <= 0 or v_quantity > 10 then
      raise exception 'كمية الصنف غير صحيحة';
    end if;

    select p.sale_price
      into v_product
    from public.product_variants as v
    join public.products as p on p.id = v.product_id
    where v.id = (v_item.value->>'variant_id')::uuid
      and p.is_active = true;

    if not found then
      raise exception 'أحد الأصناف لم يعد متاحًا';
    end if;
    if v_product.sale_price is null or v_product.sale_price < 0 then
      raise exception 'سعر أحد الأصناف غير صحيح؛ تواصل مع المتجر';
    end if;

    v_line_total := round(v_product.sale_price * v_quantity,2);
    v_subtotal := v_subtotal + v_line_total;
  end loop;

  if p_delivery_method = 'delivery' then
    v_shipping_amount := case
      when v_free_threshold is not null
       and v_subtotal >= v_free_threshold then 0
      else v_zone_fee
    end;
  end if;
  v_total := v_subtotal + v_shipping_amount;

  insert into public.online_orders(
    customer_name,customer_phone,delivery_method,delivery_address,customer_notes,
    subtotal,shipping_zone_id,shipping_company_id,shipping_zone_name_snapshot,
    shipping_company_name_snapshot,shipping_amount,payment_preference,
    paid,due,payment_status,idempotency_key
  )
  values (
    trim(p_customer_name),v_phone,p_delivery_method,
    nullif(trim(coalesce(p_delivery_address,'')),''),
    nullif(trim(coalesce(p_customer_notes,'')),''),
    v_subtotal,
    case when p_delivery_method='delivery' then v_zone_id else null end,
    case when p_delivery_method='delivery' then v_company_id else null end,
    case when p_delivery_method='delivery' then v_zone_name else null end,
    case when p_delivery_method='delivery' then v_company_name else null end,
    v_shipping_amount,p_payment_preference,
    0,v_total,'unpaid',p_idempotency_key
  )
  returning id,order_number into v_order_id,v_order_number;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item.value->>'quantity')::integer;

    select
      p.name,p.sale_price,p.image_url,v.size,v.color,v.barcode,pc.cost_price
    into v_product
    from public.product_variants as v
    join public.products as p on p.id = v.product_id
    left join public.product_costs as pc on pc.product_id = p.id
    where v.id = (v_item.value->>'variant_id')::uuid
      and p.is_active = true;

    if not found then
      raise exception 'أحد الأصناف لم يعد متاحًا';
    end if;

    v_line_total := round(v_product.sale_price * v_quantity,2);

    insert into public.online_order_items(
      order_id,variant_id,product_name_snapshot,size_snapshot,color_snapshot,
      image_url_snapshot,barcode_snapshot,unit_cost_snapshot,quantity,unit_price,line_total
    )
    values (
      v_order_id,(v_item.value->>'variant_id')::uuid,v_product.name,
      v_product.size,v_product.color,v_product.image_url,v_product.barcode,
      v_product.cost_price,v_quantity,v_product.sale_price,v_line_total
    );

    if exists (
      select 1 from public.product_variants
      where id = (v_item.value->>'variant_id')::uuid and availability = 'storage'
    ) then
      update public.inventory
      set reserved_quantity = reserved_quantity + least(v_quantity, greatest(0, quantity - coalesce(reserved_quantity,0))),
          updated_at = now()
      where variant_id = (v_item.value->>'variant_id')::uuid;
    else
      update public.inventory
      set reserved_quantity = reserved_quantity + v_quantity,
          updated_at = now()
      where variant_id = (v_item.value->>'variant_id')::uuid
        and quantity - coalesce(reserved_quantity,0) >= v_quantity;

      if not found then
        raise exception 'تغير المخزون أثناء إنشاء الطلب؛ أعد المحاولة';
      end if;
    end if;
  end loop;

  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
  values (
    null,'create_online_order','online_order',v_order_id,
    jsonb_build_object(
      'order_number',v_order_number,'subtotal',v_subtotal,
      'shipping_amount',v_shipping_amount,'total',v_total,
      'payment_preference',p_payment_preference,'payment_status','unpaid','phone',v_phone
    )
  );

  return jsonb_build_object(
    'id',v_order_id,'order_number',v_order_number,
    'subtotal',v_subtotal,'shipping_amount',v_shipping_amount,
    'total',v_total,'paid',0,'due',v_total,'duplicate',false
  );
end;
$function$
;
