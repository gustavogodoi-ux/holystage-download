/**
 * Assina a lista de atualização com a chave de CHAVE_ATUALIZACAO e confere com a pública do programa.
 *   node scripts/assinar-atualizacao.mjs <pasta com versao.json e arquivos.json> <saída>
 * Só usa o Node: nenhum pacote de fora roda perto da chave.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { buildList, openList, parseFiles, parseVersion, sealList } = require('../electron/updater.cjs');
const [, , from, out] = process.argv;
const secret = process.env.CHAVE_ATUALIZACAO?.trim();
const keys = require('../electron/chaves.cjs');
if (!from || !out) throw new Error('Uso: assinar-atualizacao.mjs <pasta> <saída>');
if (!secret) throw new Error('Falta o segredo CHAVE_ATUALIZACAO');
if (!keys.length) throw new Error('electron/chaves.cjs está vazio: o programa não conferiria a assinatura');

const read = (name) => JSON.parse(readFileSync(join(from, name), 'utf8'));
const latest = read('versao.json');
parseVersion(latest);
const sealed = sealList(buildList(latest, parseFiles(read('arquivos.json'), latest.version)), secret);
// Lança se a chave do segredo não for uma das que estão no programa.
openList(sealed, keys);
writeFileSync(out, sealed);
console.log(`Lista da versão ${latest.version} assinada e conferida.`);
