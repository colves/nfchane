import {api,esc} from './preparation.js';
import {cardTarget} from './card-target.js';
import {dynamicQrChangeLimit} from './card-pricing.js';

import {cardProducts,cardMethods,printedUrl} from './card-series.js';
const options = values => Object.entries(values).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
const endpoint = '/api/admin/cards';
const targetField = '<label class="prep-field">Onaylanan son adres<input type="url" name="target" required maxlength="2048" placeholder="https://"></label>';
const historyDate = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul'
});

function renderTargetHistory(card) {
  const history = card.targetHistory ?? [];
  const recordedChanges = history.filter(entry => entry.previousTarget && entry.target && !entry.adminCorrection).length;
  const missingChanges = card.changes - recordedChanges;
  const entries = history.map(({previousTarget,target,changedAt,adminCorrection})=>`
    <li><strong>${!target ? 'Hedef adresi silindi' : adminCorrection ? 'Yönetici düzeltmesi' : previousTarget ? 'Hedef değişikliği' : 'Hedef ataması'}</strong> · <time datetime="${esc(changedAt)}">${esc(historyDate.format(new Date(changedAt)))}</time>
      ${previousTarget ? `<p>Önceki adres · ${esc(previousTarget)}</p>` : ''}
      ${target ? `<p>Yeni adres · ${esc(target)}</p>` : ''}
    </li>`).join('');
  return `<section class="prep-item">
    <h3>Hedef geçmişi</h3>
    ${missingChanges > 0 ? `<p class="prep-small">${missingChanges} değişiklik geçmiş kaydı başlamadan önce yapıldı.</p>` : ''}
    ${entries ? `<ol class="prep-events">${entries}</ol>` : '<p class="prep-small">Henüz kayıtlı hedef geçmişi yok.</p>'}
  </section>`;
}

