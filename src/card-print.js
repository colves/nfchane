import qr from 'qrcode';
import {zipSync,strToU8} from 'fflate';
import {printedUrl} from './card-series.js';

export const cardSvg = url => qr.toString(url,{type:'svg',margin:4,errorCorrectionLevel:'M'});

export async function printBatch(rows) {
  const files = Object.create(null);
  const manifest = ['referans,svg,qr_ve_nfc_adresi'];
  const printable = rows.filter(row => row.active === 1);
  if (!printable.length) throw new Error('Bu seride baskıya açık kart kalmadı.');
  for (const row of printable) {
    const name = row.reference.replaceAll('/','-')+'.svg';
    const url = printedUrl(row.code);
    files[name] = strToU8(await cardSvg(url));
    manifest.push([row.reference,name,url].join(','));
  }
  files['kart-eslesmeleri.csv'] = strToU8(manifest.join('\r\n'));
  return zipSync(files,{level:1});
}
