/**
 * Chaves PÚBLICAS (Ed25519) que conferem a lista de atualização. Só servem para conferir, não para assinar.
 *
 * VAZIO = ASSINATURA DESLIGADA: o programa funciona como até a 1.4 (confia no site e confere só o SHA-256),
 * ou seja, quem tomar o site consegue mandar uma versão falsa.
 * COM UMA CHAVE = só instala o que foi assinado; sem assinatura válida não oferece nada.
 *
 * Para ligar: docs/atualizacao.md, "Ligar a assinatura". A primeira é a de uso; a segunda, a reserva.
 * A chave privada nunca entra no código, na Vercel nem numa conversa.
 */
module.exports = [];
