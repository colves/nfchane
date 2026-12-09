import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {unzipSync,strFromU8} from 'fflate';
import worker,{CardLinkRegistry,handleApi} from '../worker/index.js';
import {printBatch,cardSvg} from '../src/card-print.js';
import {cardTarget} from '../src/card-target.js';
import {printedUrl} from '../src/card-series.js';

function fixture(adminRecord = {id:'admin',role:'owner'}, db = new DatabaseSync(':memory:')) {
  const storage = {
    sql:{exec:(sql,...args)=>db.prepare(sql).all(...args)},
    transactionSync(fn) {
      db.exec('BEGIN');
      try { const result=fn(); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    }
  };
  const object = new CardLinkRegistry({storage});
  const env = {SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',
    ADMIN_LOGIN_EMAIL:'owner@example.invalid',APP_ORIGIN:'https://nfchane.com',
    CARD_LINKS:{idFromName:n=>n,get:()=>({fetch:(url,init)=>object.fetch(new Request(url,init))})}};
  const identity = async url=>Response.json(url.endsWith('/user') ? {email_confirmed_at:'2026-01-01',id:'admin'} : adminRecord);
  const admin=(suffix='',method='GET',data,headers={})=>handleApi(new Request(env.APP_ORIGIN+'/api/admin/cards'+suffix,{
    method,headers:{Origin:env.APP_ORIGIN,Cookie:'__Host-nfchane_access=test','Content-Type':'application/json',...headers},body:JSON.stringify(data)
  }),env,identity);
  const reserve=(data={})=>admin('','POST',{product:'ins',method:'nfcqr',count:2,batch:crypto.randomUUID(),...data});
  const scan=(code,method='GET')=>worker.fetch(new Request(printedUrl(code),{method}),env);
  return {reserve,admin,scan,env,db};
}

test('printed batches remain unique, recoverable, atomic and separate from samples',async()=>{
  const {reserve,admin,scan,db}=fixture();
  const batch=crypto.randomUUID();
  const [a,b]=await Promise.all([reserve({batch}),reserve({batch})]);
  assert.deepEqual([a.status,b.status].sort(),[200,201]);
  const rows=await a.json();
  assert.deepEqual(rows,await b.json());
  assert.deepEqual(rows.map(r=>r.reference),['ins/nfcqr/qr1','ins/nfcqr/qr2']);
  for (const row of rows) assert.match(row.code,/^[a-f0-9]{32}$/);
  assert.notEqual(rows[0].code,rows[1].code);
  assert.equal((await reserve({batch,count:3})).status,409);
  assert.equal((await reserve({method:'onlyqr'})).status,400);
  assert.equal((await reserve({product:'menu'})).status,400);
  assert.equal((await reserve({count:101})).status,400);
  assert.equal((await (await reserve({sample:true})).json())[0].reference,'test/ins/nfcqr/qr1');
  assert.equal((await (await reserve()).json())[0].reference,'ins/nfcqr/qr3');
  assert.equal((await (await reserve({product:'web'})).json())[0].reference,'web/nfcqr/qr1');
  assert.equal((await (await admin('?reference=%2Fins%2Fnfcqr%2Fqr2')).json())[0].code,rows[1].code);
  assert.deepEqual(await (await admin('?batch='+batch)).json(),rows);
  const pending=await scan(rows[0].code);
  assert.equal(pending.headers.get('Cache-Control'),'no-store');
  const pendingPage=await pending.text();
  assert.match(pendingPage,/<h1>Kart No\. 01<\/h1>/);
  assert.match(pendingPage,/Instagram · QR \+ NFC/);
  assert.match(pendingPage,/henüz etkinleştirilmedi/);
  assert.match(await (await scan(rows[1].code)).text(),/<h1>Kart No\. 02<\/h1>/);
  const files=unzipSync(await printBatch(rows));
  for(const row of rows){
    const name=row.reference.replaceAll('/','-')+'.svg';
    assert.equal(strFromU8(files[name]),await cardSvg(printedUrl(row.code)));
    assert.ok(strFromU8(files['kart-eslesmeleri.csv']).includes([row.reference,name,printedUrl(row.code)].join(',')));
  }
  db.close();
});
test('free assignment, dynamic allowance, concurrent changes, retries, 302 and disable',async()=>{
  const {reserve,admin,scan,db}=fixture();
  const [r,s]=await (await reserve()).json();
  const target='https://example.com/';
  const edit=(code,version,suffix,mode='dynamic')=>admin('/'+code,'PATCH',{version,target:target+suffix,mode,action:'target'});
  let result=await edit(r.code,1,'one');
  assert.equal((await result.json()).changes,0);
  assert.equal((await (await edit(r.code,1,'one')).json()).changes,0);
  const updates=await Promise.all([edit(r.code,2,'two'),edit(r.code,2,'three')]);
  assert.deepEqual(updates.map(x=>x.status).sort(),[200,409]);
  const saved=await (await admin('/'+r.code)).json();
  assert.equal(saved.changes,1);
  for(const method of ['GET','HEAD']){
    result=await scan(r.code,method);
    assert.equal(result.status,302);
    assert.equal(result.headers.get('Location'),saved.target);
    assert.equal(result.headers.get('Cache-Control'),'no-store');
    assert.equal(await result.text(),'');
  }
  assert.equal((await edit(r.code,1,'one')).status,409);
  assert.equal((await (await edit(r.code,3,'four')).json()).changes,2);
  assert.equal((await (await edit(r.code,4,'five')).json()).changes,3);
  assert.equal((await edit(r.code,5,'six')).status,409);
  assert.equal((await edit(r.code,4,'five')).status,200);
  assert.equal((await admin('/'+r.code,'PATCH',{version:5,action:'disable'})).status,200);
  assert.equal((await scan(r.code)).status,410);
  assert.equal((await edit(r.code,6,'new')).status,409);
  assert.equal((await edit(s.code,1,'fixed','static')).status,200);
  assert.equal((await edit(s.code,2,'override')).status,409);
  assert.equal((await scan('0'.repeat(32))).status,404);
  assert.equal((await scan(s.code,'POST')).status,405);
  db.close();
});
test('public code never grants administration; only public HTTPS destinations pass',async()=>{
  const {reserve,admin,db}=fixture();
  const [r]=await (await reserve()).json();
  assert.equal((await admin('/'+r.code,'GET',undefined,{Cookie:''})).status,401);
  assert.equal((await admin('/'+r.code,'PATCH',{action:'disable'},{Origin:'https://example.com'})).status,403);
  for(const url of ['http://example.com/','https://127.0.0.1','https://[::1]','https://foo.local','https://example.com@localhost','javascript:alert(1)','https://example.com:9000','https://nfchane.com/r/abc']){
    assert.throws(()=>cardTarget(url));
    assert.equal((await admin('/'+r.code,'PATCH',{action:'target',target:url,mode:'dynamic',version:1})).status,400);
  }
  assert.equal(cardTarget(' https://WA.me/905000000000 '),'https://wa.me/905000000000');
  db.close();
});

test('only a matching administrator can list or reserve printed codes',async()=>{
  for (const actor of [null,{id:'admin',role:'customer'},{id:'another',role:'owner'}]) {
    const {admin,reserve,db}=fixture(actor);
    assert.equal((await admin()).status,403);
    assert.equal((await reserve()).status,403);
    assert.equal(db.prepare('SELECT count(*) AS n FROM cards').get().n,0);
    db.close();
  }
});

test('retirement isolates the card and excludes it from all future print exports',async()=>{
  const {reserve,admin,scan,db}=fixture();
  const rows=await (await reserve()).json();
  for (const [i,row] of rows.entries()) {
    await admin('/'+row.code,'PATCH',{action:'target',version:1,target:'https://example.com/shop/'+i,mode:'dynamic'});
  }
  const retire=row=>admin('/'+row.code,'PATCH',{action:'disable',version:2});
  const batch=async()=>await (await admin('?batch='+rows[0].batch)).json();
  assert.equal((await retire(rows[0])).status,200);
  const gone=await scan(rows[0].code);
  assert.equal(gone.status,410);
  assert.equal(gone.headers.get('Location'),null);
  const other=await scan(rows[1].code);
  assert.equal(other.headers.get('Location'),'https://example.com/shop/1');
  assert.equal(other.headers.get('Referrer-Policy'),'no-referrer');
  const files=unzipSync(await printBatch(await batch()));
  assert.equal(Object.keys(files).length,2);
  assert.ok(!strFromU8(files['kart-eslesmeleri.csv']).includes(rows[0].code));
  assert.ok(strFromU8(files['kart-eslesmeleri.csv']).includes(rows[1].code));
  assert.equal((await retire(rows[1])).status,200);
  await assert.rejects(printBatch(await batch()),/baskıya açık/);
  db.close();
});

test('product and partial reference searches include every matching series across pages',async()=>{
  const {admin,reserve,db}=fixture();
  const make=(count,options={})=>reserve({product:'google',count,...options});
  await make(55);
  const [sample]=await (await make(1,{method:'nfcqr',sample:true})).json();
  await admin('/'+sample.code,'PATCH',{action:'disable',version:1});
  await reserve({product:'ins',count:1});
  const search=async(q,before='')=>await (await admin('?paged=1&reference='+encodeURIComponent(q)+before)).json();
  const first=await search('  GOOGLE  ');
  const second=await search('google','&before='+first.next);
  const all=[...first.items,...second.items];
  assert.equal(new Set(all.map(row=>row.code)).size,56);
  assert.ok(all.every(row=>row.reference.includes('google/')));
  assert.equal(second.next,null);
  assert.equal((await search('Yorum NFC')).items[0].active,0);
  assert.equal((await search('Instagram')).items.length,1);
  assert.equal((await search('/google/nfcqr/qr1')).items.length,1);
  assert.ok((await search('nfcqr/qr5')).items.length>1);
  assert.equal((await search('%')).items.length,0);
  db.close();
});

test('dynamic QR without a pack allows assignment but no changes',async()=>{
  const {reserve,admin,db}=fixture();
  const [r]=await (await reserve()).json();
  const assign=version=>admin('/'+r.code,'PATCH',{action:'target',version,mode:version===1?'dynamic-basic':'dynamic',target:'https://example.com/'+version});
  assert.equal((await assign(1)).status,200);
  assert.equal((await assign(2)).status,409);
  db.close();
});

test('card detail records target history without counting first assignment or retries',async()=>{
  const {reserve,admin,scan,db}=fixture();
  const [card,other]=await (await reserve()).json();
  const detail=async code=> (await admin('/'+code)).json();
  const set=(version,target)=>admin('/'+card.code,'PATCH',{action:'target',mode:'dynamic',version,target});
  const first='https://example.com/first';
  const next='https://example.com/next';
  assert.deepEqual((await detail(card.code)).targetHistory,[]);
  assert.equal((await set(1,first)).status,200);
  const changed=await (await set(2,next)).json();
  assert.equal(changed.changes,1);
  assert.equal((await set(2,next)).status,200);
  assert.equal((await set(2,first)).status,409);
  const {targetHistory}=await detail(card.code);
  assert.deepEqual(targetHistory,changed.targetHistory);
  assert.deepEqual(targetHistory.map(({previousTarget,target})=>[previousTarget,target]),[[first,next],[null,first]]);
  assert.ok(targetHistory.every(({changedAt})=>Number.isFinite(Date.parse(changedAt))));
  assert.deepEqual((await detail(other.code)).targetHistory,[]);
  assert.equal(Object.hasOwn((await (await admin()).json())[0],'targetHistory'),false);
  assert.equal((await scan(card.code)).headers.get('Location'),next);
  assert.equal((await admin('/'+card.code,'PATCH',{action:'disable',version:3})).status,200);
  assert.deepEqual((await detail(card.code)).targetHistory,targetHistory);
  db.close();
});

test('older cards keep their existing change count when history tracking starts',async()=>{
  const {reserve,admin,db}=fixture();
  const [card]=await (await reserve()).json();
  const original='https://example.com/current';
  db.prepare("UPDATE cards SET changes=2, version=4, mode='dynamic', target=? WHERE code=?").run(original,card.code);
  const older=await (await admin('/'+card.code)).json();
  assert.equal(older.changes,2);
  assert.deepEqual(older.targetHistory,[]);
  const response=await admin('/'+card.code,'PATCH',{action:'target',version:4,target:'https://example.com/updated'});
  assert.equal(response.status,200);
  const saved=await response.json();
  assert.equal(saved.changes,3);
  assert.equal(saved.targetHistory.length,1);
  assert.equal(saved.targetHistory[0].previousTarget,original);
  db.close();
});

test('only the administrator can correct an active fixed card without changing its printed URL',async()=>{
  const {reserve,admin,scan,db}=fixture();
  const [card,other]=await (await reserve({product:'google'})).json();
  const path='/'+card.code;
  const fixed='https://example.com/workshop';
  const corrected='https://example.com/reviews';
  const action={action:'correct-static-target',version:2,target:corrected};
  const assign=(code,mode)=>admin('/'+code,'PATCH',{action:'target',mode,version:1,target:fixed});
  assert.equal((await admin(path,'PATCH',{...action,version:1})).status,409);
  assert.equal((await assign(card.code,'static')).status,200);
  assert.equal((await assign(other.code,'dynamic')).status,200);
  assert.equal((await admin(path,'PATCH',action,{Cookie:''})).status,401);
  assert.equal((await admin(path,'PATCH',action,{Origin:'https://example.com'})).status,403);
  assert.equal((await admin('/'+other.code,'PATCH',action)).status,409);
  assert.equal((await admin(path,'PATCH',{...action,target:'http://example.com/'})).status,400);
  assert.equal((await admin(path,'PATCH',{...action,action:'target'})).status,409);
  assert.equal((await admin(path,'PATCH',{...action,version:1})).status,409);
  const result=await admin(path,'PATCH',action);
  assert.equal(result.status,200);
  const saved=await result.json();
  assert.equal(saved.mode,'static');
  assert.equal(saved.changes,0);
  assert.equal(saved.version,3);
  assert.deepEqual(saved.targetHistory.map(({adminCorrection})=>adminCorrection),[1,0]);
  assert.equal(saved.targetHistory[0].previousTarget,fixed);
  assert.equal((await scan(card.code)).headers.get('Location'),corrected);
  assert.equal((await scan(other.code)).headers.get('Location'),fixed);
  const retry=await (await admin(path,'PATCH',action)).json();
  assert.deepEqual(retry,saved);
  assert.equal((await admin(path,'PATCH',{action:'disable',version:3})).status,200);
  assert.equal((await admin(path,'PATCH',{...action,target:fixed,version:4})).status,409);
  db.close();
});

test('existing card history is retained when enabling administrator corrections',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE card_target_history (
    code TEXT NOT NULL, version INTEGER NOT NULL, previous_target TEXT,
    target TEXT NOT NULL, changed_at TEXT NOT NULL, PRIMARY KEY(code,version)
  )`);
  const code='a'.repeat(32);
  const fixed='https://example.com/workshop';
  db.prepare('INSERT INTO card_target_history VALUES(?,?,?,?,?)').run(code,2,null,fixed,'2026-12-10T00:00:00.000Z');
  const {admin}=fixture(undefined,db);
  db.prepare("INSERT INTO cards(code,reference,target,batch,mode,version) VALUES(?,?,?,?, 'static',2)")
    .run(code,'google/nfcqr/qr1',fixed,crypto.randomUUID());
  const existing=await (await admin('/'+code)).json();
  assert.equal(existing.targetHistory[0].target,fixed);
  assert.equal(existing.targetHistory[0].adminCorrection,0);
  const response=await admin('/'+code,'PATCH',{action:'correct-static-target',version:2,target:'https://example.com/new'});
  assert.equal(response.status,200);
  assert.equal((await response.json()).targetHistory.length,2);
  db.close();
});

test('the retired Google QR-only cleanup deletes only the three specified closed cards',async()=>{
  const {db}=fixture();
  const insert=db.prepare('INSERT INTO cards(code,reference,batch,active) VALUES(?,?,?,?)');
  const refs=['google/onlyqr/qr1','google/onlyqr/qr2','google/onlyqr/qr3','google/onlyqr/qr4','google/nfcqr/qr1','ins/onlyqr/qr1'];
  const codes=refs.map((reference,i)=>{
    const code=(i+1).toString(16).repeat(32);
    insert.run(code,reference,'old-series',Number(i===2));
    db.prepare('INSERT INTO card_target_history(code,version,target,changed_at) VALUES(?,2,?,?)')
      .run(code,'https://example.com/','2026-12-10T00:00:00.000Z');
    return code;
  });
  db.exec('DROP TABLE IF EXISTS card_registry_migrations');
  const {scan}=fixture(undefined,db);
  assert.deepEqual(db.prepare('SELECT reference FROM cards ORDER BY rowid').all().map(row=>row.reference),refs.slice(2));
  assert.deepEqual(db.prepare('SELECT code FROM card_target_history ORDER BY code').all().map(row=>row.code),codes.slice(2));
  assert.equal((await scan(codes[0])).status,404);
  assert.equal((await scan(codes[2])).status,200);
  assert.equal((await scan(codes[4])).status,410);
  db.prepare('UPDATE cards SET active=0 WHERE code=?').run(codes[2]);
  fixture(undefined,db);
  assert.ok(db.prepare('SELECT 1 FROM cards WHERE code=?').get(codes[2]));
  db.close();
});

test('administrator reset returns the same QR to the card number screen',async()=>{
  const {reserve,admin,scan,db}=fixture();
  const [card,other]=await (await reserve({product:'google'})).json();
  const path='/'+card.code;
  const target='https://example.com/workshop';
  const assign=(version,destination)=>admin(path,'PATCH',{action:'target',mode:'static',version,target:destination});
  const reset={action:'reset-target',version:2};
  assert.equal((await assign(1,target)).status,200);
  assert.equal((await scan(card.code)).headers.get('Location'),target);
  assert.equal((await admin(path,'PATCH',reset,{Cookie:''})).status,401);
  assert.equal((await admin(path,'PATCH',reset,{Origin:'https://example.com'})).status,403);
  assert.equal((await admin(path,'PATCH',{...reset,version:1})).status,409);
  const result=await admin(path,'PATCH',reset);
  assert.equal(result.status,200);
  const cleared=await result.json();
  assert.equal(cleared.code,card.code);
  assert.equal(cleared.mode,'pending');
  assert.equal(cleared.active,1);
  assert.equal(cleared.target,'');
  assert.equal(cleared.targetHistory[0].previousTarget,target);
  assert.equal(cleared.targetHistory[0].target,'');
  assert.equal(cleared.targetHistory.length,2);
  assert.deepEqual(await (await admin(path,'PATCH',reset)).json(),cleared);
  const pending=await scan(card.code);
  assert.equal(pending.status,200);
  assert.equal(pending.headers.get('Location'),null);
  assert.equal(pending.headers.get('Cache-Control'),'no-store');
  assert.match(await pending.text(),/<h1>Kart No\. 01<\/h1>/);
  assert.match(await (await scan(other.code)).text(),/<h1>Kart No\. 02<\/h1>/);
  assert.equal((await assign(3,'https://example.com/reviews')).status,200);
  assert.equal((await admin(path,'PATCH',reset)).status,409);
  assert.equal((await scan(card.code)).headers.get('Location'),'https://example.com/reviews');
  assert.equal((await admin(path,'PATCH',{action:'disable',version:4})).status,200);
  assert.equal((await admin(path,'PATCH',{...reset,version:5})).status,409);
  db.close();
});

test('reset preserves used dynamic change credits and replacement does not consume one',async()=>{
  const {reserve,admin,db}=fixture();
  const [card]=await (await reserve()).json();
  const path='/'+card.code;
  const assign=version=>admin(path,'PATCH',{action:'target',mode:'dynamic',version,target:'https://example.com/'+version});
  for (const version of [1,2,3,4]) assert.equal((await assign(version)).status,200);
  const cleared=await (await admin(path,'PATCH',{action:'reset-target',version:5})).json();
  assert.equal(cleared.changes,3);
  assert.equal(cleared.mode,'pending');
  const response=await assign(6);
  assert.equal(response.status,200);
  assert.equal((await response.json()).changes,3);
  assert.equal((await assign(7)).status,409);
  db.close();
});
