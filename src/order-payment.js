import {api,esc,message,money} from './preparation.js';
import {connectionLabels,linkLabels} from './shop.js';

const storageKey = 'nfchane-payment-reference';
const referencePattern = /^NFCL[0-9a-f]{32}$/;
const result = document.querySelector('#order-result');
const layout = document.querySelector('#order-layout');
let poll;

export function resumePayment() {
  try {
    const reference = sessionStorage.getItem(storageKey);
    if (referencePattern.test(reference || '')) {
      showPayment({reference,status:'creating'});
      return true;
    }
  } catch {}
  return false;
}

function showPayment(view) {
  try { sessionStorage.setItem(storageKey,view.reference); } catch {}
  clearTimeout(poll);
  layout.hidden=true;
  result.hidden=false;
  const iframe = document.createElement('iframe');
  iframe.title='PayTR güvenli ödeme';
  iframe.style.cssText='width:100%;min-height:720px;border:0';
  result.innerHTML='<h2>Kartla ödeme</h2><p role="status" data-payment-status></p><p data-payment-reference hidden></p><a class="text-link" href="./" data-payment-back hidden>Sipariş formuna dön</a>';
  const status = result.querySelector('[data-payment-status]');
  const link = result.querySelector('[data-payment-back]');
  const order = result.querySelector('[data-payment-reference]');
  link.addEventListener('click',()=>{
    try {sessionStorage.removeItem(storageKey);} catch {}
  });
  result.append(iframe);
  iframe.hidden=true;
  const update = current=>{
    if (current.status==='success') {
      status.textContent='Ödemeniz alındı. Siparişiniz hazırlanıyor.';
      order.textContent='Sipariş numaranız: '+current.reference.slice(4).replace(/^(........)(....)(....)(....)/,'$1-$2-$3-$4-');
      order.hidden=false;
      iframe.remove();
      link.hidden=false;
      link.href='../';
      link.textContent='Mağazaya dön';
      try { sessionStorage.removeItem(storageKey); sessionStorage.removeItem('nfc-preview-cart'); } catch {}
      return;
    }
    if (['failed','expired','unavailable'].includes(current.status)) {
      status.textContent=current.status==='failed'?'PayTR ödemeyi onaylamadı.':
        'Ödeme oturumu kapandı. Ödeme yaptığınızı düşünüyorsanız destek ekibimizle iletişime geçin.';
      iframe.remove();
      link.hidden=false;
      return;
    }
    if (current.iframeUrl && iframe.hidden) {
      iframe.src=current.iframeUrl;
      iframe.hidden=false;
    }
    status.textContent=iframe.hidden?'Ödeme ekranı hazırlanıyor…':
      money(current.amountMinor)+' · Sayfa, PayTR sonucu geldiğinde güncellenecek.';
    poll=setTimeout(check,3000);
  };
  async function check() {
    try { update(await api('/api/payments?reference='+encodeURIComponent(view.reference))); }
    catch(error) {
      status.textContent='Ödeme durumu şu anda kontrol edilemiyor.';
      if ([404,423].includes(error.status)) { iframe.remove(); link.hidden=false; }
      else poll=setTimeout(check,6000);
    }
  }
  update(view);
  result.scrollIntoView({block:'start'});
}

export async function reviewPayment(payload) {
  const {reviewId,snapshot} = await api('/api/orders/review',{method:'POST',data:payload});
  const {totals,seller,contact,deliveryAddress,billing,shipping,documents} = snapshot;
  const billingAddress = billing.address || deliveryAddress;
  const items = snapshot.items.map(item=>`<li><strong>${esc(item.productName)}</strong> · ${item.quantity} adet · ${esc(connectionLabels[item.connection])} · ${esc(linkLabels[item.linkType])} · ${money(item.grossMinor)}</li>`).join('');
  result.innerHTML=`
    <h2>Siparişinizi gözden geçirin</h2>
    <ul>${items}</ul>
    <p>${esc(contact.name)} · ${esc(contact.email)}</p>
    <p>${esc(deliveryAddress.recipient)} · ${esc(deliveryAddress.line1)}, ${esc(deliveryAddress.district)} / ${esc(deliveryAddress.city)}</p>
    <p>Fatura: ${esc(billing.company || billing.name)} · ${esc(billingAddress.line1)}, ${esc(billingAddress.district)} / ${esc(billingAddress.city)}</p>
    <p>Satıcı: ${esc(seller.legalName)} · ${esc(seller.phone)}</p>
    <p>${esc(shipping.deliveryTerms)}</p>
    <dl class="prep-summary">
      <div><dt>Ürünler</dt><dd>${money(totals.subtotalMinor)}</dd></div>
      <div><dt>Kargo</dt><dd>${money(totals.shippingMinor)}</dd></div>
      <div><dt>Toplama dahil KDV</dt><dd>${money(totals.taxMinor)}</dd></div>
      <div><dt>Ödenecek toplam</dt><dd><strong>${money(totals.totalMinor)}</strong></dd></div>
    </dl>
    <details><summary>Ön bilgilendirme formu</summary><p style="white-space:pre-line">${esc(documents.preInformation.text)}</p></details>
    <details><summary>Mesafeli satış sözleşmesi</summary><p style="white-space:pre-line">${esc(documents.distanceContract.text)}</p></details>
    <form class="prep-actions">
      <label class="prep-check"><input type="checkbox" required><span>Ön bilgilendirme formunu okudum ve mesafeli satış sözleşmesini kabul ediyorum.</span></label>
      <button class="button primary" type="submit">Ödeme yükümlülüğü ile sipariş ver · ${money(totals.totalMinor)}</button>
      <button class="button outline" type="button">Bilgileri düzenle</button>
    </form><p data-payment-error class="prep-message" role="alert" hidden></p>`;
  layout.hidden=true;
  result.hidden=false;
  result.scrollIntoView({block:'start'});
  const form=result.querySelector('form');
  const buttons=[...form.querySelectorAll('button')];
  buttons[1].addEventListener('click',()=>{
    result.hidden=true;
    layout.hidden=false;
    layout.scrollIntoView({block:'start'});
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    buttons.forEach(button=>button.disabled=true);
    try {
      const view = await api('/api/orders',{method:'POST',data:{...payload,approval:{
        reviewId,preInformationConfirmed:true,distanceContractAccepted:true,
      }}});
      showPayment(view);
    } catch (error) {
      message(result.querySelector('[data-payment-error]'),error.message,true);
    } finally { buttons.forEach(button=>button.disabled=false); }
  });
}
