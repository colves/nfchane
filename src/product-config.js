import {cardOptions} from './card-options.js';
import { renderMenuModels } from './menu-models.js';
import { icon } from './icons.js';
import { renderCardMedia } from './product-media.js';
import { instagramCardGallery } from './instagram-card-assets.js';
import { connectionLabels, menuLabels, contactUrl, sizeLabels } from './shop.js';
import { baseCardMinor, dynamicQrMinor, dynamicQrChangeLimit, formatCardPrice } from './card-pricing.js';
export const photoProductIds = ['google','instagram','whatsapp','ilan','web','iban','menu'];
export function renderProductConfig(p, base = '../../') {
  if (p.id === 'menu') return renderMenuModels(base);
  const heading = `<div class="dialog-top product-dialog-heading"><span class="eyebrow">KARTINIZI ŞEKİLLENDİRİN</span><a class="text-link" href="../../#urunler">Tüm kartlar ${icon('arrow')}</a></div>`;
const media = `<div class="detail-media"><div class="detail-card-art art-${p.tone}" id="detail-card-art">${renderCardMedia(p, { base, placement: 'detail', loading: 'eager', priority: true })}</div><div class="detail-caption">Örnek ürün görseli</div><div class="detail-specs"><span>${icon('square')}${sizeLabels['9.4x9.4']}</span><span>${icon('layers')}Şeffaf pleksi · 2 mm</span><span>${icon('attach')}Çift taraflı bant</span><span>${icon('corner')}Yuvarlatılmış kenar · UV baskı</span></div>${p.id === 'instagram' ? instagramCardGallery(base, ["hybrid","nfc"]) : ''}</div>`;
  const content = `<div class="detail-content"><h2 id="product-title">${p.id === 'google' ? 'Kart seçenekleri' : p.name}</h2><p class="detail-price" aria-live="polite" aria-atomic="true"><strong>${formatCardPrice(baseCardMinor)}</strong> / kart</p><form id="selection-form">${cardOptions}<div class="quantity-line"><label class="field-label" for="quantity">Adet</label><div class="quantity-control"><button type="button" data-quantity-step="-1" aria-label="Adedi azalt">${icon('minus')}</button><input id="quantity" name="quantity" type="number" inputmode="numeric" value="1" min="1" max="1000" step="1" required><button type="button" data-quantity-step="1" aria-label="Adedi artır">${icon('plus')}</button></div></div><p id="selection-error" class="error-message" role="alert"></p><div class="selection-summary" role="status">${sizeLabels['9.4x9.4']} · Şeffaf pleksi · QR + NFC · Dinamik QR · 1 adet</div><button type="button" class="text-link selection-help" id="selection-help">${icon('message')} Bu seçim hakkında WhatsApp’tan sor</button><div class="detail-actions"><button type="submit" id="selection-submit" class="button primary" disabled>Seçimi sepette incele ${icon('bag')}</button><button type="button" class="button disabled-purchase" disabled>Satın al</button></div><p class="preview-note">Önizleme sepetidir; sipariş veya ödeme oluşturmaz.</p></form></div>`;
  return `${p.id === 'google' ? '' : heading}<div class="product-detail-grid">${photoProductIds.includes(p.id) ? content + media : media + content}</div>`;
}
