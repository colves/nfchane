import {bindTargets} from './order-targets.js';
import './order-targets.css';
import {provinces} from '../worker/provinces.js';
import {api,esc,message} from './preparation.js';
import {cardUnitMinor,cardSubtotalMinor,formatCardPrice,shippingPreview,shippingCostMinor} from './card-pricing.js';
import {products,restoreCart,connectionLabels,linkLabels,menuLabels,contactUrl,sizeLabels} from './shop.js';
import {renderCardMedia} from './product-media.js';
import {validateOrder} from '../worker/validation.js';
import {reviewPayment,resumePayment} from './order-payment.js';
const form=document.querySelector('#order-form'),notice=document.querySelector('#order-message'),submit=document.querySelector('#order-submit');
let requestKey=crypto.randomUUID(),canSubmit=false,cart=[],accountMode='guest',liveCheckout=false;
try{cart=restoreCart(sessionStorage.getItem('nfc-preview-cart'));}catch{}
document.querySelector('#order-layout').hidden = !cart.length;
document.querySelector('#order-preview-note').hidden = !cart.length;
document.querySelector('#empty-order').hidden = Boolean(cart.length);
if (cart.length) document.querySelector('#order-items').innerHTML=cart.map((item,index)=>{
  const p=products.find(p=>p.id===item.productId),isIban=p.id==='iban',design=p.id==='menu'&&['design-pdf','design-web'].includes(item.menuType),pdf=p.id==='menu'&&item.menuType==='pdf';
  const lockPreference=item.connection==='qr'?'':`<label class="prep-check full prep-nfc-lock"><input type="checkbox" name="lockNfc-${index}"><span><strong>NFC etiketini yazmaya kilitle</strong><small>Kilit kalıcıdır. Kartın NFC etiketi teslimden sonra yeniden yazılamaz.</small></span></label>`;
  const dynamicHint=item.linkType==='dynamic'?`<p class="prep-small full">3 QR adresi değişikliği dahildir. <a class="text-link" href="${esc(contactUrl('Merhaba, dinamik QR adresimi değiştirmek istiyorum.'))}" target="_blank" rel="noopener noreferrer">Değişiklik için WhatsApp’tan iletişime geçin.</a></p>`:'';
  const linkLabel=item.connection==='qr'?'QR kodunun açacağı bağlantı':item.connection==='nfc'?'NFC etiketinin açacağı bağlantı':'QR ve NFC’nin açacağı bağlantı';
  return `<section class="prep-item" data-item-index="${index}"><div class="prep-item-top">${renderCardMedia(p,{base:'../',connection:item.connection,material:item.material,placement:'cart'})}<div><h3>${esc(p.name)} · ${item.quantity} adet</h3><p>${esc(sizeLabels[item.size])} · ${connectionLabels[item.connection]} · ${linkLabels[item.linkType]}${item.menuType?' · '+menuLabels[item.menuType]:''}</p></div></div><div class="prep-fields"><label class="prep-field full">İşletme adı<input name="businessName-${index}" required maxlength="150"></label>${isIban?`<label class="prep-field full">Hesap sahibi adı / unvanı<input name="accountHolder-${index}" required maxlength="150"></label><label class="prep-field full">IBAN<input name="iban-${index}" required maxlength="40" spellcheck="false" autocomplete="off" placeholder="TR…"><small>Yalnız kartta gösterilecek hesap bilgisi. Bu form para transferi yapmaz.</small></label>`:`<label class="prep-field full">${design?'Varsa mevcut menü bağlantısı':pdf?'PDF dosyası bağlantısı':linkLabel}<input name="targetUrl-${index}" type="url" ${design?'':'required'} maxlength="2048" placeholder="https://…"><small>${pdf?'Dosya yükleme henüz açık değil; erişilebilir PDF bağlantısını yazın.':design?'İsteğe bağlı. Tasarım beklentinizi aşağıda açıklayın.':item.connection==='hybrid'?'QR ve NFC için aynı başlangıç hedefi kullanılır.':'Kartın açmasını istediğiniz tam bağlantıyı yazın.'}</small></label>`}${lockPreference}${dynamicHint}<label class="prep-field full">${design?'Menü tasarım beklentiniz':'Tasarım notu (isteğe bağlı)'}<textarea name="notes-${index}" maxlength="1500" ${design?'required':''}></textarea></label></div></section>`;
}).join('');
function summary(){
document.querySelector('#order-summary').innerHTML=cart.map(item=>`<div><strong>${esc(products.find(p=>p.id===item.productId).name)}</strong><p>${item.quantity} adet · ${connectionLabels[item.connection]} · ${linkLabels[item.linkType]}${item.changePack?" · 3 değişiklik paketi":""}</p><p>${formatCardPrice(cardUnitMinor(item)*item.quantity)}</p></div>`).join('')||'<p>Sepet boş.</p>';
document.querySelector('#order-items-total').textContent=cart.length?formatCardPrice(cardSubtotalMinor(cart)):'—';
const subtotal=cardSubtotalMinor(cart);
document.querySelector('#order-shipping').textContent=shippingPreview(subtotal);
document.querySelector('#order-total').textContent=formatCardPrice(subtotal + shippingCostMinor(subtotal));
}
summary();
const targets=cart.map((item,index)=>bindTargets(document.querySelector('[data-item-index="'+index+'"]'),item,index,()=>{
  summary();
  try { sessionStorage.setItem('nfc-preview-cart',JSON.stringify(cart)); } catch {}
}));
const billingFields=document.querySelector('#billing-address-fields');
const individualFields=document.querySelector('#individual-fields');
const companyFields=document.querySelector('#company-fields');
const identity=document.querySelector('#billing-identity');

