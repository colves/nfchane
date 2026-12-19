import {cardUnitMinor, shippingCostMinor} from '../src/card-pricing.js';
import {infoPages} from '../src/info-pages.js';
import {prepareCheckoutReview, acceptCheckoutReview, checkoutAttachment} from './checkout-review.js';
import {authenticatePaytrNotification,matchPaytrNotification} from './paytr-notification.js';
import {paytrFrameToken} from './paytr-test.js';
import {validateOrder, InputError} from './validation.js';

export const liveReference = /^NFCL[0-9a-f]{32}$/;
const accessPattern = /^[0-9a-f]{64}$/;
const seller = {
  approved:true,legalName:'Adem Şahinkaya',
  address:'Güneşler Yeni Mahallesi, Ankara Caddesi No: 263, Adapazarı / Sakarya',
  email:'berat.sahinkaya5@gmail.com',phone:'+90 551 195 63 12',kep:'adem.sahinkaya@hs01.kep.tr',
};
const deliveryTerms = 'Türkiye içi gönderiler Navlungo Domestic üzerinden HepsiJET ile yapılır. Siparişler ortalama 1–2 iş günü içinde kargoya verilir.';
const documentVersion = '2026-12-18.1';
const sectionText = sections => sections.map(([title,text])=>title+'\n'+text).join('\n\n');
const contract = infoPages['mesafeli-satis'];
const documents = {
  preInformation:{approved:true,version:documentVersion,text:sectionText([
    ...infoPages['on-bilgilendirme'].sections.slice(1),
    ...contract.sections.slice(-2),
  ])},
  distanceContract:{approved:true,version:documentVersion,text:sectionText(contract.sections)},
};

// The existing test callback does not depend on these live credentials.
const databaseReady = env => /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(env.SUPABASE_URL || '')
  && Boolean(env.SUPABASE_CHECKOUT_SECRET?.startsWith('sb_secret_'));
export const liveCheckoutReady = env => env.LIVE_CHECKOUT_ENABLED === 'true' && databaseReady(env)
  && env.APP_ORIGIN === 'https://nfchane.com' && /^\d+$/.test(env.PAYTR_MERCHANT_ID || '')
  && Boolean(env.PAYTR_MERCHANT_KEY && env.PAYTR_MERCHANT_SALT && env.ORDER_EMAIL_API_KEY)
  && /^[^\s@]+@nfchane\.com$/.test(env.ORDER_EMAIL_FROM || '')
  && /^\d{1,4}$/.test(env.CHECKOUT_VAT_BASIS_POINTS || '');

export class CheckoutError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function requestDb(env, endpoint, {data, fetcher}) {
  if (!databaseReady(env)) throw new CheckoutError(503,'Sipariş bağlantısı hazır değil.');
  const response = await fetcher(env.SUPABASE_URL + '/rest/v1/' + endpoint,{
    method:data ? 'POST' : 'GET',
    headers:{apikey:env.SUPABASE_CHECKOUT_SECRET,'Content-Type':'application/json'},
    ...(data && {body:JSON.stringify(data)}),redirect:'manual',signal:AbortSignal.timeout(10000),
  });
  if (response.ok) {
    const payload = await response.text();
    return payload ? JSON.parse(payload) : null;
  }
  const error = await response.json().catch(()=>null);
  if (error?.code === '23505') throw new CheckoutError(409,'Sipariş bilgileri değişti. Yeni bir sipariş özeti oluşturun.');
  throw new CheckoutError(503,'Sipariş hizmetine şu anda ulaşılamıyor.');
}
const rpc = (env, name, data, fetcher) => requestDb(env,'rpc/live_checkout_'+name,{data,fetcher});

export async function reviewLiveOrder(env, data, fetcher) {
  const order = validateOrder(data,{checkout:true});
  const address = [order.address.line1,order.address.district,order.address.city,order.address.postcode].join(', ');
  if (!/^[\x21-\x7e]{3,100}$/.test(order.contact.email) || order.contact.name.length > 60 || address.length > 400) {
    throw new InputError('Ödeme için e-posta, ad veya adres alanını kısaltın.');
  }
  const catalog = await requestDb(env,'products?select=id,name&is_visible=eq.true',{fetcher});
  const vatBasisPoints = Number(env.CHECKOUT_VAT_BASIS_POINTS);
  const lines = order.items.map(item=>{
    const product = catalog.find(entry=>entry.id === item.productId);
    if (!product || item.productId === 'menu') throw new InputError('Bu ürün için online sipariş alınamıyor.');
    // Launch cards are preprinted with standard artwork. The link is assigned to the card before dispatch.
    return {productId:product.id,productName:product.name,
      unitMinor:cardUnitMinor(item),productionType:'standard',vatBasisPoints};
  });
  const subtotal = lines.reduce((sum,line,index)=>sum + line.unitMinor*order.items[index].quantity,0);
  const shipping = {approved:true,carrier:'HepsiJET',deliveryTerms,vatBasisPoints,grossMinor:shippingCostMinor(subtotal)};
  return {order,address,review:await prepareCheckoutReview({order,lines,shipping,seller,documents})};
}

