/**
 * HolyStage instalado (Windows). Tudo roda e fica guardado neste computador:
 * os arquivos do sistema vêm do instalador (app://slidevivo) e os dados
 * (músicas, cultos, vídeos, passagens) ficam na pasta do usuário.
 */
const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, powerSaveBlocker, protocol, screen, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const guard = require('./protecao.cjs');
const updater = require('./updater.cjs');

// Antes de tudo: músicas e cultos ficam na mesma pasta de quando o programa se chamava SlideVivo.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', guard.dataFolder(app.getPath('appData')));

const { ORIGIN, isOwn } = guard;
const DIST = path.join(__dirname, '..', 'dist');
const configFile = () => path.join(app.getPath('userData'), 'desktop.json');

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configFile(), 'utf8'));
  } catch {
    return {};
  }
}
function writeConfig(patch) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    // Troca de uma vez: se a luz cair no meio, o arquivo antigo continua inteiro.
    const tmp = `${configFile()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...readConfig(), ...patch }));
    fs.renameSync(tmp, configFile());
  } catch (err) {
    console.error('[config]', err);
  }
}

const compatMode = readConfig().compatMode === true;
if (compatMode) app.disableHardwareAcceleration();
// Vídeo com som no telão sem precisar clicar nele.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// O Windows não pode "adormecer" o telão quando o operador usa outra janela.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

// ---- Versão em uso: a do instalador ou a última atualização baixada ----
const testing = (name) => (!app.isPackaged && process.env[name]) || '';
const SITE = testing('SLIDEVIVO_SITE') || 'https://theholystage.com.br';
const RELEASE = 'https://github.com/gustavogodoi-ux/holystage-download/releases/latest';
/** Sem chave configurada (chaves.cjs) a atualização continua confiando só no site, como até a 1.4. */
const KEYS = testing('SLIDEVIVO_CHAVES') ? testing('SLIDEVIVO_CHAVES').split(',') : require('./chaves.cjs');
const SIGNED_LIST = testing('SLIDEVIVO_LISTA') || `${RELEASE}/download/atualizacao.assinada`;
const updatesDir = () => path.join(app.getPath('userData'), 'updates');
let contentDir = null;
/** Arquivos da atualização em uso, já conferidos: servidos daqui, não do disco. */
let contentFiles = null;
let contentVersion = app.getVersion();
let startWarning = null;

function selectContent() {
  const load = (version) => updater.loadVerified({ version, updatesDir: updatesDir(), packagedDir: DIST, keys: KEYS });
  const chosen = updater.chooseContent(readConfig(), app.getVersion(), load, KEYS.length > 0);
  contentDir = chosen.dir;
  contentFiles = chosen.files;
  contentVersion = chosen.version;
  startWarning = chosen.warning;
  if (startWarning) console.error('[atualização]', JSON.stringify(startWarning));
  writeConfig(chosen.config);
}

/** Serve os arquivos de dist/; rotas do app (/telao, /palco…) caem no index.html. */
async function serve(request) {
  const url = new URL(request.url);
  if (url.host !== 'slidevivo') return new Response('', { status: 404 });
  const answer = (name, body) => new Response(body, { headers: guard.headers(name, SITE) });
  let name;
  try {
    name = decodeURIComponent(url.pathname).slice(1);
  } catch {
    return new Response('', { status: 400 });
  }
  const updated = contentFiles?.get(name);
  if (updated) return answer(name, updated);
  const wanted = path.normalize(path.join(DIST, name));
  if (wanted !== DIST && !wanted.startsWith(DIST + path.sep)) return new Response('', { status: 403 });
  if (fs.existsSync(wanted) && fs.statSync(wanted).isFile()) return answer(name, await fs.promises.readFile(wanted));
  if (path.extname(name)) return new Response('', { status: 404 });
  return answer('index.html', contentFiles?.get('index.html') ?? (await fs.promises.readFile(path.join(DIST, 'index.html'))));
}

const webPreferences = {
  preload: path.join(__dirname, 'preload.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  backgroundThrottling: false,
};

let operator = null;

/** Monitor do projetor: o primeiro que não é o do painel. */
function outputDisplay() {
  const here = operator ? screen.getDisplayMatching(operator.getBounds()) : screen.getPrimaryDisplay();
  return screen.getAllDisplays().find((d) => d.id !== here.id) ?? null;
}

function outputOptions(url) {
  const { pathname } = new URL(url);
  const title = pathname === '/palco' ? 'HolyStage — Palco' : 'HolyStage — Telão';
  const base = { title, backgroundColor: '#000000', autoHideMenuBar: true, webPreferences };
  const display = pathname === '/telao' ? outputDisplay() : null;
  if (!display) return { ...base, width: 1280, height: 720 };
  return { ...base, ...display.bounds, frame: false, fullscreen: true };
}

const telaos = new Map();

/** Projetor desligado no meio do culto: guarda o telão em vez de deixá-lo cair sobre o painel; volta sozinho. */
function placeTelaos() {
  if (!operator || operator.isDestroyed()) return;
  const panel = screen.getDisplayMatching(operator.getBounds());
  for (const [win, state] of telaos) {
    if (win.isDestroyed()) continue;
    const target = guard.telaoDisplay(screen.getAllDisplays(), panel.id, state.display);
    if (!target) {
      if (state.parked) continue;
      state.parked = true;
      win.hide();
      notify('O projetor foi desligado', 'O telão está guardado e volta sozinho quando o projetor for ligado de novo.');
      continue;
    }
    const b = win.getBounds();
    const t = target.bounds;
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    const there = x >= t.x && x < t.x + t.width && y >= t.y && y < t.y + t.height;
    if (!state.parked && there) continue;
    state.parked = false;
    state.display = target.id;
    win.setFullScreen(false);
    win.setBounds(t);
    win.setFullScreen(true);
    win.showInactive();
  }
}

/** Aviso do Windows, no canto: não para o painel no meio do culto. */
function notify(title, body) {
  if (Notification.isSupported()) new Notification({ title, body }).show();
}

function trackTelao(win, url) {
  if (new URL(url).pathname !== '/telao') return;
  const display = outputDisplay();
  if (!display) return;
  const state = { display: display.id, parked: false, reloading: false };
  telaos.set(win, state);
  win.on('closed', () => telaos.delete(win));
  // "Abrir telão" com ele guardado: a pessoa quer ver agora, então vira uma janela comum.
  win.webContents.on('did-navigate', () => {
    const own = state.reloading;
    state.reloading = false;
    if (!state.parked || own) return;
    win.destroy();
    // O nome da janela só fica livre depois que o Chromium termina de fechá-la.
    setTimeout(() => void operator?.webContents.executeJavaScript("void window.open('/telao', 'SlideVivoTelao')", true).catch(() => undefined), 300);
  });
}

async function openOutside(url) {
  const answer = guard.external(url, SITE);
  if (answer === 'nao') return;
  if (answer === 'perguntar') {
    const { response } = await dialog.showMessageBox(...onPanel({
      type: 'question',
      buttons: ['Não abrir', 'Abrir no navegador'],
      defaultId: 0,
      cancelId: 0,
      message: `Abrir ${new URL(url).host} no navegador?`,
      detail: 'Este endereço não é do HolyStage.',
    }));
    if (response !== 1) return;
  }
  void shell.openExternal(url);
}
const onPanel = (options) => (operator && !operator.isDestroyed() ? [operator, options] : [options]);

function secure(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isOwn(url)) return { action: 'allow', overrideBrowserWindowOptions: outputOptions(url) };
    void openOutside(url);
    return { action: 'deny' };
  });
  contents.on('did-create-window', (win, { url }) => trackTelao(win, url));
  const stay = (event, url) => {
    if (!isOwn(url)) event.preventDefault();
  };
  contents.on('will-navigate', stay);
  contents.on('will-redirect', stay);
  contents.on('will-frame-navigate', (event) => stay(event, event.url));
  contents.on('will-attach-webview', (event) => event.preventDefault());
}

/** Câmera: pergunta uma vez, na janela do próprio programa, e guarda o "sim". Microfone nunca. */
let askingCamera = null;
function askCamera() {
  askingCamera ??= dialog
    .showMessageBox(...onPanel({
      type: 'question',
      buttons: ['Não permitir', 'Permitir câmera'],
      defaultId: 0,
      cancelId: 0,
      message: 'Deixar o HolyStage usar a câmera deste computador?',
      detail: 'Só é preciso para mostrar a câmera no telão. O microfone continua bloqueado. Se você não pediu a câmera, escolha Não permitir.',
    }))
    .then(({ response }) => {
      if (response === 1) writeConfig({ camera: true });
      return response === 1;
    })
    .finally(() => {
      // Painel e telão pedem quase juntos: uma resposta vale para os dois.
      setTimeout(() => (askingCamera = null), 3000);
    });
  return askingCamera;
}

function limitPermissions(ses) {
  const decide = (contents, name, mediaTypes) => guard.permission({ url: contents?.getURL() ?? '', name, mediaTypes, camera: readConfig().camera === true });
  ses.setPermissionRequestHandler((contents, name, done, details) => {
    const answer = decide(contents, name, details.mediaTypes);
    if (answer !== 'perguntar') return done(answer === 'sim');
    askCamera().then(done, () => done(false));
  });
  ses.setPermissionCheckHandler((contents, name, _origin, details) => decide(contents, name, details.mediaType ? [details.mediaType] : []) === 'sim');
}

function createOperator() {
  operator = new BrowserWindow({
    title: 'HolyStage',
    width: 1440,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#0b0d12',
    webPreferences,
  });
  operator.once('ready-to-show', () => {
    operator.maximize();
    operator.show();
  });
  // Fechar o painel durante o culto apaga o telão: confirma antes.
  operator.on('close', (event) => {
    if (BrowserWindow.getAllWindows().length < 2) return;
    const choice = dialog.showMessageBoxSync(operator, {
      type: 'question',
      buttons: ['Continuar no culto', 'Fechar tudo'],
      defaultId: 0,
      cancelId: 0,
      message: 'O telão está aberto. Fechar o HolyStage?',
      detail: 'O telão e o palco também serão fechados.',
    });
    if (choice === 0) event.preventDefault();
  });
  operator.on('closed', () => {
    operator = null;
    app.quit();
  });
  void operator.loadURL(`${ORIGIN}/`);
}

// ---- Atualização ----
const updateSession = () => session.fromPartition('persist:atualizacao');
let updating = false;
/** Cancela o download em andamento. */
let stopDownload = null;

/** Último aviso: quem abriu depois (painel lento ou recarregado) recebe na hora. */
let lastState = null;
const tell = (state) => {
  lastState = state;
  if (operator && !operator.isDestroyed()) operator.webContents.send('slidevivo:update', state);
};

/** Baixa com teto de tamanho: um site tomado não enche a memória nem o disco. */
async function get(url, { timeout = 60_000, signal, max = updater.LIMITS.list } = {}) {
  const res = await updateSession().fetch(url, { credentials: 'omit', cache: 'no-store', headers: { accept: '*/*' }, signal: AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]) });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  const parts = [];
  let size = 0;
  for await (const part of res.body ?? []) {
    size += part.length;
    if (size > max) throw new Error(`Maior que o esperado: ${url}`);
    parts.push(part);
  }
  return Buffer.concat(parts);
}
const siteJson = async (file, timeout) => JSON.parse((await get(`${SITE}/atualizacao/${file}`, { timeout })).toString('utf8'));

/**
 * A versão que está no ar. Com chave, quem manda é a lista assinada; o site só precisa já estar
 * na mesma versão, porque é dele que vêm os arquivos (`waiting` = site na frente da assinatura).
 */
async function findLatest() {
  const site = updater.parseVersion(await siteJson('versao.json', 12_000));
  if (!KEYS.length) {
    if (updater.absurdVersion(site.version, contentVersion)) throw new Error(`Número de versão estranho: ${site.version}`);
    return site;
  }
  const seal = await get(SIGNED_LIST, { timeout: 12_000 });
  const list = updater.openList(seal, KEYS);
  // Lista velha com assinatura boa, reenviada para segurar o programa numa versão com defeito.
  const { highest } = readConfig();
  if (/^\d+\.\d+\.\d+$/.test(highest ?? '') && updater.compareVersions(list.version, highest) < 0) throw new Error(`Lista antiga: ${list.version}`);
  if (list.version !== highest) writeConfig({ highest: list.version });
  return { ...list, seal, waiting: site.version !== list.version && updater.compareVersions(site.version, contentVersion) > 0 };
}

/** `mode`: 'sozinho' (relógio, fala só se houver novidade), 'painel' (consulta do painel) ou 'pessoa'. */
async function checkUpdate(mode) {
  if (updating) return;
  const answer = mode !== 'sozinho';
  if (mode === 'pessoa') tell({ status: 'checking' });
  try {
    const latest = await findLatest();
    if (updating) return;
    const { content, failed } = readConfig();
    if (latest.waiting) {
      if (mode === 'pessoa') tell({ status: 'error', message: 'A versão nova ainda está na conferência de segurança. Tente mais tarde.' });
      else if (answer) tell({ status: 'current', version: contentVersion });
      return;
    }
    // Nunca volta para trás. Versão que não abriu neste computador só volta se a pessoa procurar.
    if (updater.compareVersions(latest.version, contentVersion) <= 0 || (mode !== 'pessoa' && failed === latest.version)) {
      if (answer) tell({ status: 'current', version: contentVersion });
      return;
    }
    // Já baixada, só falta reabrir o programa.
    if (content?.version === latest.version) {
      tell({ status: 'ready', version: latest.version, canRestart: true });
      return;
    }
    const { version, notes, date, changes, mandatory } = latest;
    tell({ status: 'available', version, notes, needsInstaller: latest.shell > updater.SHELL, ...(latest.seal && { signed: true, date, changes, mandatory }) });
  } catch (err) {
    console.error('[atualização]', err);
    if (answer) tell({ status: 'error', message: 'Confira a internet deste computador.' });
  }
}

async function installUpdate() {
  if (updating) return;
  updating = true;
  const stop = new AbortController();
  stopDownload = stop;
  try {
    // Pode ter saído outra versão com a janela aberta: baixa sempre a que está no ar.
    const latest = await findLatest();
    const { version } = latest;
    if (latest.waiting || updater.compareVersions(version, contentVersion) <= 0) {
      tell({ status: 'current', version: contentVersion });
      return;
    }
    if (latest.shell > updater.SHELL) {
      tell({ status: 'available', version, notes: latest.notes, needsInstaller: true });
      void shell.openExternal(KEYS.length ? RELEASE : `${SITE}/#baixar`);
      return;
    }
    const files = latest.files ?? updater.parseFiles(await siteJson('arquivos.json', 60_000), version);
    const started = Date.now();
    await updater.download({
      version,
      files,
      list: latest.seal ?? updater.sealList(updater.buildList(latest, files)),
      updatesDir: updatesDir(),
      packagedDir: DIST,
      currentDir: contentDir,
      get: (file, size) => get(`${SITE}/${file}`, { signal: stop.signal, max: size }),
      signal: stop.signal,
      onProgress: (done, total, bytes, totalBytes) =>
        tell({
          status: 'downloading',
          percent: totalBytes ? Math.min(100, Math.round((bytes / totalBytes) * 100)) : total ? Math.round((done / total) * 100) : 100,
          bytes,
          totalBytes,
          speed: Math.round(bytes / Math.max(0.5, (Date.now() - started) / 1000)),
        }),
    });
    // A que está aberta agora funciona: é para ela que o programa volta se a nova não abrir.
    writeConfig({ content: { version, tries: 0, ok: false }, previous: contentDir ? { version: contentVersion } : undefined });
    // Quem decide a hora de reiniciar é sempre o operador.
    tell({ status: 'ready', version, canRestart: true });
  } catch (err) {
    if (stop.signal.aborted) {
      tell({ status: 'none' });
      return;
    }
    console.error('[atualização]', err);
    const tampered = err?.code === 'DIFERENTE' || /ssinatura|estranho|antiga|esperado/.test(String(err?.message));
    tell({ status: 'error', message: tampered ? 'O que veio do site não confere com a lista da versão, então nada foi instalado.' : 'O download parou no meio. Confira a internet e tente de novo.' });
  } finally {
    updating = false;
    stopDownload = null;
  }
}

