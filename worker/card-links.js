import {cardProducts,cardMethods} from '../src/card-series.js';
import {cardTarget} from '../src/card-target.js';
import {dynamicQrChangeLimit} from '../src/card-pricing.js';

const codePattern = /^[a-f0-9]{32}$/;
const batchPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const headers = {'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'X-Robots-Tag':'noindex, nofollow', 'X-Content-Type-Options':'nosniff'};
const json = (data,status=200) => Response.json(data,{status,headers});
const failure = (message,status) => json({error:message},status);
const fields = 'code, reference, target, mode, changes, active, version, batch';
const registry = env => env.CARD_LINKS.get(env.CARD_LINKS.idFromName('nfchane-physical-cards-v1'));

function page(request,status,title,detail) {
  const html = `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · NFCHane</title><main><h1>${title}</h1><p>${detail}</p><a href="/">NFCHane ana sayfa</a></main></html>`;
  return new Response(request.method === 'HEAD' ? null : html,{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"}});
}

function pendingCardPage(request,reference) {
  const parts = /^(test\/)?([a-z]+)\/([a-z]+)\/qr([1-9]\d*)$/.exec(reference || '');
  if (!parts || !Object.hasOwn(cardProducts,parts[2]) || !Object.hasOwn(cardMethods,parts[3])) {
    return page(request,200,'Kart henüz etkinleştirilmedi','Hedef atandıktan sonra aynı QR kodunu tekrar okutabilirsiniz.');
  }
  const [,sample,product,method,number] = parts;
  const title = `${sample ? 'Deneme kartı' : 'Kart'} No. ${number.padStart(2,'0')}`;
  return page(request,200,title,`${cardProducts[product]} · ${cardMethods[method]}<br>Kart henüz etkinleştirilmedi.`);
}

export async function resolveCard(request,env) {
  if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
  const code = new URL(request.url).pathname.slice(3);
  if (codePattern.test(code)) {
    try {
      const result = await registry(env).fetch('https://registry/resolve/'+code);
      if (result.status === 204) return pendingCardPage(request,result.headers.get('X-Card-Reference'));
      if (result.ok) {
        const {target} = await result.json();
        return new Response(null,{status:302,headers:{...headers,Location:cardTarget(target)}});
      }
      if (result.status === 410) return page(request,410,'Kart devre dışı','Bu kartın bağlantısı kapatıldı. Kartı aldığınız işletmeyle iletişime geçebilirsiniz.');
      if (result.status !== 404) throw new Error();
    } catch {
      return page(request,503,'Bağlantı geçici olarak açılamıyor','Lütfen biraz sonra kartı tekrar okutun.');
    }
  }
  return page(request,404,'Kart bulunamadı','Adresi kontrol edin veya karttaki QR kodu yeniden okutun.');
}

// Only called after the existing verified administrator and same-origin checks.
export async function manageCards(request,env,readBody) {
  const url = new URL(request.url);
  const path = url.pathname.slice('/api/admin/cards'.length);
  const one = /^\/[a-f0-9]{32}$/.test(path);
  if (path && !one) return failure('Kart bulunamadı.',404);
  if (!(path ? ['GET','PATCH'] : ['GET','POST']).includes(request.method)) return failure('Yöntem desteklenmiyor.',405);
  const data = request.method === 'GET' ? undefined : await readBody(request);
  if (data !== undefined && (!data || typeof data !== 'object' || Array.isArray(data))) return failure('Kart bilgilerini kontrol edin.',400);
  return registry(env).fetch('https://registry/cards'+path+url.search,{
    method:request.method, ...(data ? {body:JSON.stringify(data)} : {})
  });
}

export class CardLinkRegistry {
  constructor(ctx) {
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS cards (
      code TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, target TEXT NOT NULL DEFAULT '',
      batch TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'pending',
      changes INTEGER NOT NULL DEFAULT 0 CHECK(changes BETWEEN 0 AND 3),
      active INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 1
    )`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS cards_batch ON cards(batch)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS sequences (series TEXT PRIMARY KEY,last_number INTEGER NOT NULL)');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS card_target_history (
      code TEXT NOT NULL, version INTEGER NOT NULL, previous_target TEXT,
      target TEXT NOT NULL, changed_at TEXT NOT NULL, admin_correction INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (code, version)
    )`);
    const historyColumns = [...this.sql.exec('PRAGMA table_info(card_target_history)')];
    if (!historyColumns.some(column => column.name === 'admin_correction')) {
      this.sql.exec('ALTER TABLE card_target_history ADD COLUMN admin_correction INTEGER NOT NULL DEFAULT 0');
    }
    this.removeRetiredGoogleQrCards();
  }
  removeRetiredGoogleQrCards() {
    this.sql.exec('CREATE TABLE IF NOT EXISTS card_registry_migrations (name TEXT PRIMARY KEY)');
    const migration = 'remove-retired-google-onlyqr-1-3';
    this.storage.transactionSync(() => {
      const [applied] = [...this.sql.exec('SELECT name FROM card_registry_migrations WHERE name=?',migration)];
      if (applied) return;
      const retired = 'active=0 AND reference IN (?,?,?)';
      const references = ['google/onlyqr/qr1','google/onlyqr/qr2','google/onlyqr/qr3'];
      this.sql.exec('DELETE FROM card_target_history WHERE code IN (SELECT code FROM cards WHERE '+retired+')',...references);
      this.sql.exec('DELETE FROM cards WHERE '+retired,...references);
      this.sql.exec('INSERT INTO card_registry_migrations(name) VALUES(?)',migration);
    });
  }
  batch(id) {
    return [...this.sql.exec('SELECT '+fields+' FROM cards WHERE batch=? ORDER BY rowid',id)];
  }
  reserve(data) {
    const {product,method,count,batch} = data;
    if (!Object.hasOwn(cardProducts,product) || !Object.hasOwn(cardMethods,method) ||
        !Number.isInteger(count) || count<1 || count>100 || !batchPattern.test(batch)) return failure('Ürün, yöntem ve 1–100 arasında adet seçin.',400);
    const series = (data.sample === true ? 'test/' : '')+product+'/'+method;
    const existing = this.batch(batch);
    if (existing.length) return existing.length===count && existing[0].reference.startsWith(series+'/')
      ? json(existing) : failure('Bu baskı serisi farklı seçeneklerle kaydedilmiş.',409);
    if (method !== 'nfcqr' || product === 'menu') return failure('Stok için QR + NFC kart seçin. Menü sipariş üzerine hazırlanır.',400);
    const {last_number:end} = [...this.sql.exec(`INSERT INTO sequences(series,last_number) VALUES(?,?)
      ON CONFLICT(series) DO UPDATE SET last_number=last_number+excluded.last_number RETURNING last_number`,series,count)][0];
    for (let n=end-count+1; n<=end; n++) {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), b=>b.toString(16).padStart(2,'0')).join('');
      this.sql.exec('INSERT INTO cards(code,reference,batch) VALUES(?,?,?)',code,series+'/qr'+n,batch);
    }
    return json(this.batch(batch),201);
  }
  search(input, before, paged) {
    const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('ı','i');
    const query = normalize(input.trim().replace(/^\/+/, ''));
    if (query.length > 64) return failure('Arama metni en fazla 64 karakter olabilir.',400);
    const clauses = [];
    const values = [];
    if (before !== null) {
      if (!/^\d{1,15}$/.test(before)) return failure('Geçersiz sayfa.',400);
      clauses.push('rowid < ?');
      values.push(Number(before));
    }
    if (/^(?:test\/)?[a-z]+\/[a-z]+\/qr\d+$/.test(query)) {
      clauses.push('reference = ?');
      values.push(query);
    } else {
      for (const term of query.split(/\s+/).filter(Boolean)) {
        const matches = ['instr(reference, ?) > 0'];
        values.push(term);
        for (const [key,label] of Object.entries({...cardProducts,...cardMethods})) {
          if (normalize(label).includes(term)) {
            matches.push("instr('/' || reference || '/', ?) > 0");
            values.push('/'+key+'/');
          }
        }
        clauses.push('('+matches.join(' OR ')+')');
      }
    }
    const where = clauses.length ? ' WHERE '+clauses.join(' AND ') : '';
    const rows = [...this.sql.exec('SELECT rowid AS position, '+fields+' FROM cards'+where+' ORDER BY rowid DESC LIMIT 51',...values)];
    const more = rows.length > 50;
    const page = rows.slice(0,50);
    const items = page.map(({position,...row})=>row);
    return paged ? json({items,next:more ? page.at(-1).position : null}) : json(items);
  }
  get(code) {
    return [...this.sql.exec('SELECT '+fields+' FROM cards WHERE code=?',code)][0];
  }
  detail(row) {
    const targetHistory = [...this.sql.exec(`SELECT previous_target AS previousTarget, target,
      changed_at AS changedAt, admin_correction AS adminCorrection
      FROM card_target_history WHERE code=? ORDER BY version DESC`,row.code)];
    return json({...row,targetHistory});
  }
  async fetch(request) {
    const url = new URL(request.url);
    const [,group,code] = url.pathname.split('/');
    if (group === 'resolve') {
      const row = this.get(code);
      if (!row || !row.active) return new Response(null,{status:row ? 410 : 404});
      return row.target ? json({target:row.target}) : new Response(null,{
        status:204,
        headers:{'X-Card-Reference':row.reference}
      });
    }
    if (group !== 'cards') return failure('Bulunamadı.',404);
    if (request.method === 'GET') {
      if (code) {
        const row = this.get(code);
        return row ? this.detail(row) : failure('Kart bulunamadı.',404);
      }
      if (url.searchParams.has('batch')) return json(this.batch(url.searchParams.get('batch')));
      return this.search(url.searchParams.get('reference') || '',url.searchParams.get('before'),url.searchParams.get('paged') === '1');
    }
    const data = await request.json();
    return this.storage.transactionSync(() => !code && request.method === 'POST' ? this.reserve(data) : this.save(code,data,request.method));
  }
  save(code,data,method) {
    const correction = data.action === 'correct-static-target';
    const reset = data.action === 'reset-target';
    const updatesTarget = data.action === 'target' || correction;
    if (method !== 'PATCH' || (!updatesTarget && !reset && data.action !== 'disable')) return failure('İşlem geçersiz.',400);
    let target = '';
    if (updatesTarget) {
      try { target = cardTarget(data.target); } catch (error) { return failure(error.message,400); }
    }
    const row = this.get(code);
    if (!row) return failure('Kart bulunamadı.',404);
    if (data.action === 'disable' && !row.active) return this.detail(row);
    if (!row.active) return failure('Bu kart devre dışı.',409);
    if (correction && (row.mode !== 'static' || !row.target)) return failure('Bu işlem, hedefi kilitli sabit kartlarda kullanılabilir.',409);
    if ((updatesTarget || reset) && target === row.target) return this.detail(row);
    if (data.version !== row.version) return failure('Kart başka bir işlemle güncellendi. Kartı tekrar açın.',409);
    if (data.action === 'disable') {
      this.sql.exec('UPDATE cards SET active=0,version=version+1 WHERE code=?',code);
    } else if (reset) {
      this.sql.exec("UPDATE cards SET target='',mode='pending',version=version+1 WHERE code=?",code);
    } else if (correction) {
      this.sql.exec('UPDATE cards SET target=?,version=version+1 WHERE code=?',target,code);
    } else if (!row.target) {
      if (!['static','dynamic-basic','dynamic'].includes(data.mode)) return failure('İlk atama için sabit veya dinamik bağlantı seçin.',400);
      this.sql.exec('UPDATE cards SET target=?,mode=?,version=version+1 WHERE code=?',target,data.mode,code);
    } else {
      if (row.mode === 'dynamic-basic') return failure('Bu kartta değişiklik paketi yok.',409);
      if (row.mode === 'static') return failure('Sabit kartın onaylanan hedefi kilitli.',409);
      if (row.changes >= dynamicQrChangeLimit) return failure('Bu kartın üç değişiklik hakkı kullanıldı.',409);
      this.sql.exec('UPDATE cards SET target=?,changes=changes+1,version=version+1 WHERE code=?',target,code);
    }
    if (updatesTarget || reset) {
      this.sql.exec(`INSERT INTO card_target_history(code, version, previous_target, target, changed_at, admin_correction)
        VALUES(?,?,?,?,?,?)`,code,row.version+1,row.target || null,target,new Date().toISOString(),Number(correction));
    }
    return this.detail(this.get(code));
  }
}
