import {cardOptions,syncOptions} from './card-options.js';
import {connectionLabels,linkLabels} from './shop.js';
import { responsiveImage } from './responsive-image.js';
import { contactUrl, menuLabels } from './shop.js';

export const menuModels = [
  { id: 'menu-masa', title: 'Menü + Masa Numarası', description: 'Solda dijital menü, sağda masa numaranız.' },
  { id: 'menu-google-masa', title: 'Menü + Masa Numarası + Google Yorum', description: 'Ortada masa numaranız, iki yanında menü ve Google yorum alanları.' },
];

export function modelImage(model, base, options = {}) {
  return responsiveImage(`${base}images/menu/${model.id}.webp`, model.title + ', yatay pleksi masa kartı', options);
}

export function renderMenuModels(base) {
  return `<form id="selection-form" class="menu-model-form"><fieldset><legend>Masa kartınızı seçin</legend><div class="menu-model-grid">${menuModels.map((m,i) => `<label class="menu-model"><input type="radio" name="model" value="${m.id}" ${i===0?'checked':''}>${modelImage(m,base,{priority:i===0,loading:'eager'})}<span class="model-copy"><strong>${m.title}</strong><small>${m.description}</small></span></label>`).join('')}</div></fieldset><p class="menu-model-price"><strong>350 TL / kart</strong><span>Sipariş üzerine üretim</span></p>${cardOptions}<div class="menu-inquiry"><label>Menü hizmeti<select name="menuType">${Object.entries(menuLabels).map(([v,t]) => `<option value="${v}">${t}</option>`).join('')}</select></label><label>Adet<input name="quantity" type="number" min="1" max="1000" value="1" required></label><button class="button primary" type="submit">WhatsApp ile teklif al</button></div></form>`;
}

export function bindMenuModels(form) {
  form.addEventListener('input',()=>syncOptions(form));
  syncOptions(form);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(form);
    const model = menuModels.find(m => m.id === data.get('model'));
    window.open(contactUrl(`Merhaba, ${model.title} için teklif almak istiyorum. ${connectionLabels[data.get("connection")]} · ${linkLabels[data.get("linkType") || "static"]}${data.has("changePack")?" · 3 değişiklik paketi (+50 TL/kart)":""} · Sipariş üzerine üretim · ${menuLabels[data.get('menuType')]} · ${data.get('quantity')} adet.`), '_blank', 'noopener,noreferrer');
  });
  document.querySelectorAll('[data-menu-choice]').forEach(button => button.addEventListener('click', () => {
    form.elements.menuType.value = button.dataset.menuChoice;
    form.elements.menuType.focus();
  }));
}
