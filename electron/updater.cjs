/**
 * Atualização do programa instalado, sem reinstalar.
 *
 * O site publica, a cada versão, /atualizacao/versao.json (número e novidades)
 * e /atualizacao/arquivos.json (lista com tamanho e SHA-256). Nenhum dos dois pede login.
 * Com chave pública em chaves.cjs, a lista vem assinada (Ed25519) da Release do GitHub e o
 * site só entrega os arquivos: tomar o site deixa de bastar para mandar uma versão falsa.
 *
 * Baixamos só o que mudou para <dados do usuário>/updates/<versão>, com a lista ao lado em
 * <versão>.lista; a cada abertura tudo é conferido de novo. O que não mudou continua vindo do
 * instalador. Os dados (músicas, cultos, vídeos) não são tocados.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/** Capacidade deste programa. Aumente quando electron/*.cjs ganhar algo de que o site possa depender. */
const SHELL = 3;
/**
 * O que o site exige do programa instalado (vai no versao.json). NÃO acompanha SHELL: subir para 3
 * faz todos os programas 1.2 a 1.4 pararem de se atualizar e pedirem o instalador.
 */
const SHELL_MINIMO = 2;
const APP_ID = 'br.slidevivo.app';
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const LIMITS = { files: 2000, file: 50 * 1024 * 1024, total: 300 * 1024 * 1024, list: 2 * 1024 * 1024 };

/** a > b → positivo. */
function compareVersions(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/**
 * Número que ninguém publicaria (999.0.0): serve só para "prender" o programa numa versão falsa,
 * porque nenhuma boa seria maior. Com assinatura válida não é preciso perguntar.
 */
function absurdVersion(version, base) {
  return !VERSION.test(version ?? '') || Number(version.split('.')[0]) > Number(base.split('.')[0]) + 2;
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Caminho simples dentro da pasta da atualização: nada de "..", raiz, letra de unidade ou nome reservado do Windows. */
function safePath(p) {
  return (
    typeof p === 'string' &&
    p.length <= 200 &&
    /^[\w@.-]+(\/[\w@.-]+)*$/.test(p) &&
    !p.split('/').some((s) => s.endsWith('.') || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s))
  );
}

const texts = (v) => (Array.isArray(v) ? v.filter((n) => typeof n === 'string').slice(0, 20).map((n) => n.slice(0, 300)) : []);

function parseVersion(json) {
  if (!json || !VERSION.test(json.version) || !Number.isInteger(json.shell)) throw new Error('versao.json inválido');
  return { version: json.version, shell: json.shell, notes: texts(json.notes).slice(0, 12).map((n) => n.slice(0, 200)) };
}

function parseFiles(json, version) {
  if (!json || json.version !== version || !Array.isArray(json.files) || json.files.length > LIMITS.files) throw new Error('arquivos.json inválido');
  const seen = new Set();
  let total = 0;
  for (const f of json.files) {
    if (!f || !safePath(f.path) || !/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error('arquivos.json inválido');
    if (!Number.isInteger(f.size) || f.size < 0 || f.size > LIMITS.file) throw new Error(`Tamanho estranho: ${f.path}`);
    // O Windows não diferencia maiúsculas: dois nomes iguais seriam o mesmo arquivo.
    if (seen.has(f.path.toLowerCase())) throw new Error(`Arquivo repetido: ${f.path}`);
    seen.add(f.path.toLowerCase());
    total += f.size;
  }
  if (total > LIMITS.total) throw new Error('Atualização grande demais');
  if (!seen.has('index.html')) throw new Error('arquivos.json sem index.html');
  return json.files.map(({ path: p, size, sha256: hash }) => ({ path: p, size, sha256: hash }));
}

// ---- Lista assinada: 1ª linha = assinatura em base64 (vazia sem chave); o resto = JSON, byte a byte ----

const publicKey = (b64) => crypto.createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });

/** Junta versao.json e arquivos.json no que vai ser assinado. */
function buildList(latest, files) {
  return Buffer.from(
    JSON.stringify({
      app: APP_ID,
      version: latest.version,
      shell: latest.shell,
      notes: latest.notes ?? [],
      date: latest.pub_date,
      mandatory: latest.mandatory === true,
      changes: latest.changes,
      files,
    }),
  );
}

