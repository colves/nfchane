// Keep inactive fields in memory so reducing the count never erases a draft.
export function bindTargets(section,item,index,onQuantity) {
  const first = section.querySelector('[type=url]');
  const anchor = first?.closest('label') || section.querySelector('.prep-fields label');
  anchor.insertAdjacentHTML('beforebegin', `<label class="prep-field">Adet<input type="number" min="1" max="1000" required value="${item.quantity}" data-count></label>`);
  const count = section.querySelector('[data-count]');
  if (first) anchor.insertAdjacentHTML('beforebegin', `<fieldset class="full target-choice">
    <legend>Bağlantı seçimi</legend>
    <label><input type="radio" name="mode-${index}" value="same" checked>Tüm kartlarda aynı bağlantı</label>
    <label><input type="radio" name="mode-${index}" value="each">Her kart için ayrı bağlantı</label></fieldset>`);
  const mode = section.querySelector('.target-choice');
  const title = anchor.firstChild.textContent;
  const extra = [];
  function sync() {
    if (!mode) return;
    mode.hidden = item.quantity === 1;
    const each = mode.querySelector('[value=each]').checked;
    anchor.firstChild.textContent = each ? 'Kart 1 · '+title : title;
    const needed = each ? item.quantity-1 : 0;
    while (extra.length < needed) {
      const label = document.createElement('label');
      label.className = 'prep-field full';
      label.textContent = 'Kart '+(extra.length+2)+' · '+title;
      const input = first.cloneNode(false);
      input.value = '';
      input.name = 'destination-'+index+'-'+extra.length;
      label.append(input);
      (extra.at(-1)?.parentElement || anchor).after(label);
      extra.push(input);
    }
    extra.forEach((input,i)=>{input.disabled = input.parentElement.hidden = i >= needed;});
  }
  count.addEventListener('input',()=>{
    if (!count.validity.valid) return;
    item.quantity = count.valueAsNumber;
    section.querySelector('h3').textContent = section.querySelector('h3').textContent.replace(/\d+ adet$/,item.quantity+' adet');
    sync();
    onQuantity();
  });
  mode?.addEventListener('change',sync);
  sync();
  return () => {
    if (!first) return {};
    if (item.quantity === 1 || !mode.querySelector('[value=each]').checked) return {targetUrl:first.value};
    return {targetUrls:[first,...extra.slice(0,item.quantity-1)].map(input=>input.value)};
  };
}
