/**
 * O site tem exatamente o que este código gera? Roda antes de assinar.
 *   node scripts/conferir-site.mjs <dist montado a partir do código>
 * Compara a lista (nome, tamanho e SHA-256 de cada arquivo), as novidades e o conteúdo servido.
 * Sai com erro em qualquer diferença: nesse caso NÃO se assina.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SITE = process.env.SITE || 'https://slidevivo.vercel.app';
const dist = process.argv[2] ?? 'dist';
const local = (name) => JSON.parse(readFileSync(join(dist, 'atualizacao', name), 'utf8'));

async function get(path) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(`${SITE}/${path}`, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (i === 3) throw new Error(`${path}: ${err.message}`);
      await new Promise((r) => setTimeout(r, i * 1000));
    }
  }
}

const wrong = [];
// O campo commit diz de onde o site afirma ter saído; quem confere isso é a própria montagem.
const plain = ({ commit: _commit, ...rest }) => JSON.stringify(rest);
if (plain(JSON.parse(await get('atualizacao/versao.json'))) !== plain(local('versao.json'))) wrong.push('versao.json (número ou novidades)');

const built = new Map(local('arquivos.json').files.map((f) => [f.path, f]));
const site = JSON.parse(await get('atualizacao/arquivos.json'));
const listed = new Map(site.files.map((f) => [f.path, f]));
for (const [path, f] of built) {
  const s = listed.get(path);
  if (!s) wrong.push(`falta no site: ${path}`);
  else if (s.sha256 !== f.sha256 || s.size !== f.size) wrong.push(`diferente na lista: ${path}`);
}
for (const path of listed.keys()) if (!built.has(path)) wrong.push(`sobra no site: ${path}`);

if (!wrong.length) {
  const pending = [...built.values()];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let f = pending.shift(); f; f = pending.shift()) {
        const buf = await get(f.path);
        if (createHash('sha256').update(buf).digest('hex') !== f.sha256) wrong.push(`o site entrega outro conteúdo: ${f.path}`);
      }
    }),
  );
}
if (wrong.length) {
  console.error(`O site NÃO é igual ao código (${wrong.length}):\n${wrong.slice(0, 40).join('\n')}`);
  process.exit(1);
}
console.log(`O site é igual ao código: ${built.size} arquivos.`);