/** `privateKey`: PKCS8 DER em base64. Sem chave, sai com a primeira linha vazia. */
function sealList(body, privateKey) {
  const sig = privateKey
    ? crypto.sign(null, body, crypto.createPrivateKey({ key: Buffer.from(privateKey, 'base64'), format: 'der', type: 'pkcs8' })).toString('base64')
    : '';
  return Buffer.concat([Buffer.from(`${sig}\n`), body]);
}

/** Confere a assinatura ANTES de interpretar qualquer coisa. Com chave configurada, nunca aceita lista sem assinatura. */
function openList(bytes, keys) {
  if (bytes.length > LIMITS.list) throw new Error('Lista grande demais');
  const cut = bytes.indexOf(10);
  if (cut < 0 || cut > 200) throw new Error('Lista sem assinatura');
  const body = bytes.subarray(cut + 1);
  if (keys.length) {
    const sig = Buffer.from(bytes.subarray(0, cut).toString('latin1'), 'base64');
    if (sig.length !== 64 || !keys.some((k) => crypto.verify(null, body, publicKey(k), sig))) throw new Error('Assinatura não confere');
  }
  const json = JSON.parse(body.toString('utf8'));
  if (json.app !== APP_ID) throw new Error('Lista de outro programa');
  const { version, shell, notes } = parseVersion(json);
  const c = json.changes ?? {};
  return {
    version,
    shell,
    notes,
    date: typeof json.date === 'string' ? json.date.slice(0, 40) : undefined,
    mandatory: json.mandatory === true,
    changes: json.changes ? { added: texts(c.added), improved: texts(c.improved), fixed: texts(c.fixed) } : undefined,
    files: parseFiles(json, version),
  };
}

function sameFile(file, hash) {
  try {
    return sha256(fs.readFileSync(file)) === hash;
  } catch {
    return false;
  }
}

const listFile = (updatesDir, version) => path.join(updatesDir, `${version}.lista`);

/**
 * Baixa e confere uma versão; só aparece em updates/<versão> quando está completa.
 * `get(path)` devolve o conteúdo do arquivo no site (Buffer). `list` = lista selada, guardada ao lado.
 */
async function download({ version, files, list, updatesDir, packagedDir, currentDir, get, onProgress, signal }) {
  const tmp = path.join(updatesDir, `${version}.tmp`);
  const final = path.join(updatesDir, version);
  // O que já chegou inteiro numa tentativa anterior é aproveitado.
  fs.mkdirSync(tmp, { recursive: true });
  const write = (rel, buf) => {
    const target = path.join(tmp, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, buf);
  };

  const pending = [];
  for (const f of files) {
    const rel = f.path.split('/');
    // index.html sempre vai junto: é ele que decide qual versão abre.
    if (f.path !== 'index.html' && sameFile(path.join(packagedDir, ...rel), f.sha256)) continue;
    if (sameFile(path.join(tmp, ...rel), f.sha256)) continue;
    const current = currentDir ? path.join(currentDir, ...rel) : null;
    if (current && sameFile(current, f.sha256)) write(f.path, fs.readFileSync(current));
    else pending.push(f);
  }

  let done = 0;
  let failed = false;
  let bytes = 0;
  const totalBytes = pending.reduce((n, f) => n + f.size, 0);
  const worker = async () => {
    for (let f = pending.shift(); f; f = pending.shift()) {
      signal?.throwIfAborted();
      const buf = await get(f.path, f.size);
      signal?.throwIfAborted();
      // Outro arquivo já falhou: não continua avisando progresso depois do erro.
      if (failed) return;
      if (sha256(buf) !== f.sha256) throw Object.assign(new Error(`Arquivo chegou diferente: ${f.path}`), { code: 'DIFERENTE' });
      write(f.path, buf);
      bytes += buf.length;
      onProgress?.(++done, total, bytes, totalBytes);
    }
  };
  const total = pending.length;
  onProgress?.(0, total, 0, totalBytes);
  await Promise.all(
    Array.from({ length: 6 }, () =>
      worker().catch((err) => {
        failed = true;
        pending.length = 0;
        throw err;
      }),
    ),
  );

  // Sobras de uma tentativa de outra lista não entram na versão final.
  const wanted = new Set(files.map((f) => f.path));
  for (const e of fs.readdirSync(tmp, { recursive: true, withFileTypes: true })) {
    const rel = path.relative(tmp, path.join(e.parentPath, e.name)).split(path.sep).join('/');
    if (e.isFile() && !wanted.has(rel)) fs.rmSync(path.join(tmp, rel), { force: true });
  }
  fs.rmSync(final, { recursive: true, force: true });
  fs.writeFileSync(listFile(updatesDir, version), list);
  fs.renameSync(tmp, final);
  return { dir: final, downloaded: total };
}