for (const field of [form.elements.city, form.elements.billingCity]) {
  for (const city of provinces) field.add(new Option(city, city));
}

function syncBillingFields(){
  const company=form.elements.billingType.value==='company';
  companyFields.hidden=!company;
  individualFields.hidden=identity.disabled=company;
  for(const name of ['company','taxOffice','taxNumber']){
    form.elements[name].disabled=!company;
    form.elements[name].required=company;
  }
  billingFields.hidden=billingFields.disabled=!form.elements.separateBilling.checked;
}
form.addEventListener('change',event=>{
  if(['billingType','separateBilling'].includes(event.target.name))syncBillingFields();
});
window.addEventListener('pageshow',syncBillingFields);
syncBillingFields();
form.addEventListener('submit',async event=>{
  event.preventDefault();if(!cart.length||submit.disabled)return;submit.disabled=true;submit.setAttribute('aria-busy','true');
  try{
    const values=Object.fromEntries(new FormData(form));
    const payload=validateOrder({requestKey,accountMode:liveCheckout ? "guest" : accountMode,contact:{name:values.name,email:values.email,phone:values.phone},address:{recipient:values.recipient,line1:values.line1,city:values.city,district:values.district,postcode:values.postcode,country:'TR'},billing:{type:values.billingType,company:values.company,taxOffice:values.taxOffice,taxNumber:values.taxNumber,...(values.separateBilling?{address:{line1:values.billingLine1,city:values.billingCity,district:values.billingDistrict,postcode:values.billingPostcode,country:'TR'}}:{})},preInformationConfirmed:form.elements.termsAccepted.checked,distanceContractAccepted:form.elements.termsAccepted.checked,confirmTest:form.elements.confirmTest.checked,items:cart.map((item,index)=>({...item,sizeCm:Number(item.size.split('x')[0]),menuService:item.menuType,personalization:{businessName:values[`businessName-${index}`],...targets[index](),lockNfc:values[`lockNfc-${index}`]==="on",notes:values[`notes-${index}`],accountHolder:values[`accountHolder-${index}`],iban:values[`iban-${index}`]}}))},{checkout:liveCheckout});
    if (liveCheckout) { await reviewPayment(payload); return; }
    if (!canSubmit) {
      message(notice,'Test formu doğrulandı. Bilgiler bu tarayıcıda kontrol edildi. Kalıcı test kaydı oluşturmak için yönetici girişi yapabilirsiniz.');
      notice.scrollIntoView({block:'center'});
      return;
    }
    const result=await api('/api/admin/test-orders',{method:'POST',data:payload});
    document.querySelector('#order-layout').hidden=true;const panel=document.querySelector('#order-result');panel.hidden=false;
    const link=result.trackingToken?new URL(`../siparis-takibi/#token=${result.trackingToken}`,location.href).href:'';
    panel.innerHTML=`<h2>Test kaydı ${result.created?'oluşturuldu':'zaten oluşturulmuş'}.</h2><p class="prep-small">Ödeme alınmadı. Üretim ve kargo başlatılmadı.</p><p style="margin-top:16px">Kayıt: <strong>${esc(result.id)}</strong></p>${link?`<p class="prep-small" style="margin-top:16px">Bu test takip bağlantısı 30 gün geçerlidir ve yönetici girişi gerektirir. Bağlantıyı paylaşmayın.</p><p class="prep-token" style="margin-top:12px">${esc(link)}</p><div class="prep-actions"><a class="button outline" href="${esc(link)}">Test siparişini takip et</a></div>`:''}<div class="prep-actions"><a class="button primary" href="../yonetim/">Yönetim paneline dön</a><a class="text-link" href="./">Yeni test hazırla</a></div>`;
    form.reset();syncBillingFields();panel.scrollIntoView({behavior:'auto',block:'start'});
  }catch(error){message(notice,error.message,true);notice.scrollIntoView({behavior:'auto',block:'center'});}finally{submit.disabled=false;submit.removeAttribute('aria-busy');}
});
async function start(){
  if (resumePayment()) return;
  try { liveCheckout = (await api("/api/status")).salesEnabled === true; } catch {}
  if (liveCheckout) {
    document.querySelector(".preview-bar").hidden = true;
    document.querySelector("#order-preview-note").hidden = true;
    document.querySelector(".prep-heading h1").textContent = "Sipariş bilgileri";
    document.querySelector(".prep-order-summary h2").textContent = "Sipariş özeti";
    document.querySelector(".prep-footer").textContent = "NFCHane";
    for (const field of [form.elements.confirmTest,form.elements.termsAccepted]) {
      field.disabled = true;
      field.closest(field.name === "confirmTest" ? "label" : "fieldset").hidden = true;
    }
    document.querySelector("[data-test-billing]").hidden = true;
    document.querySelector("#order-access").textContent = "";
    submit.textContent = "Sipariş özetini görüntüle";
    submit.disabled = false;
    return;
  }
  if(new URLSearchParams(location.search).get('misafir')!=='1'){try{const customer=await api('/api/customer/session');if(customer.authenticated){accountMode='member';form.elements.email.value=customer.user.email;}}catch{}}
  try {
    const session = await api('/api/session');
    canSubmit = session.admin === true;
  } catch {
    canSubmit = false;
  }
  submit.textContent = canSubmit ? 'Test kaydı oluştur' : 'Test formunu doğrula';
  submit.disabled = false;
  const access = document.querySelector('#order-access');
  access.textContent = canSubmit ? 'Yönetici oturumu açık.' : 'Formu kayıt oluşturmadan deneyebilirsiniz. ';
  if (!canSubmit) {
    const login = document.createElement('a');
    login.className = 'text-link';
    login.href = '../yonetim/';
    login.target = '_blank';
    login.rel = 'noopener';
    login.textContent = 'Kalıcı test kaydı için yönetici girişi';
    access.append(login, '. Giriş yaptıktan sonra bu sayfayı yenileyin.');
  }
}
if (cart.length) start();
else if (resumePayment()) document.querySelector("#empty-order").hidden = true;
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  try {
    const currentCart = restoreCart(sessionStorage.getItem('nfc-preview-cart'));
    if (JSON.stringify(currentCart) !== JSON.stringify(cart)) location.reload();
  } catch {}
});
