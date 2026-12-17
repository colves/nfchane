import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { productIdFromPath } from './src/product-pages.js';
import { productHtml } from './scripts/product-html.mjs';
import { renderHome } from './scripts/render-home.mjs';
import { infoPageFromPath } from './src/info-pages.js';
import { infoHtml } from './scripts/info-html.mjs';
import {canonicalHtml} from './scripts/site-meta.mjs';
import { icon } from './src/icons.js';
import { whatsappNumber } from './src/shop.js';

const whatsappSupport = `<a class="whatsapp-support" href="https://wa.me/${whatsappNumber}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp ile iletişime geçin">${icon('message')}<span>WhatsApp</span></a>`;
export default defineConfig({
  build: {
    // Serve every font from this origin, including subsets smaller than Vite's inline threshold.
    assetsInlineLimit(filePath) {
      if (filePath.endsWith('.woff2')) return false;
    },
    rollupOptions: { input: {
    main: fileURLToPath(new URL('./index.html', import.meta.url)),
    account: fileURLToPath(new URL('./ornek/iban/index.html', import.meta.url)),
    info: fileURLToPath(new URL('./bilgi/index.html', import.meta.url)),
    admin: fileURLToPath(new URL('./yonetim/index.html', import.meta.url)),
    order: fileURLToPath(new URL('./siparis/index.html', import.meta.url)),
    tracking: fileURLToPath(new URL('./siparis-takibi/index.html', import.meta.url)),
    customer: fileURLToPath(new URL('./hesabim/index.html', import.meta.url)),
  } } },
  plugins: [{ name: 'home-html', transformIndexHtml: { order: 'pre', handler: (html,context) => {
    const page = html.includes('<!--info-content-->') ? infoHtml(html) : renderHome(html);
    return canonicalHtml(page.replace('<!--whatsapp-support-->', () => whatsappSupport), context.path);
  } } }, { name: 'product-pages-dev', configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      const infoSlug = infoPageFromPath(pathname);
      if (infoSlug && infoSlug !== 'index') {
        try {
          const template = await readFile(new URL('./bilgi/index.html', import.meta.url), 'utf8');
          const html = await server.transformIndexHtml(pathname, infoHtml(template, infoSlug));
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          return res.end(html);
        } catch (error) { return next(error); }
      }
      const id = productIdFromPath(pathname);
      if (!id) return next();
      try {
        const template = await readFile(new URL('./index.html', import.meta.url), 'utf8');
        const html = await server.transformIndexHtml(pathname, productHtml(template, id));
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(html);
      } catch (error) { next(error); }
    });
  } }],
});
