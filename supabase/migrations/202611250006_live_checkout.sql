begin;

alter table private.orders drop constraint orders_is_test_check;
alter table private.orders add constraint orders_live_require_pricing check (is_test or pricing_complete);
alter table private.order_items drop constraint order_items_fixed_size;
alter table private.order_items alter column size_cm type numeric(4,1);
alter table private.order_items add constraint order_items_fixed_size check (size_cm in (9.4, 10));
alter table private.order_items drop constraint order_items_thickness_mm_check;
alter table private.order_items add constraint order_items_thickness_mm_check check (thickness_mm in (2, 3));

create table private.live_payment_attempts (
  order_id uuid primary key references private.order_checkout_reviews(order_id),
  reference text unique not null check (reference ~ '^NFCL[0-9a-f]{32}$'),
  access_hash text not null check (access_hash ~ '^[0-9a-f]{64}$'),
  state text not null default 'creating' check (state in ('creating', 'pending', 'unavailable', 'success', 'failed')),
  frame_token text,
  created_at timestamptz not null default now(),
  check ((state = 'pending') = (frame_token is not null))
);
alter table private.live_payment_attempts enable row level security;
revoke all on private.live_payment_attempts from public, anon, authenticated;

create function public.live_checkout_create(_review_id text, _snapshot jsonb, _access_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  request_id uuid := (_snapshot->>'requestKey')::uuid;
  new_order uuid;
  ref text;
  line jsonb;
  product public.products;
  line_no smallint := 0;
  totals jsonb := _snapshot->'totals';
  existing record;
begin
  perform pg_advisory_xact_lock(hashtextextended(request_id::text, 768));
  select r.review_id, a.access_hash, a.reference into existing
  from private.orders o
  join private.order_checkout_reviews r on r.order_id = o.id
  join private.live_payment_attempts a on a.order_id = o.id
  where o.request_key = request_id;
  if found then
    if existing.review_id is distinct from _review_id or existing.access_hash is distinct from _access_hash then
      raise exception 'Checkout request already in use' using errcode = '23505';
    end if;
    return jsonb_build_object('created', false, 'reference', existing.reference);
  end if;

  insert into private.orders (
    request_key, customer_name, customer_email, customer_phone, shipping_address,
    billing_type, billing_details, subtotal_minor, shipping_minor, total_minor,
    is_test, pricing_complete, legal_versions
  ) values (
    request_id, _snapshot#>>'{contact,name}', _snapshot#>>'{contact,email}',
    _snapshot#>>'{contact,phone}', _snapshot->'deliveryAddress', _snapshot#>>'{billing,type}',
    _snapshot->'billing', (totals->>'subtotalMinor')::integer, (totals->>'shippingMinor')::integer,
    (totals->>'totalMinor')::integer, false, true,
    jsonb_build_object('preInformation', _snapshot#>>'{documents,preInformation,version}',
      'distanceContract', _snapshot#>>'{documents,distanceContract,version}')
  ) returning id into new_order;

  for line in select value from jsonb_array_elements(_snapshot->'items') loop
    select * into strict product from public.products where id = line->>'productId' and is_visible;
    line_no := line_no + 1;
    insert into private.order_items (
      order_id, line_number, product_id, product_name, product_image_path, size_cm, thickness_mm,
      connection_method, link_type, quantity, unit_price_minor, line_total_minor, personalization, price_missing
    ) values (
      new_order, line_no, product.id, line->>'productName',
      coalesce(product.image_variants->>(line->>'connection'), ''), 9.4, 2,
      line->>'connection', line->>'linkType', (line->>'quantity')::integer,
      (line->>'unitMinor')::integer, (line->>'grossMinor')::integer,
      line->'personalization', false
    );
  end loop;
  if line_no = 0 then raise exception 'Empty checkout' using errcode = '22023'; end if;
  insert into private.order_checkout_reviews values (new_order, _review_id, _snapshot, now());
  ref := 'NFCL' || replace(new_order::text, '-', '');
  insert into private.live_payment_attempts(order_id, reference, access_hash) values (new_order, ref, _access_hash);
  insert into private.order_status_events(order_id, to_status, note)
    values (new_order, 'awaiting_payment', 'Sipariş belgeleri onaylandı.');
  return jsonb_build_object('created', true, 'reference', ref);
end $$;

create function public.live_checkout_view(_reference text, _access_hash text)
returns jsonb language sql security definer set search_path = '' stable as $$
  select jsonb_build_object(
    'reference', a.reference, 'status', case when a.state in ('creating','pending')
      and a.created_at < now() - interval '30 minutes' then 'expired' else a.state end,
    'frameToken', case when a.created_at >= now() - interval '30 minutes' then a.frame_token end,
    'amountMinor', o.total_minor
  )
  from private.live_payment_attempts a join private.orders o on o.id = a.order_id
  where a.reference = _reference and a.access_hash = _access_hash
$$;

create function public.live_checkout_open(_reference text, _frame_token text)
returns void language sql security definer set search_path = '' as $$
  update private.live_payment_attempts
  set frame_token = _frame_token, state = case when _frame_token is null then 'unavailable' else 'pending' end
  where reference = _reference and state = 'creating'
$$;

create function public.live_checkout_attempt(_reference text)
returns jsonb language sql security definer set search_path = '' stable as $$
  select jsonb_build_object('reference', a.reference, 'amountMinor', o.total_minor, 'currency', o.currency,
    'installments', false, 'test', false)
  from private.live_payment_attempts a join private.orders o on o.id = a.order_id
  where a.reference = _reference
$$;

create function public.live_checkout_result(_reference text, _status text, _amount integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare attempt private.live_payment_attempts;
begin
  if _status not in ('success', 'failed') then return false; end if;
  select * into attempt from private.live_payment_attempts where reference = _reference for update;
  if not found then return false; end if;
  if attempt.state in ('success', 'failed') then return attempt.state = _status; end if;
  if _status = 'success' then
    perform private.record_verified_paytr_payment(attempt.order_id, _reference, _amount, false);
  else
    update private.orders set status = 'cancelled' where id = attempt.order_id and status = 'awaiting_payment';
    insert into private.order_status_events(order_id, from_status, to_status, note)
      values (attempt.order_id, 'awaiting_payment', 'cancelled', 'PayTR ödemeyi onaylamadı.');
  end if;
  update private.live_payment_attempts set state = _status, frame_token = null where reference = _reference;
  return true;
end $$;

create function public.live_checkout_documents()
returns jsonb language sql security definer set search_path = '' stable as $$
  select coalesce(jsonb_agg(to_jsonb(job)), '[]'::jsonb)
  from (
    select d.order_id as id, r.snapshot, r.accepted_at as "acceptedAt"
    from private.order_document_deliveries d
    join private.order_checkout_reviews r on r.order_id = d.order_id
    join private.order_payments p on p.order_id = d.order_id and not p.is_test
    where d.sent_at is null
    order by d.created_at
    limit 20
  ) job
$$;

create function public.live_checkout_documents_sent(_id uuid, _provider_reference text)
returns void language sql security definer set search_path = '' as $$
  update private.order_document_deliveries set sent_at = now(), provider_message_reference = _provider_reference
  where order_id = _id and sent_at is null
$$;

revoke all on function public.live_checkout_create(text,jsonb,text), public.live_checkout_view(text,text),
  public.live_checkout_open(text,text), public.live_checkout_attempt(text), public.live_checkout_result(text,text,integer),
  public.live_checkout_documents(), public.live_checkout_documents_sent(uuid,text) from public, anon, authenticated;
grant execute on function public.live_checkout_create(text,jsonb,text), public.live_checkout_view(text,text),
  public.live_checkout_open(text,text), public.live_checkout_attempt(text), public.live_checkout_result(text,text,integer),
  public.live_checkout_documents(), public.live_checkout_documents_sent(uuid,text) to service_role;

create or replace function public.admin_update_order_status(_id uuid,_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := private.admin_actor();
  current_order private.orders;
begin
  if _status not in ('awaiting_payment','paid','preparing','shipped','delivered','cancelled','refunded') then
    raise exception 'Invalid status' using errcode='22023';
  end if;
  select * into current_order from private.orders where id=_id for update;
  if not found then raise exception 'Order not found' using errcode='P0002'; end if;
  if current_order.status = _status then return public.admin_order_detail(_id); end if;
  if not current_order.is_test and not (
    (current_order.status='paid' and _status='preparing') or
    (current_order.status='preparing' and _status='shipped') or
    (current_order.status='shipped' and _status='delivered')
  ) then raise exception 'Live payment and refund require provider confirmation' using errcode='22023'; end if;
  update private.orders set status=_status where id=_id;
  insert into private.order_status_events(order_id,from_status,to_status,actor_user_id,note)
  values(_id,current_order.status,_status,actor,case when current_order.is_test then
    'Test durum değişikliği; gerçek ödeme/iade değildir.' else 'Sipariş teslimat durumu güncellendi.' end);
  insert into private.admin_audit(actor_user_id,action,record_id)
  values(actor,case when current_order.is_test then 'order.test.status' else 'order.live.status' end,_id::text);
  return public.admin_order_detail(_id);
end $$;

create or replace function public.admin_update_fulfilment(_id uuid,_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := private.admin_actor();
  current_order private.orders;
  shipment_id uuid;
  invoice_id uuid;
begin
  select * into current_order from private.orders where id=_id for update;
  if not found then raise exception 'Order not found' using errcode='P0002'; end if;
  if not current_order.is_test and current_order.status not in ('paid','preparing','shipped','delivered') then
    raise exception 'Order must have a verified payment' using errcode='22023';
  end if;
  select id into shipment_id from private.shipments where order_id=_id order by created_at desc limit 1;
  if shipment_id is null then insert into private.shipments(order_id) values(_id) returning id into shipment_id; end if;
  update private.shipments set carrier_name=nullif(_data->>'carrier',''),
    tracking_number=nullif(_data->>'trackingNumber','') where id=shipment_id;
  select id into invoice_id from private.invoices where order_id=_id order by created_at desc limit 1;
  if invoice_id is null then insert into private.invoices(order_id) values(_id) returning id into invoice_id; end if;
  update private.invoices set document_type=nullif(_data->>'invoiceType',''),
    invoice_number=nullif(_data->>'invoiceNumber',''),issued_at=nullif(_data->>'invoiceDate','')::timestamptz where id=invoice_id;
  insert into private.admin_audit(actor_user_id,action,record_id)
  values(actor,case when current_order.is_test then 'order.test.fulfilment' else 'order.live.fulfilment' end,_id::text);
  return public.admin_order_detail(_id);
end $$;

insert into private.schema_migrations(version) values ('202611250006_live_checkout');
commit;