export async function beginLiveCheckout(env, data, ip, accessHash, fetcher) {
  if (!ip) throw new CheckoutError(400,'Ödeme bağlantınız doğrulanamadı.');
  const {order,address,review} = await reviewLiveOrder(env,data,fetcher);
  let accepted;
  try { accepted = acceptCheckoutReview(review,data.approval); }
  catch { throw new CheckoutError(409,'Sipariş özetini ve belgeleri yeniden onaylayın.'); }
  const {created,reference} = await rpc(env,'create',{
    _review_id:accepted.reviewId,_snapshot:accepted.snapshot,_access_hash:accessHash,
  },fetcher);
  if (created) {
    const basket = accepted.snapshot.items.map(line=>[line.productName,(line.unitMinor/100).toFixed(2),line.quantity]);
    const {shippingMinor,totalMinor} = accepted.snapshot.totals;
    if (shippingMinor) basket.push(['Kargo',(shippingMinor/100).toFixed(2),1]);
    const returnUrl = env.APP_ORIGIN + '/api/paytr/return';
    let token;
    try {
      token = await paytrFrameToken({reference,basket,amountMinor:totalMinor},env,ip,
        {...order.contact,address},returnUrl,false,fetcher);
    } catch (error) {
      await rpc(env,'open',{_reference:reference,_frame_token:null},fetcher);
      throw error;
    }
    await rpc(env,'open',{_reference:reference,_frame_token:token},fetcher);
  }
  return viewLiveCheckout(env,reference,accessHash,fetcher);
}

export async function viewLiveCheckout(env, reference, accessHash, fetcher) {
  if (!liveReference.test(reference) || !accessPattern.test(accessHash || '')) {
    throw new CheckoutError(404,'Ödeme oturumu bulunamadı.');
  }
  const result = await rpc(env,'view',{_reference:reference,_access_hash:accessHash},fetcher);
  if (!result) throw new CheckoutError(404,'Ödeme oturumu bulunamadı.');
  const {frameToken,...view} = result;
  return {...view,iframeUrl:frameToken ? 'https://www.paytr.com/odeme/guvenli/'+encodeURIComponent(frameToken) : null};
}

export async function recordLiveNotification(env, fields, fetcher) {
  if (!liveReference.test(fields.merchant_oid || '') || fields.test_mode === '1'
      || !await authenticatePaytrNotification(fields,{key:env.PAYTR_MERCHANT_KEY,salt:env.PAYTR_MERCHANT_SALT})) return false;
  const attempt = await rpc(env,'attempt',{_reference:fields.merchant_oid},fetcher);
  const notification = matchPaytrNotification(fields,attempt);
  if (!notification) return false;
  return rpc(env,'result',{_reference:notification.reference,_status:notification.status,
    _amount:notification.amountMinor ?? null},fetcher);
}

export async function sendPendingOrderDocuments(env, fetcher = fetch) {
  if (!databaseReady(env) || !env.ORDER_EMAIL_API_KEY || !env.ORDER_EMAIL_FROM) return;
  const jobs = await rpc(env,'documents',{},fetcher);
  for (const job of jobs) {
    let response;
    try {
      response = await fetcher('https://api.resend.com/emails',{
        method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
        headers:{Authorization:'Bearer '+env.ORDER_EMAIL_API_KEY,'Content-Type':'application/json',
          'Idempotency-Key':'nfchane-documents/'+job.id},
        body:JSON.stringify({
          from:env.ORDER_EMAIL_FROM,to:[job.snapshot.contact.email],reply_to:seller.email,
          subject:'NFCHane sipariş onayı ve satış belgeleri',
          text:'Ödemeniz alındı. Siparişiniz hazırlanıyor.\n\nSipariş numarası: '+job.id+'\n\n'+checkoutAttachment(job),
        }),
      });
    } catch { continue; }
    if (!response.ok) continue;
    const result = await response.json().catch(()=>null);
    if (typeof result?.id === 'string' && result.id) {
      await rpc(env,'documents_sent',{_id:job.id,_provider_reference:result.id},fetcher);
    }
  }
}
