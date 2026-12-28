// Login e viagens compartilhadas (Firebase). O que cada um pode ver e alterar é garantido por firestore.rules, no servidor.
import * as F from './vendor/firebase.js';
import { valido } from './dados.js';

// Identifica o projeto; não é segredo.
const app = F.initializeApp({
  apiKey: 'AIzaSyADjMCkNpNkqREEjhUhHOf89KUurp6HVFQ',
  authDomain: 'orcamento-viagem.firebaseapp.com',
  projectId: 'orcamento-viagem',
  storageBucket: 'orcamento-viagem.firebasestorage.app',
  messagingSenderId: '169153045081',
  appId: '1:169153045081:web:179decda4707f6e6d28748',
});
const auth = F.getAuth(app);
auth.languageCode = 'pt-BR';
const db = F.initializeFirestore(app, {
  ignoreUndefinedProperties: true,
  localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
});
// Em localhost usa sempre o simulador, para o desenvolvimento nunca tocar nos dados reais.
if (location.hostname === 'localhost') {
  F.connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
  F.connectFirestoreEmulator(db, 'localhost', 8180);
}

const ERROS = {
  'auth/operation-not-allowed': 'O login com Google ainda não foi ativado no Firebase.',
  'auth/configuration-not-found': 'O login com Google ainda não foi ativado no Firebase.',
  'auth/unauthorized-domain': 'Este endereço não está autorizado no Firebase.',
  'auth/popup-blocked': 'O navegador bloqueou a janela de login. Libere os pop-ups deste site.',
  'auth/network-request-failed': 'Sem conexão. Tente de novo quando houver internet.',
  unavailable: 'Sem conexão. Tente de novo quando houver internet.',
  'permission-denied': 'O servidor recusou: você não tem permissão para isso.',
  'resource-exhausted': 'A cota gratuita de hoje do Firebase acabou. Ela é renovada diariamente.',
};
export const mensagem = (e) => ERROS[e.code] ?? `Algo deu errado no serviço online (${e.code ?? e.message}).`;

export const aoTrocarUsuario = (acao) => F.onAuthStateChanged(auth, (u) => acao(u && { uid: u.uid, email: (u.email ?? '').toLowerCase() }));

export async function entrar() {
  const provedor = new F.GoogleAuthProvider();
  provedor.setCustomParameters({ prompt: 'select_account' });
  try {
    await F.signInWithPopup(auth, provedor);
  } catch (e) {
    if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) throw e;
  }
}

/** true se tudo o que foi lançado já chegou ao servidor. */
export const tudoEnviado = () => Promise.race([
  F.waitForPendingWrites(db).then(() => true, () => false),
  new Promise((ok) => { setTimeout(ok, 3000, false); }),
]);

/** Sai e apaga deste aparelho a cópia das viagens compartilhadas. */
export async function sair() {
  await F.signOut(auth);
  await F.terminate(db);
  await F.clearIndexedDbPersistence(db).catch(() => {});
}

const refViagem = (id) => F.doc(db, 'viagens', id);
function refDe(r) {
  if (r.tipo === 'viagem') return refViagem(r.id);
  return F.doc(db, 'viagens', r.viagemId, r.tipo === 'orcamento' ? 'orcamentos' : 'registros', r.id);
}
/** Campos de controle de acesso exigidos pelas regras. */
export function comAcesso(r, uid) {
  if (r.tipo === 'viagem') return r;
  if (r.tipo === 'orcamento') return { ...r, pessoaIds: r.divisao.partes.map((p) => p.pessoaId) };
  return { ...r, autorUid: r.autorUid ?? uid };
}

/** Grava já no aparelho e envia quando houver conexão; por isso não espera o servidor. */
export function gravar(registros, aoErro) {
  const lote = F.writeBatch(db);
  registros.forEach((r) => lote.set(refDe(r), r));
  lote.commit().catch(aoErro);
}

/** Envia uma viagem que só existia neste aparelho. Espera o servidor confirmar; repetir é seguro. */
export async function compartilhar(viagem, registros) {
  await F.setDoc(refDe(viagem), viagem);
  for (let i = 0; i < registros.length; i += 400) {
    const lote = F.writeBatch(db);
    registros.slice(i, i + 400).forEach((r) => lote.set(refDe(r), r));
    await lote.commit();
  }
}

/** Acompanha tudo o que o usuário pode ver. Chama `aoMudar` com a lista completa a cada alteração. */
export function observar(usuario, aoMudar, aoErro) {
  const viagens = new Map();
  let parado = false;
  const emitir = () => {
    if (parado) return;
    const prontas = [...viagens.values()].filter((v) => v.registros && v.orcamentos);
    if (prontas.length || !viagens.size) aoMudar(prontas.flatMap((v) => [v.viagem, ...v.registros, ...v.orcamentos]));
  };
  const acompanhar = (v) => {
    const { id, gestorUid, vinculos } = v.viagem;
    const chave = gestorUid === usuario.uid ? 'gestor' : `pessoa:${vinculos[usuario.email]}`;
    if (v.chave === chave) return;
    v.cancelar?.();
    v.chave = chave;
    const orcamentos = F.collection(db, 'viagens', id, 'orcamentos');
    const fontes = {
      registros: F.collection(db, 'viagens', id, 'registros'),
      orcamentos: chave === 'gestor' ? orcamentos : F.query(orcamentos, F.where('pessoaIds', 'array-contains', vinculos[usuario.email])),
    };
    const paradas = Object.entries(fontes).map(([nome, fonte]) => F.onSnapshot(fonte, (s) => {
      v[nome] = s.docs.map((d) => d.data()).filter((r) => valido(r) && r.viagemId === id);
      emitir();
    }, (e) => {
      if (parado || viagens.get(id) !== v) return;
      v.chave = null;
      aoErro(e);
    }));
    v.cancelar = () => paradas.forEach((p) => p());
  };
  const consulta = F.query(F.collection(db, 'viagens'), F.where('emails', 'array-contains', usuario.email));
  const parar = F.onSnapshot(consulta, { includeMetadataChanges: true }, (s) => {
    const vistas = new Set();
    for (const d of s.docs) {
      const viagem = d.data();
      const atual = viagens.get(d.id);
      // Viagem que ainda não chegou ao servidor: lá, a leitura dos gastos seria recusada.
      if (!valido(viagem) || (!atual && d.metadata.hasPendingWrites)) continue;
      vistas.add(d.id);
      const v = atual ?? {};
      v.viagem = viagem;
      viagens.set(d.id, v);
      acompanhar(v);
    }
    for (const [id, v] of viagens) {
      if (!vistas.has(id)) { v.cancelar?.(); viagens.delete(id); }
    }
    emitir();
  }, aoErro);
  return () => { parado = true; parar(); viagens.forEach((v) => v.cancelar?.()); };
}
