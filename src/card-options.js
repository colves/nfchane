export const cardOptions = `<fieldset class="card-choice"><legend>Okutma yöntemi</legend>
<div class="radio-cards"><label class="radio-card"><input type="radio" name="connection" value="hybrid" checked>QR + NFC</label>
<label class="radio-card"><input type="radio" name="connection" value="nfc">Yalnız NFC</label></div></fieldset>
<fieldset class="card-choice" data-links><legend>QR bağlantı türü</legend>
<div class="radio-cards"><label class="radio-card"><input type="radio" name="linkType" value="static" checked>Sabit bağlantı</label>
<label class="radio-card"><input type="radio" name="linkType" value="dynamic">Dinamik QR</label></div></fieldset>
<p class="field-note" data-choice-note></p>
<div class="radio-card" data-pack><input type="hidden" name="changePack" value="included">3 QR adresi değişikliği dahil · +50 TL / kart</div>`;

export function syncOptions(form) {
  const {connection, linkType, changePack} = form.elements;
  const nfc = connection.value === 'nfc';
  form.querySelector('[data-links]').disabled = nfc;
  if (nfc) linkType.value = 'static';
  const dynamic = linkType.value === 'dynamic';
  changePack.disabled = form.querySelector('[data-pack]').hidden = !dynamic;
  form.querySelector('[data-choice-note]').textContent = nfc ? 'Yalnız NFC ile sabit bağlantı kullanılır.' :
    dynamic ? 'Basılı QR aynı kalır. Adres değişikliği için WhatsApp’tan bize yazabilirsiniz.' : 'Baskıdan sonra QR adresi değiştirilemez.';
  return {connection:connection.value, linkType:linkType.value, changePack:dynamic};
}
