/**
 * Teste da troca de versão (teste-instalado.ps1): conversa com o programa aberto com --remote-debugging-port.
 *   node scripts/dados-instalado.mjs grava 9444     guarda uma música pelo banco do próprio programa
 *   node scripts/dados-instalado.mjs confere 9444   a música continua no banco e, sem chave, o programa pede a chave (é só do Pro)
 */
const [, , acao, porta] = process.argv;
const TITULO = 'Musica do teste de troca';
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function tenta(oque, faz, segundos = 60) {
  let erro;
  for (let i = 0; i < segundos; i++) {
    try {
      const r = await faz();
      if (r) return r;
    } catch (e) {
      erro = e;
    }
    await espera(1000);
  }
  throw new Error(`${oque} (${erro?.message ?? 'sem resposta'})`);
}

const painel = await tenta('O programa não abriu', async () =>
  (await (await fetch(`http://127.0.0.1:${porta}/json/list`)).json()).find((p) => p.type === 'page' && p.url.startsWith('app://slidevivo/')));
const ws = new WebSocket(painel.webSocketDebuggerUrl);
await new Promise((ok, falha) => ((ws.onopen = ok), (ws.onerror = () => falha(new Error('Sem ligação com o programa')))));
let n = 0;
const avalia = (expression) =>
  new Promise((ok, falha) => {
    const id = ++n;
    const ouve = ({ data }) => {
      const r = JSON.parse(data);
      if (r.id !== id) return;
      ws.removeEventListener('message', ouve);
      if (r.error || r.result.exceptionDetails) falha(new Error(JSON.stringify(r.error ?? r.result.exceptionDetails.exception?.description)));
      else ok(r.result.result.value);
    };
    ws.addEventListener('message', ouve);
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
const banco = (modo, corpo) => `new Promise((ok, falha) => {
  const abre = indexedDB.open('slidevivo');
  abre.onerror = () => falha(abre.error);
  abre.onupgradeneeded = () => ${acao === 'grava'} ? abre.result.createObjectStore('songs', { keyPath: 'id' }) : falha(new Error('O banco sumiu na troca'));
  abre.onsuccess = () => {
    const b = abre.result;
    const t = b.transaction('songs', '${modo}', { durability: 'strict' });
    t.onerror = () => falha(t.error);
    let r;
    ${corpo}
    t.oncomplete = () => { b.close(); ok(r.result ?? null); };
  };
})`;

// Sem chave o programa para na tela dela e nem abre o banco: aí é o teste que o cria, na mesma pasta de dados.
// Olha o endereço e o campo, não a frase: o título da tela já mudou uma vez e derrubou este teste.
const PEDE_CHAVE = "(location.href.includes('/entrar') && !!document.querySelector('form input'))";
await tenta('O programa não terminou de abrir', () => avalia(`${PEDE_CHAVE} || (document.body.innerText.length > 100 && indexedDB.databases().then((l) => l.some((b) => b.name === 'slidevivo')))`));
const versao = await avalia('window.slidevivoDesktop.version');
if (acao === 'grava') {
  const musica = { id: 'teste-de-troca', title: TITULO, artist: 'Teste', arrangement: [], sections: [{ id: 's1', type: 'verse', label: '', slides: [['linha guardada antes da troca']] }], notes: '', searchText: 'musica do teste de troca teste', updatedAt: Date.now() };
  await avalia(banco('readwrite', `r = t.objectStore('songs').put(${JSON.stringify(musica)});`));
  // O Chromium grava o localStorage em disco com atraso.
  await avalia("localStorage.setItem('slidevivo:teste-de-troca', '1')");
  await espera(10_000);
  console.log(`Versão ${versao}: música guardada`);
} else {
  const m = await avalia(banco('readonly', "r = t.objectStore('songs').get('teste-de-troca');"));
  if (m?.sections?.[0]?.slides?.[0]?.[0] !== 'linha guardada antes da troca') throw new Error('A música guardada antes da troca sumiu');
  if ((await avalia("localStorage.getItem('slidevivo:teste-de-troca')")) !== '1') throw new Error('Os ajustes guardados antes da troca sumiram');
  await tenta('O programa não pediu a chave', () => avalia(PEDE_CHAVE), 20);
  console.log(`Versão ${versao}: música e ajustes de antes da troca continuam lá`);
}
ws.close();