/**
 * Reconfere uma versão baixada: lista (e assinatura, se houver chave) e o SHA-256 de cada arquivo.
 * Devolve os arquivos já lidos; o programa serve essa cópia da memória, então trocar o arquivo
 * no disco depois da conferência não muda nada. Lança se algo não bater.
 */
function loadVerified({ version, updatesDir, packagedDir, keys }) {
  const list = openList(fs.readFileSync(listFile(updatesDir, version)), keys);
  if (list.version !== version) throw new Error('Lista de outra versão');
  const dir = path.join(updatesDir, version);
  const files = new Map();
  for (const f of list.files) {
    const rel = f.path.split('/');
    let buf = null;
    try {
      buf = fs.readFileSync(path.join(dir, ...rel));
    } catch {
      /* não mudou nesta versão: vem do instalador */
    }
    if (buf) {
      if (sha256(buf) !== f.sha256) throw Object.assign(new Error(`Arquivo mudou neste computador: ${f.path}`), { code: 'MEXIDO' });
      files.set(f.path, buf);
    } else if (!sameFile(path.join(packagedDir, ...rel), f.sha256)) {
      throw new Error(`Arquivo faltando: ${f.path}`);
    }
  }
  if (!files.has('index.html')) throw new Error('index.html faltando');
  return { dir, files };
}

const TRIES = 2;

/**
 * Qual versão abrir, na ordem: a baixada, a anterior que funcionava, a do instalador.
 * A baixada só vale se for mais nova que o instalador, inteira e, enquanto não tiver aberto bem
 * uma vez, por no máximo 2 aberturas. `load(version)` = loadVerified; `saved` = desktop.json.
 * `config` é o que guardar; `warning`, o que contar para o operador.
 */
function chooseContent(saved, packagedVersion, load, signed = false) {
  const { content, previous } = saved;
  let failed = saved.failed ?? (content?.failed ? content.version : undefined);
  const newer = (c) => !!c && VERSION.test(c.version ?? '') && (signed || !absurdVersion(c.version, packagedVersion)) && compareVersions(c.version, packagedVersion) > 0;
  let warning = null;
  const use = (loaded, entry, prev) => ({ ...loaded, version: entry?.version ?? packagedVersion, warning, config: { content: entry, previous: prev, failed } });

  if (newer(content) && !content.failed) {
    const tries = content.ok ? content.tries : (content.tries ?? 0) + 1;
    if (content.ok || tries <= TRIES) {
      try {
        return use(load(content.version), { ...content, tries }, newer(previous) ? previous : undefined);
      } catch (err) {
        // Não é culpa da versão: pode baixar de novo. 'lista' = sem lista (baixada por programa até a 1.4),
        // sem assinatura válida ou incompleta; não é caso de alarmar a pessoa.
        warning = { version: content.version, reason: err?.code === 'MEXIDO' ? 'arquivos' : 'lista', detail: String(err?.message ?? err) };
      }
    } else {
      failed = content.version;
      warning = { version: content.version, reason: 'abertura' };
    }
  }
  if (newer(previous) && previous.version !== content?.version) {
    try {
      return use(load(previous.version), { version: previous.version, ok: true }, undefined);
    } catch {
      /* segue para a do instalador */
    }
  }
  return use({ dir: null, files: null }, undefined, undefined);
}

module.exports = {
  SHELL,
  SHELL_MINIMO,
  LIMITS,
  absurdVersion,
  buildList,
  chooseContent,
  compareVersions,
  download,
  listFile,
  loadVerified,
  openList,
  parseFiles,
  parseVersion,
  safePath,
  sealList,
};