// ---- A versão nova abriu de verdade? ----
/** O painel tem alguma coisa desenhada? Tela que quebra fica vazia (o React desmonta tudo). */
async function drawn() {
  if (!operator || operator.isDestroyed()) return false;
  const look = operator.webContents.executeJavaScript("(document.getElementById('root')?.innerText ?? '').trim().length > 9");
  return Promise.race([look, wait(3000).then(() => false)]).catch(() => false);
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let confirming = false;
/** Marca a versão como boa só com a tela desenhada em duas olhadas seguidas. */
async function confirmContent() {
  if (confirming || !contentDir || readConfig().content?.ok) return;
  confirming = true;
  let good = 0;
  while (good < 2 && operator && !operator.isDestroyed()) {
    good = (await drawn()) ? good + 1 : 0;
    await wait(1000);
  }
  const { content } = readConfig();
  if (good === 2 && content?.version === contentVersion) writeConfig({ content: { version: contentVersion, ok: true }, failed: undefined });
  confirming = false;
}

/** Tela vazia 30 s depois de abrir uma versão ainda não confirmada: volta sozinho à anterior. */
async function rescue() {
  const { content } = readConfig();
  if (!contentDir || content?.version !== contentVersion || content.ok || (await drawn())) return;
  if (!operator || operator.isDestroyed() || BrowserWindow.getAllWindows().length > 1) return;
  writeConfig({ content: { ...content, tries: 99 } });
  restart();
}

/** Reinicia já na versão nova; com o telão aberto, confirma antes. */
function restartIntoUpdate() {
  if (BrowserWindow.getAllWindows().length > 1) {
    const choice = dialog.showMessageBoxSync(operator ?? undefined, {
      type: 'question',
      buttons: ['Deixar para depois', 'Reiniciar agora'],
      defaultId: 0,
      cancelId: 0,
      message: 'Reiniciar o HolyStage agora?',
      detail: 'O telão está aberto e vai fechar por alguns segundos. Se deixar para depois, a versão nova entra na próxima vez que abrir.',
    });
    if (choice === 0) return;
  }
  restart();
}

const fromPanel = (event) => isOwn(event.senderFrame?.url ?? '');
ipcMain.on('slidevivo:ready', (event) => {
  if (!fromPanel(event) || event.sender !== operator?.webContents) return;
  if (startWarning && startWarning.reason !== 'lista') {
    const { version, reason } = startWarning;
    startWarning = null;
    tell({
      status: 'error',
      message:
        reason === 'abertura'
          ? `A versão ${version} não abriu direito neste computador, então voltei para a ${contentVersion}.`
          : `Os arquivos da versão ${version} foram alterados neste computador, então voltei para a ${contentVersion}.`,
    });
  } else if (['available', 'ready', 'downloading'].includes(lastState?.status)) {
    event.sender.send('slidevivo:update', lastState);
  }
  void confirmContent();
});
ipcMain.on('slidevivo:check', (event, auto) => fromPanel(event) && void checkUpdate(auto === true ? 'painel' : 'pessoa'));
ipcMain.on('slidevivo:cancel', (event) => fromPanel(event) && stopDownload?.abort());
ipcMain.on('slidevivo:restart', (event) => fromPanel(event) && restartIntoUpdate());
ipcMain.on('slidevivo:install', (event) => fromPanel(event) && void installUpdate());

/** Apaga versões que não estão em uso, esperando para entrar ou guardadas para voltar. */
function cleanUpdates() {
  const { content, previous } = readConfig();
  const keep = new Set([content?.version, previous?.version].filter(Boolean).flatMap((v) => [v, `${v}.lista`]));
  try {
    for (const name of fs.readdirSync(updatesDir())) {
      // Download interrompido de uma versão mais nova continua de onde parou.
      const half = /^(\d+\.\d+\.\d+)\.tmp$/.exec(name)?.[1];
      if (half && updater.compareVersions(half, contentVersion) > 0 && !updater.absurdVersion(half, contentVersion)) continue;
      if (!keep.has(name)) fs.rmSync(path.join(updatesDir(), name), { recursive: true, force: true });
    }
  } catch {
    /* pasta ainda não existe */
  }
}

function restart() {
  app.relaunch();
  app.exit(0);
}

ipcMain.on('slidevivo:info', (event) => {
  event.returnValue = { version: contentVersion, shell: updater.SHELL, compatMode };
});
ipcMain.on('slidevivo:compat', (event, on) => {
  if (!fromPanel(event)) return;
  const choice = dialog.showMessageBoxSync(operator ?? undefined, {
    type: 'question',
    buttons: ['Reiniciar agora', 'Cancelar'],
    defaultId: 1,
    cancelId: 1,
    message: on ? 'Ligar o modo compatível?' : 'Desligar o modo compatível?',
    detail: 'O programa vai reiniciar e o telão fecha por alguns segundos. Não faça isso durante o culto.',
  });
  if (choice !== 0) return;
  writeConfig({ compatMode: on === true });
  restart();
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (operator?.isMinimized()) operator.restore();
    operator?.focus();
  });
  app.setAppUserModelId('br.slidevivo.app');
  app.on('web-contents-created', (_event, contents) => secure(contents));

  // Driver de vídeo caindo repetidamente: na próxima abertura entra no modo compatível.
  let gpuCrashes = 0;
  app.on('child-process-gone', (_event, details) => {
    if (details.type !== 'GPU' || details.reason === 'clean-exit') return;
    if (++gpuCrashes >= 3 && !compatMode) writeConfig({ compatMode: true });
  });
  // Se o telão travar, ele volta sozinho no slide que estava no ar; travando sem parar, com pausa.
  const crashes = new WeakMap();
  app.on('render-process-gone', (_event, contents, details) => {
    if (details.reason === 'clean-exit' || contents.isDestroyed()) return;
    if (!crashes.has(contents)) crashes.set(contents, []);
    const delay = guard.reloadDelay(crashes.get(contents), Date.now());
    setTimeout(() => {
      if (contents.isDestroyed()) return;
      const telao = telaos.get(BrowserWindow.fromWebContents(contents));
      if (telao) telao.reloading = true;
      contents.reload();
    }, delay);
  });

  void app.whenReady().then(() => {
    selectContent();
    cleanUpdates();
    protocol.handle('app', serve);
    limitPermissions(session.defaultSession);
    updateSession().setPermissionRequestHandler((_contents, _name, done) => done(false));
    updateSession().setPermissionCheckHandler(() => false);
    Menu.setApplicationMenu(null);
    powerSaveBlocker.start('prevent-display-sleep');
    createOperator();
    for (const event of ['display-removed', 'display-added', 'display-metrics-changed']) {
      screen.on(event, () => {
        placeTelaos();
        // O Windows ainda muda as janelas de lugar depois do aviso.
        setTimeout(placeTelaos, 1000);
      });
    }
    operator.webContents.once('did-finish-load', () => setTimeout(() => void rescue(), 30_000));
    // Depois que o painel abre, sem atrasar a abertura; sem internet não mostra nada.
    setTimeout(() => void checkUpdate('sozinho'), 4000);
    setInterval(() => void checkUpdate('sozinho'), 2 * 60 * 60 * 1000);
  });
}