function download(data,type,name) {
  const link = document.createElement('a');
  link.download = name;
  link.href = URL.createObjectURL(new Blob([data],{type}));
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

export async function showCards(container) {
  const panel = document.createElement('div');
  container.replaceChildren(panel);
  panel.className = 'prep-detail';
  panel.innerHTML = `<section class="prep-panel"><h2>Kart bağlantıları</h2>
    <form data-reserve><div class="prep-fields"><label class="prep-field">Ürün<select name="product">${options(Object.fromEntries(Object.entries(cardProducts).filter(([id])=>id!=='menu')))}</select></label><label class="prep-field">Yöntem<select name="method">${options({nfcqr:cardMethods.nfcqr})}</select></label><label class="prep-field">Adet<input type="number" min="1" max="100" value="1" name="count" required></label></div><label><input type="checkbox" name="sample"> Deneme serisi (stok numarası kullanmaz)</label><p>Her fiziksel kart ayrı numara alır. Hedefi baskıdan sonra atayabilirsiniz.</p><button class="button primary">Baskı serisi oluştur</button></form><div data-result></div></section><details class="prep-panel"><summary>Kişiye özel doğrudan sabit kart hazırla</summary><form data-create>
    ${targetField}<label><input type="checkbox" required> Son adresi kontrol ettim.</label>
    <div class="prep-actions"><button class="button primary">Kartı hazırla</button></div></form></details>
    <section class="prep-panel"><h2>Kayıtlı kartlar</h2><form data-find><label class="prep-field">Ürün veya seri numarasıyla ara<input type="search" placeholder="Google, Instagram veya google/nfcqr/qr1" name="reference" maxlength="64"></label><div class="prep-actions"><button class="button outline">Listele</button></div></form>
    <div data-list class="prep-actions"></div></section><p data-notice role="status"></p><section data-detail class="prep-panel" tabindex="-1" hidden></section>`;

  const detail = panel.querySelector('[data-detail]');
  const notice = panel.querySelector('[data-notice]');
  const list = panel.querySelector('[data-list]');
  let current, printUrl;
  function render(card,staticUrl) {
    current = card;
    printUrl = card ? printedUrl(card.code) : staticUrl;
    const target = card ? card.target : staticUrl;
    const fixed = card?.mode === 'static';
    const canAssignTarget = card?.active && (!card.target ||
      (card.mode === 'dynamic' && card.changes < dynamicQrChangeLimit));
    const corrections = card?.targetHistory?.filter(entry => entry.adminCorrection).length ?? 0;
    detail.hidden = false;
    detail.innerHTML = `<h2>${card ? esc(card.reference) : 'Sabit kart'}</h2>
      <p>${target ? `<strong>${fixed ? 'Kilitli hedef adresi' : 'Hedef adresi'}</strong><br><a href="${esc(target)}" target="_blank" rel="noopener noreferrer">${esc(target)}</a>` : 'Kart henüz etkinleştirilmedi.'}</p>
      ${!card || card.active ? `<label class="prep-field">QR ve NFC’ye yazılacak adres<input readonly value="${esc(printUrl)}"></label>
      <div class="prep-actions"><button class="button outline" data-copy>Adresi kopyala</button><button class="button primary" data-download>QR indir (SVG)</button></div>` : ''}
      ${card ? `<p>${card.active ? (target ? 'Etkin' : 'Baskıya hazır') : 'Devre dışı'} · ${card.mode==='dynamic-basic' ? 'Dinamik QR (paketsiz)' : card.mode==='dynamic' ? 'Dinamik QR (paketli)' : card.mode==='static' ? 'Sabit hedef kilitli' : 'İlk atama bekleniyor'}</p>
      <p><strong>${card.changes + corrections} hedef değişikliği</strong>${card.mode==='dynamic' ? ` · ${dynamicQrChangeLimit-card.changes} hak kaldı` : ''}</p>` : ''}
      ${card?.active ? `<button class="button outline" data-batch="${esc(card.batch)}">Baskı serisini indir</button>` : ''}
      ${canAssignTarget ? `<form data-edit>${card.target ? '' : '<label class="prep-field">Bağlantı türü<select name="mode"><option value="static">Sabit · Hedef kilitlenir</option><option value="dynamic-basic">Dinamik QR · Paketsiz</option><option value="dynamic">Dinamik QR · 3 değişiklik hakkı</option></select></label>'}${targetField}<label><input type="checkbox" required> Son adresi kontrol ettim.</label><div class="prep-actions"><button class="button outline">${target?'Hedefi güncelle':'Hedefi ata'}</button></div></form>` : ''}
      ${card?.active && fixed ? `<details class="prep-actions">
        <summary>Yönetici olarak hedefi düzelt</summary>
        <form data-edit data-correction>
          ${targetField}
          <p class="prep-small">Aynı QR yeni adrese yönlenir. Düzeltme kartın geçmişine kaydedilir.</p>
          <div class="prep-actions"><button class="button outline">Düzeltmeyi kaydet</button></div>
        </form>
      </details>` : ''}
      ${card?.active ? `
      <div class="prep-actions">${target ? '<button class="button outline" data-reset-target>Mevcut adresi sil</button>' : ''}<button class="text-link" data-disable>Kartı devre dışı bırak</button></div>` : ''}
      ${card ? renderTargetHistory(card) : ''}`;
    const input = detail.querySelector('[name=target]');
    if (input) input.value = target;
  }
  let listedReference, nextPage;
  async function refresh(append = false) {
    const ref = panel.querySelector('[data-find] [name=reference]').value.trim();
    append = append && listedReference === ref && nextPage != null;
    const params = new URLSearchParams({reference:ref,paged:'1'});
    if (append) params.set('before',nextPage);
    const {items:rows,next} = await api(endpoint+'?'+params);
    listedReference = ref;
    nextPage = next;
    const buttons = rows.map(row=>`<button class="button outline" data-open="${esc(row.code)}">${esc(row.reference)}${row.active ? '' : ' · Kapalı'}</button>`).join('');
    list.querySelector('[data-more]')?.remove();
    if (!append) list.replaceChildren();
    list.insertAdjacentHTML('beforeend',buttons);
    if (!list.childElementCount) list.innerHTML = '<p>Kart bulunamadı.</p>';
    if (next) list.insertAdjacentHTML('beforeend','<button class="button outline" data-more>Daha fazla göster</button>');
  }
  let pendingBatch, busy = false;
  async function perform(work) {
    if (busy) return;
    busy = true;
    notice.textContent = '';
    try { await work(); } catch (error) { notice.textContent = error.message; }
    finally { busy = false; }
  }
  panel.addEventListener('submit',event=>{
    event.preventDefault();
    const form = event.target;
    perform(async()=>{
      if (form.matches('[data-find]')) return refresh();
      const data = Object.fromEntries(new FormData(form));
      if (form.matches('[data-reserve]')) {
        const signature = JSON.stringify(data);
        if (pendingBatch?.signature !== signature) pendingBatch = {signature,id:crypto.randomUUID()};
        const rows = await api(endpoint,{method:'POST',data:{...data,sample:data.sample==='on',count:Number(data.count),batch:pendingBatch.id}});
        pendingBatch = null;
        panel.querySelector('[data-result]').innerHTML = `<p>${esc(rows[0].reference)} – ${esc(rows.at(-1).reference)}</p><button class="button outline" data-batch="${esc(rows[0].batch)}">${rows.length} kartın baskı paketini indir</button>`;
        await refresh();
        return;
      }
      const target = cardTarget(data.target);
      if (form.matches('[data-edit]')) {
        const correction = form.hasAttribute('data-correction');
        if (!current.target && data.mode!=='dynamic' && !confirm('Bu adres ilk atamadan sonra kilitlenecek. Onaylıyor musunuz?')) return;
        if (current.target && target !== current.target && !confirm(correction
          ? 'Kilitli hedef adresi yönetici olarak değiştirilsin mi?'
          : 'Kartın hedefi değiştirilsin mi? Bir değişiklik hakkı kullanılacak.')) return;
        const action = correction ? 'correct-static-target' : 'target';
        render(await api(endpoint+'/'+current.code,{method:'PATCH',data:{action,version:current.version,target,mode:data.mode}}));
        if (correction) notice.textContent = 'Kilitli hedef adresi kaydedildi.';
      } else render(null,target);
      detail.scrollIntoView({block:'nearest'});
    });
  });
  panel.addEventListener('click',event=>{
    const button = event.target.closest('button');
    if (!button || button.form) return;
    perform(async()=>{
      if (button.hasAttribute('data-more')) return refresh(true);
      if (button.hasAttribute('data-open')) {
        render(await api(endpoint+'/'+button.dataset.open));
        detail.focus({preventScroll:true});
        detail.scrollIntoView({block:'start'});
      }
      if (button.hasAttribute('data-copy')) {
        await navigator.clipboard.writeText(printUrl);
        notice.textContent = 'Kart adresi kopyalandı.';
      }
      if (button.hasAttribute('data-batch')) {
        const rows = await api(endpoint+'?batch='+encodeURIComponent(button.dataset.batch));
        if (!rows.length) throw new Error('Baskı serisi bulunamadı.');
        const {printBatch} = await import('./card-print.js');
        download(await printBatch(rows),'application/zip',rows[0].reference.replaceAll('/','-')+'-seri.zip');
      }
      if (button.hasAttribute('data-download')) {
        const {cardSvg} = await import('./card-print.js');
        download(await cardSvg(printUrl),'image/svg+xml',(current?.reference.replaceAll('/','-') || 'sabit-kart')+'.svg');
      }
      if (button.hasAttribute('data-reset-target') && confirm('Mevcut hedef adresi silinsin mi? Yeni bir hedef atayana kadar QR okutulduğunda kart numarası gösterilecek.')) {
        render(await api(endpoint+'/'+current.code,{method:'PATCH',data:{action:'reset-target',version:current.version}}));
        notice.textContent = 'Hedef adresi silindi. QR artık kart numarasını gösteriyor.';
        detail.focus();
      }
      if (button.hasAttribute('data-disable') && confirm('Basılı kartın yönlendirmesi kalıcı olarak kapatılsın mı?')) {
        render(await api(endpoint+'/'+current.code,{method:'PATCH',data:{action:'disable',version:current.version}}));
        await refresh();
      }
    });
  });
  await perform(refresh);
}
