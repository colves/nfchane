import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import test from 'node:test';
import {handleApi} from '../worker/index.js';

const env={
  APP_ORIGIN:'https://nfchane.com',SUPABASE_URL:'https://fixture.supabase.co',
  SUPABASE_CHECKOUT_SECRET:'sb_secret_fixture',LIVE_CHECKOUT_ENABLED:'true',
  PAYTR_MERCHANT_ID:'1234',PAYTR_MERCHANT_KEY:'fixture-key',PAYTR_MERCHANT_SALT:'fixture-salt',
  CHECKOUT_VAT_BASIS_POINTS:'2000',ORDER_EMAIL_FROM:'siparis@nfchane.com',ORDER_EMAIL_API_KEY:'fixture-mail',
};
const order={
  requestKey:'360c530b-8361-4977-a0af-946756a79548',
  contact:{name:'Deneme Alıcı',email:'buyer@example.invalid',phone:'05551234567'},
  address:{recipient:'Deneme Alıcı',line1:'Deneme Mahallesi, Deneme Caddesi No: 9',city:'Kütahya',district:'Merkez',postcode:'43000',country:'TR'},
  billing:{type:'individual'},
  items:[{productId:'google',sizeCm:9.4,material:'clear',connection:'hybrid',linkType:'dynamic',
    changePack:true,quantity:1,personalization:{businessName:'Örnek',targetUrl:'https://example.com/'}}],
};
const reference='NFCL'+'a'.repeat(32);
const request=(path,data,cookie,origin=env.APP_ORIGIN)=>new Request(env.APP_ORIGIN+path,{
  method:data ? 'POST' : 'GET',
  headers:{Origin:origin,'CF-Connecting-IP':'192.0.2.1',...(cookie && {Cookie:cookie}),
    ...(data && {'Content-Type':data instanceof URLSearchParams?'application/x-www-form-urlencoded':'application/json'})},
  ...(data && {body:data instanceof URLSearchParams ? data.toString() : JSON.stringify(data)}),
});

test('checkout derives prices, requires the reviewed snapshot and creates a live payment after persistence',async()=>{
  let stored, gatewayCalls=0;
  const provider=async (url,options)=>{
    assert.equal(options.redirect,'manual');
    if (url.includes('/products?')) return Response.json([{id:'google',name:'Google Yorum Kartı'}]);
    if (url.endsWith('_create')) {
      const values=JSON.parse(options.body);
      assert.equal(values._snapshot.totals.totalMinor,51900);
      assert.equal(values._snapshot.items[0].unitMinor,40000);
      assert.match(values._access_hash,/^[0-9a-f]{64}$/);
      const created=!stored;
      stored=values;
      return Response.json({created,reference});
    }
    if (url.endsWith('/get-token')) {
      gatewayCalls++;
      assert.ok(stored);
      const values=new URLSearchParams(options.body);
      assert.equal(values.get('test_mode'),'0');
      assert.equal(values.get('payment_amount'),'51900');
      assert.equal(values.get('email'),order.contact.email);
      assert.deepEqual(JSON.parse(Buffer.from(values.get('user_basket'),'base64')),
        [['Google Yorum Kartı','400.00',1],['Kargo','119.00',1]]);
      return Response.json({status:'success',token:'test-frame-token'});
    }
    if (url.endsWith('_open')) return new Response(null,{status:204});
    if (url.endsWith('_view')) return Response.json({reference,amountMinor:51900,status:'pending',frameToken:'test-frame-token'});
    assert.fail(url);
  };
  const response=await handleApi(request('/api/orders/review',{...order,totalMinor:1}),env,provider);
  assert.equal(response.status,200);
  const cookie=response.headers.get('Set-Cookie').split(';')[0];
  const review=await response.json();
  const approval={reviewId:review.reviewId,preInformationConfirmed:true,distanceContractAccepted:true};
  const invalid=await handleApi(request('/api/orders',{...order,approval:{...approval,reviewId:'invalid'}},cookie),env,provider);
  assert.equal(invalid.status,409);
  assert.equal(gatewayCalls,0);
  assert.equal((await handleApi(request('/api/orders',{...order,approval},cookie,'https://foreign.invalid'),env,provider)).status,403);
  const result=await handleApi(request('/api/orders',{...order,approval},cookie),env,provider);
  assert.equal(result.status,200);
  assert.equal((await result.json()).iframeUrl,'https://www.paytr.com/odeme/guvenli/test-frame-token');
  assert.equal((await handleApi(request('/api/orders',{...order,approval},cookie),env,provider)).status,200);
  assert.equal(gatewayCalls,1);
  assert.equal((await handleApi(request('/api/payments?reference='+reference),env,provider)).status,404);
  assert.equal((await (await handleApi(request('/api/status'),{...env,ORDER_EMAIL_API_KEY:null})).json()).salesEnabled,false);
});

test('live PayTR notification continues after the storefront closes and rejects unverified payments',async()=>{
  let updates=0;
  const provider=async (url,options)=>{
    if (url.endsWith('_attempt')) return Response.json({reference,amountMinor:51900,currency:'TRY',installments:false,test:false});
    if (url.endsWith('_result')) {
      assert.deepEqual(JSON.parse(options.body),{_reference:reference,_status:'success',_amount:51900});
      updates++;
      return Response.json(true);
    }
    assert.fail(url);
  };
  const callback=(amount, mode='0', valid=true)=>{
    const hash=createHmac('sha256',env.PAYTR_MERCHANT_KEY)
      .update(reference+env.PAYTR_MERCHANT_SALT+'success'+amount).digest('base64');
    const fields=new URLSearchParams({merchant_oid:reference,status:'success',total_amount:amount,
      payment_amount:amount,currency:'TL',payment_type:'card',test_mode:mode,hash:valid?hash:'invalid'});
    return handleApi(request('/api/paytr/callback',fields),{...env,LIVE_CHECKOUT_ENABLED:'false'},provider);
  };
  assert.equal((await callback('51900','0',false)).status,400);
  assert.equal((await callback('51900','1')).status,400);
  assert.equal((await callback('51899')).status,400);
  assert.equal(updates,0);
  assert.equal(await (await callback('51900')).text(),'OK');
  assert.equal(updates,1);
});
