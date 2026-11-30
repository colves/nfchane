export function cardTarget(value) {
  const invalid = () => new Error('Herkese açık bir HTTPS adresi girin.');
  if (typeof value !== 'string') throw invalid();
  const input = value.trim();
  if (input.length > 2048 || !/^https:\/\//i.test(input) || /[\s\\\u0000-\u001f\u007f]/.test(input)) throw invalid();
  let url;
  try { url = new URL(input); } catch { throw invalid(); }
  const host = url.hostname;
  if (url.username || url.password || url.port || host.endsWith('.') || host.length > 253 ||
      !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) ||
      !/\.[a-z][a-z0-9-]+$/i.test(host) || /\.(?:local|localhost|internal|lan|test|invalid|example|onion)$/i.test(host)) throw invalid();
  if (['nfchane.com','www.nfchane.com','nfchane.colves.workers.dev'].includes(host) &&
      /^\/(?:r|api|yonetim|hesabim|siparis|siparis-takibi)(?:\/|$)/i.test(url.pathname)) {
    throw new Error('Kartın açacağı son sayfanın adresini girin.');
  }
  if (url.href.length > 2048) throw invalid();
  return url.href;
}
