/** Regras de segurança das janelas, sem depender do Electron (testadas em src/lib/protecao.test.ts). */
const path = require('node:path');

// O nome antigo continua aqui de propósito: mudar a origem ou a pasta faz os dados da igreja sumirem.
const ORIGIN = 'app://slidevivo';
/** Pasta dos dados. Fixa: sem isto o Electron a escolheria pelo nome do pacote. */
const dataFolder = (appData) => path.join(appData, 'slidevivo');

/** Só a nossa própria origem. new URL().origin não serve para app:// (devolve "null"). */
function isOwn(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'app:' && u.host === 'slidevivo' && !u.username && !u.password;
  } catch {
    return false;
  }
}

/**
 * Política de conteúdo de tudo o que sai de app://. Fica no instalador: um endereço novo aqui
 * só chega a quem instalar de novo. Supabase com curinga porque o projeto do login ainda não existe.
 * Libera o mesmo que o site (`vercel.json`), mais o endereço do site; o teste `protecao.test.ts` confere as duas listas.
 */
const csp = (site) =>
  [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${site} https://lrclib.net https://*.supabase.co`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');

const TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json',
  txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  wasm: 'application/wasm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

const headers = (file, site) => ({
  'content-type': TYPES[file.split('.').pop().toLowerCase()] ?? 'application/octet-stream',
  'content-security-policy': csp(site),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
});

const PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write', 'window-management', 'persistent-storage']);

/** 'sim' | 'nao' | 'perguntar' (câmera na primeira vez). Microfone: nunca, nem junto com a câmera. */
function permission({ url, name, mediaTypes, camera }) {
  if (!isOwn(url)) return 'nao';
  if (name !== 'media') return PERMISSIONS.has(name) ? 'sim' : 'nao';
  if (!mediaTypes?.length || mediaTypes.some((t) => t !== 'video')) return 'nao';
  return camera ? 'sim' : 'perguntar';
}

const KNOWN = ['wa.me', 'google.com', 'letras.mus.br', 'songselect.ccli.com', 'github.com', 'mercadopago.com', 'mercadopago.com.br'];

/** Endereço de fora: 'abrir' os conhecidos, 'perguntar' os outros, 'nao' o que não for https. */
function external(url, site) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password) return 'nao';
    return u.origin === site || KNOWN.some((h) => u.host === h || u.host.endsWith(`.${h}`)) ? 'abrir' : 'perguntar';
  } catch {
    return 'nao';
  }
}

/** Espera antes de recarregar uma janela que travou: 3 na hora em 1 minuto; depois, uma a cada 10 s. Nunca desiste. */
function reloadDelay(crashes, now) {
  while (crashes.length && now - crashes[0] > 60_000) crashes.shift();
  crashes.push(now);
  return crashes.length > 3 ? 10_000 : 0;
}

/**
 * Onde o telão fica quando um monitor entra ou sai. `assigned` = monitor em que ele estava.
 * Devolve o monitor, ou null para guardar a janela: ela nunca pode cobrir o painel.
 */
function telaoDisplay(displays, panelId, assigned) {
  const others = displays.filter((d) => d.id !== panelId);
  return others.find((d) => d.id === assigned) ?? others[0] ?? null;
}

module.exports = { ORIGIN, dataFolder, isOwn, csp, headers, permission, external, reloadDelay, telaoDisplay };
