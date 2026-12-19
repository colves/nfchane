import {syncOptions} from './card-options.js';
import { bindMenuModels } from './menu-models.js';
import './menu-models.css';
import { renderProductConfig, photoProductIds } from './product-config.js';
import { renderCardMedia } from './product-media.js';
import { renderCatalogCards } from './catalog.js';
import { icon } from './icons.js';
import '@fontsource-variable/manrope';
import './navigation.css';
import './readability.css';
import './brand.css';
import './product-pages.css';
import './service-themes.css';
import './product-calm.css';
import './google-card-assets.css';
import './media-layout.css';
import './review-polish.css';
import './interaction-feedback.css';
import { animateFeedback, revealFeedback } from './interaction-feedback.js';
import { googleCardImage } from './google-card-assets.js';
import { productPages, productPath, productIdFromPath } from './product-pages.js';
import { products, makeSelection, addToCart, changeQuantity, connectionLabels, linkLabels, menuLabels, sizeLabels, materialLabels, contactUrl, restoreCart, describeSelection } from './shop.js';
import { cardUnitMinor, cardSubtotalMinor, formatCardPrice, shippingPreview } from './card-pricing.js';
import { emitPreviewEvent } from './storefront-events.js';

// Browsers can inherit a bare fragment from an old QR URL after a redirect.
if (location.hash === '' && location.href.endsWith('#')) {
  history.replaceState(history.state, '', location.href.slice(0, -1));
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hydrate = (root = document) => root.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
const pageProduct = productIdFromPath(location.pathname);
const homeBase = pageProduct ? '../../' : './';
let liveCheckout = false;
let cart = [];
try { cart = restoreCart(sessionStorage.getItem('nfc-preview-cart')); } catch {}
function saveCart() { try { sessionStorage.setItem('nfc-preview-cart', JSON.stringify(cart)); } catch {} }
let toastTimer;
let activeFilter = 'all';

const cardMockup = (p, options = {}) => renderCardMedia(p, { base: homeBase, ...options });

function notify(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3500);
}
function showDialog(id) {
  const dialog = document.getElementById(id);
  dialog.showModal();
  document.body.classList.add('dialog-open');
  animateFeedback(dialog, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }], 160);
}
function renderCatalog() {
  const shown = products.filter(p => activeFilter === 'all' || p.category === activeFilter);
  document.querySelector('#catalog-count').textContent = `${shown.length} ürün`;
  document.querySelector('#product-grid').innerHTML = renderCatalogCards(activeFilter);
}
function openProduct(id) {
  const p = products.find(p => p.id === id);
  if (!p) return;
  if (!pageProduct) { location.href = productPath(id, homeBase); return; }
  const detailRoot = document.querySelector('#product-detail');
  if (!detailRoot.querySelector('#selection-form')) detailRoot.innerHTML = renderProductConfig(p, homeBase);
  if (p.id === 'menu') { bindMenuModels(detailRoot.querySelector('form')); return; }
  if (photoProductIds.includes(p.id)) {
    const root = document.querySelector('#product-detail');
    root.classList.add('photo-product-config');
    root.querySelector('.detail-media').before(root.querySelector('.detail-content'));
  }
  const form = document.querySelector('#selection-form');
  const summary = form.querySelector('.selection-summary');
  const currentSelection = () => makeSelection(p.id, {
    quantity: Number(form.elements.quantity.value),
    ...syncOptions(form)
  });
  let lastMethod = 'hybrid';
  const thumbs = document.querySelectorAll('[data-google-connection]');
  for (const button of thumbs) button.onclick = () => {
    form.elements.connection.value = button.dataset.googleConnection;
    sync();
  };
  const sync = () => {
    const {connection} = syncOptions(form);
    if (connection !== lastMethod) {
      document.querySelector('#detail-card-art').innerHTML = cardMockup(p,{connection,placement:'detail',loading:'eager'});
      for (const button of thumbs) button.setAttribute('aria-pressed', String(connection === button.dataset.googleConnection));
      lastMethod = connection;
    }
    const quantity = Number(form.elements.quantity.value);
    document.querySelector('.detail-price strong').textContent = formatCardPrice(cardUnitMinor({changePack:!form.elements.changePack.disabled}));
    summary.textContent = Number.isInteger(quantity) && quantity > 0 && quantity <= 1000
      ? quantity + ' adet · ' + formatCardPrice(cardUnitMinor({changePack:!form.elements.changePack.disabled}) * quantity)
      : 'Adedi kontrol edin';
  };
  form.addEventListener('input', sync);
  sync();
  form.querySelector('#selection-submit').disabled = false;
  form.querySelector('#selection-help').addEventListener('click', () => {
    try {
      const selection = currentSelection();
      document.querySelector('#selection-error').textContent = '';
      openContact(describeSelection(selection));
    } catch (error) { document.querySelector('#selection-error').textContent = error.message; }
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    try {
      const selection = currentSelection();
      cart = addToCart(cart, selection);
      document.querySelector('#selection-error').textContent = '';
      renderCart();
      emitPreviewEvent('cart_add', p.id, selection);
      showDialog('cart-dialog');
      notify('Seçiminiz önizleme sepetine eklendi.');
    } catch (error) { document.querySelector('#selection-error').textContent = error.message; }
  });
  form.querySelectorAll('[data-quantity-step]').forEach(button => button.addEventListener('click', () => {
    const input = form.querySelector('#quantity');
    input.value = Math.min(1000, Math.max(1, (Number(input.value) || 1) + Number(button.dataset.quantityStep)));
    sync();
  }));

}
function updateCartCount() {
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  document.querySelector('#cart-count').textContent = count;
  document.querySelector('#cart-title-count').textContent = count ? `(${count})` : '';
  document.querySelector('.cart-trigger').setAttribute('aria-label', count ? `Sepeti aç, ${count} kart` : 'Sepeti aç');
}
function renderCart() {
  saveCart();
  updateCartCount();
  const content = document.querySelector('#cart-content');
  if (!cart.length) {
    content.innerHTML = `<div class="empty-cart"><span>${icon('bag')}</span><h3>İlk kartınızla başlayalım.</h3><p>Henüz bir ürün seçmediniz. Kartları inceleyip seçeneklerinizi burada görebilirsiniz.</p><a class="button primary" href="${homeBase}#urunler" data-cart-browse>Kartları incele ${icon('arrow')}</a></div>`;
    content.querySelector('[data-cart-browse]').addEventListener('click', () => document.querySelector('#cart-dialog').close());
    return;
  }
  content.innerHTML = `${liveCheckout ? "" : `<p class="cart-preview-note">Bu bir önizleme sepetidir; sipariş veya ödeme oluşturmaz.</p>`}<div class="cart-items">${cart.map(item => {
    const p = products.find(p => p.id === item.productId);
    return `<article class="cart-item"><div class="cart-thumb cart-product-photo">${cardMockup(p, { connection: item.connection, material: item.material, placement: 'cart' })}</div><div class="cart-item-info"><h3>${p.name}</h3><p>${connectionLabels[item.connection]} · ${linkLabels[item.linkType]}</p>${item.changePack ? "<p>3 QR adresi değişikliği paketi</p>" : ""}${item.menuType ? `<p>${menuLabels[item.menuType]}</p>` : ''}<span class="cart-item-price">${item.quantity} adet · ${formatCardPrice(cardUnitMinor(item)*item.quantity)}</span><div class="cart-item-actions"><label>Adet <input type="number" min="1" max="1000" step="1" value="${item.quantity}" data-cart-quantity="${item.key}" aria-label="${p.name} adedi"></label><button class="remove-item" data-remove="${item.key}" aria-label="${p.name} sepetten kaldır">${icon('trash')} Kaldır</button></div><p class="cart-line-error" role="status" hidden></p></div></article>`;
  }).join('')}</div><div class="cart-summary"><div><span>Ürün toplamı</span><strong data-cart-subtotal>${formatCardPrice(cardSubtotalMinor(cart))}</strong></div><div><span>Kargo</span><span data-cart-shipping>${shippingPreview(cardSubtotalMinor(cart))}</span></div><p>Ek hizmetler dahil 2.000 TL ve üzeri siparişlerde kargo ücretsiz.</p>${liveCheckout ? `<a class="button primary" href="${homeBase}siparis/?misafir=1">Siparişe devam et ${icon('arrow')}</a>` : `<a class="button primary" href="${homeBase}hesabim/?devam=siparis">Sipariş hazırlığına devam et ${icon('arrow')}</a><button class="button disabled-purchase" disabled>Satın al · Satış henüz açık değil ${icon('shield')}</button>`}</div><button class="button outline continue-shopping" data-close>Ürünleri incelemeye devam et</button>`;
  content.querySelectorAll('[data-remove]').forEach((button, index) => button.addEventListener('click', () => {
    cart = cart.filter(item => item.key !== button.dataset.remove);
    renderCart();
    const buttons = content.querySelectorAll('[data-remove]');
    (buttons[Math.min(index, buttons.length - 1)] || content.querySelector('[data-cart-browse]')).focus();
    notify('Ürün sepetten kaldırıldı.');
  }));
  for (const input of content.querySelectorAll('[data-cart-quantity]')) {
    const row = input.closest('.cart-item');
    const error = row.querySelector('.cart-line-error');
    const update = event => {
      const key = input.dataset.cartQuantity;
      const item = cart.find(line => line.key === key);
      try {
        cart = changeQuantity(cart, key, input.valueAsNumber);
        saveCart();
        updateCartCount();
        row.querySelector('.cart-item-price').textContent = input.valueAsNumber + ' adet · ' + formatCardPrice(cardUnitMinor(item) * input.valueAsNumber);
        content.querySelector('[data-cart-subtotal]').textContent = formatCardPrice(cardSubtotalMinor(cart));
        content.querySelector('[data-cart-shipping]').textContent = shippingPreview(cardSubtotalMinor(cart));
        error.hidden = true;
        input.removeAttribute('aria-invalid');
      } catch (reason) {
        error.hidden = false;
        error.textContent = reason.message;
        input.setAttribute('aria-invalid', 'true');
        if (event.type === 'change') {
          input.value = item.quantity;
          input.removeAttribute('aria-invalid');
          error.textContent += ` Adet ${item.quantity} olarak korundu.`;
        }
      }
    };
    input.addEventListener('input', update);
    input.addEventListener('change', update);
  }
}
function openContact(selection = '') {
  document.querySelector('#whatsapp-link').href = contactUrl(selection ? `Merhaba, şu seçim için bilgi ve teklif almak istiyorum: ${selection}` : '');
  document.querySelector('#contact-selection').textContent = selection;
  document.querySelector('#contact-selection').hidden = !selection;
  if (!document.querySelector('#contact-dialog').open) showDialog('contact-dialog');
}
if (!pageProduct) {
const homePhoto = document.querySelector('.hero-scene');
homePhoto.classList.add('hero-product-photo');
if (!homePhoto.querySelector('img')) homePhoto.innerHTML = `<figure>${googleCardImage('hybrid', 'clear', './', { placement: 'hero', priority: true })}<figcaption>Google Yorum Kartı <span>Kartı incele →</span></figcaption></figure>`;
if (!document.querySelector('#product-grid').children.length) renderCatalog();
document.querySelector('#baglanti').insertAdjacentHTML('beforeend', `<div class="connection-demo"><div class="demo-intro"><span class="eyebrow">KÜÇÜK BİR ÖRNEK</span><h3>Kart aynı. Hedef farklı.</h3><p>Bir hedef seçerek değiştirilebilir bağlantının mantığını görün.</p></div><div class="demo-route"><div class="demo-source">${icon('qr')}<span>Kartınızdaki<br><strong>sabit adres</strong></span></div><span class="demo-arrow">${icon('arrow')}</span><div id="demo-destination" class="demo-destination" role="status">${icon('globe')}<span>Google<br><strong>Yorum sayfanız</strong></span></div></div><div class="demo-buttons" role="group" aria-label="Örnek bağlantı hedefi"><button class="active" data-demo-target="google" aria-pressed="true">Google yorum</button><button data-demo-target="instagram" aria-pressed="false">Instagram</button><button data-demo-target="menu" aria-pressed="false">Dijital menü</button></div><p class="demo-footnote">Etkileşimli anlatım örneğidir. Gerçek kart bağlantısı değiştirilmez.</p></div>`);
document.querySelectorAll('[data-demo-target]').forEach(button => button.addEventListener('click', () => {
  const target = {google: ['globe', 'Google', 'Yorum sayfanız'], instagram: ['instagram', 'Instagram', 'İşletme profiliniz'], menu: ['menu', 'Dijital menü', 'Menü sayfanız']}[button.dataset.demoTarget];
  document.querySelector('#demo-destination').innerHTML = `${icon(target[0])}<span>${target[1]}<br><strong>${target[2]}</strong></span>`;
  document.querySelectorAll('[data-demo-target]').forEach(b => { b.classList.toggle('active', b === button); b.setAttribute('aria-pressed', String(b === button)); });
}));
} else {
  openProduct(pageProduct);
  emitPreviewEvent('product_view', pageProduct);
}
document.querySelector('#year').textContent = new Date().getFullYear();
renderCart();

