// Guarda o app no aparelho para abrir sem internet.
// VERSAO é calculada a partir do conteúdo dos arquivos: rode `npm run versao` depois de qualquer mudança.
const VERSAO = '009bceb482c9';
const CACHE = `orcamento-viagem-${VERSAO}`;
const ARQUIVOS = ['./', 'css/app.css', 'js/app.js', 'js/calculo.js', 'js/categorias.js', 'js/dados.js', 'js/dinheiro.js', 'js/nuvem.js', 'js/vendor/firebase.js', 'js/voz.js',
  'manifest.webmanifest', 'icons/icone.svg', 'icons/icone-192.png', 'icons/icone-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS.map((a) => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('message', (e) => { if (e.data === 'versao') e.ports[0]?.postMessage(VERSAO); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('orcamento-viagem-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(e.request, { ignoreSearch: true })) ?? fetch(e.request)));
});
