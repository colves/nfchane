import qr from 'qrcode';
import {zipSync,strToU8} from 'fflate';
import {printedUrl} from './card-series.js';

export const cardSvg = url => qr.toString(url,{type:'svg',margin:4,errorCorrectionLevel:'M'});

export async function printBatch(rows) {
  const files = Object.create(null);
  const manifest = ['referans,svg,qr_ve_nfc_adresi'];
  for (const row of rows) {
    const name = row.reference.replaceAll('/','-')+'.svg';
    const url = printedUrl(row.code);
    files[name] = strToU8(await cardSvg(url));
    manifest.push([row.reference,name,url].join(','));
  }
  files['kart-eslesmeleri.csv'] = strToU8(manifest.join('\r\n'));
  return zipSync(files,{level:1});
}