hydrate();
document.addEventListener('click', e => {
  const filter = e.target.closest('[data-filter]');
  if (filter) {
    activeFilter = filter.dataset.filter;
    document.querySelectorAll('[data-filter]').forEach(button => { button.classList.toggle('active', button === filter); button.setAttribute('aria-pressed', button === filter ? 'true' : 'false'); });
    renderCatalog();
    return;
  }
  if (e.target.closest('[data-contact]')) openContact();
  const copyButton = e.target.closest('[data-copy-demo]');
  if (copyButton) {
    const status = document.querySelector('[data-copy-status]');
    navigator.clipboard?.writeText('Örnek İşletme — Gerçek hesap bilgisi değildir.').then(() => { status.textContent = 'Örnek metin kopyalandı. Gerçek IBAN içermez.'; }).catch(() => { status.textContent = 'Kopyalama kullanılamıyor. Bu yalnızca bir gösterimdir.'; });
    if (!navigator.clipboard) status.textContent = 'Kopyalama bu tarayıcıda kullanılamıyor. Bu yalnızca bir gösterimdir.';
  }
  const closeButton = e.target.closest('[data-close]');
  if (closeButton) closeButton.closest('dialog').close();
});
document.querySelector('.cart-trigger').addEventListener('click', () => { renderCart(); showDialog('cart-dialog'); });
const mobileMenuButton = document.querySelector('.mobile-menu-button');
const mobileNav = document.querySelector('#mobile-nav');
function setMenuOpen(open) {
  mobileNav.hidden = !open;
  mobileMenuButton.setAttribute('aria-expanded', String(open));
  mobileMenuButton.setAttribute('aria-label', open ? 'Menüyü kapat' : 'Menüyü aç');
}
mobileMenuButton.addEventListener('click', () => setMenuOpen(mobileNav.hidden));
document.addEventListener('click', event => {
  if (!mobileNav.hidden && (!mobileNav.contains(event.target) || event.target.closest('a')) && !mobileMenuButton.contains(event.target)) setMenuOpen(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !mobileNav.hidden) {
    setMenuOpen(false);
    mobileMenuButton.focus();
  }
});
matchMedia('(max-width: 820px)').addEventListener('change', () => setMenuOpen(false));
document.querySelectorAll('dialog').forEach(dialog => {
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (!document.querySelector('dialog[open]')) document.body.classList.remove('dialog-open');
    if (dialog.id === 'product-dialog' && location.hash.startsWith('#urun/')) history.replaceState(null, '', '#urunler');
  });
});
document.querySelectorAll('details').forEach(details => details.addEventListener('toggle', () => {
  if (!details.open) return;
  const content = details.querySelector(':scope > .compact-menu-options, :scope > p');
  revealFeedback(content);
}));
function routeProduct() {
  if (!pageProduct && location.hash.startsWith('#urun/')) {
    const id = location.hash.slice(6);
    if (products.some(p => p.id === id)) location.replace(productPath(id) + location.search);
  }
}
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  try { cart = restoreCart(sessionStorage.getItem('nfc-preview-cart')); } catch { return; }
  renderCart();
});
window.addEventListener('hashchange', routeProduct);
routeProduct();

fetch("/api/status").then(response=>response.ok?response.json():null).then(status=>{
  if (status?.salesEnabled !== true) return;
  liveCheckout = true;
  document.querySelectorAll(".preview-bar").forEach(bar=>bar.hidden=true);
  renderCart();
}).catch(()=>{});
