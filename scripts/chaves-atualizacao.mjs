/**
 * Cria um par de chaves Ed25519 para assinar a lista de atualização.
 *   node scripts/chaves-atualizacao.mjs <arquivo-da-chave-privada>
 * Rode no computador do dono, com o arquivo num pendrive. A pública aparece na tela e vai em
 * electron/chaves.cjs; a privada só vai para o segredo CHAVE_ATUALIZACAO do GitHub.
 */
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const out = process.argv[2];
if (!out) {
  console.error('Diga onde guardar a chave privada: node scripts/chaves-atualizacao.mjs E:\\chave-de-uso.txt');
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
// "wx": nunca passa por cima de uma chave que já existe.
writeFileSync(out, privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'), { flag: 'wx', mode: 0o600 });
console.log(`Chave PRIVADA guardada em ${out}. Não mande para ninguém nem cole em conversa.`);
console.log(`Chave PÚBLICA, para electron/chaves.cjs:\n${publicKey.export({ format: 'der', type: 'spki' }).toString('base64')}`);
