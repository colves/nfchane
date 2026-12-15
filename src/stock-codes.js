const productCodes = {
  google: 'GOO',
  instagram: 'INS',
  whatsapp: 'WAP',
  ilan: 'SAH',
  web: 'WEB',
  iban: 'IBAN',
  menu: 'MENU',
};

const connectionCodes = { nfc: 'NFC', hybrid: 'QRNFC', qr: 'QR' };

export const qrChangePackCode = 'HIZ-QR-3';

export function stockCode(productId, connection) {
  const product = productCodes[productId];
  const method = connectionCodes[connection];
  return product && method ? `NFH-${product}-${method}` : null;
}
