// Armazenamento. Cada registro é independente, com id único, data de alteração e marca de exclusão:
// é o que permite, no futuro, sincronizar vários celulares trocando só este arquivo.
import { MOEDAS, VALOR_MAXIMO } from './dinheiro.js';
import { erroDivisao } from './calculo.js';
import { categoriasDe } from './categorias.js';

const FORMATO = 'orcamento-viagem';

/**
 * Na primeira versão havia um só orçamento, dentro da viagem. Agora cada orçamento é um registro próprio.
 * O id é derivado do da viagem para que dois aparelhos convertam para o mesmo registro.
 */
export const migrar = (registros) => registros.flatMap((r) => {
  if (r?.tipo !== 'viagem' || !('orcamento' in r)) return [r];
  const { orcamento, ...viagem } = r;
  if (!orcamento) return [viagem];
  return [viagem, {
    ...orcamento, id: `orcamento-${r.id}`, tipo: 'orcamento', viagemId: r.id, nome: 'Orçamento',
    criadoEm: r.criadoEm, alteradoEm: r.alteradoEm, excluido: false,
  }];
});

/** Junta duas coleções: para cada id, vale a versão alterada por último. */
export function mesclar(locais, recebidos) {
  const mapa = new Map(locais.map((r) => [r.id, r]));
  for (const r of recebidos) {
    const atual = mapa.get(r.id);
    if (!atual) { mapa.set(r.id, r); continue; }
    const [nova, velha] = r.alteradoEm > atual.alteradoEm ? [r, atual] : [atual, r];
    if (nova.tipo !== 'viagem') { mapa.set(r.id, nova); continue; }
    // Uma moeda cadastrada só no outro aparelho pode estar em uso nos gastos de lá: não pode sumir.
    const faltam = velha.moedas.filter((m) => !nova.moedas.some((x) => x.codigo === m.codigo));
    const junta = faltam.length ? { ...nova, moedas: [...nova.moedas, ...faltam] } : { ...nova };
    // O mesmo vale para categorias criadas no outro aparelho.
    if (velha.categorias) {
      const atuais = categoriasDe(nova);
      junta.categorias = [...atuais, ...velha.categorias.filter((c) => !atuais.some((x) => x.id === c.id))];
    }
    mapa.set(r.id, junta);
  }
  return [...mapa.values()];
}

export const gerarCopia = (registros) => JSON.stringify({ formato: FORMATO, versao: 2, registros }, null, 1);

const texto = (v, max = 200) => typeof v === 'string' && v.length > 0 && v.length <= max;
const inteiro = (v) => Number.isInteger(v) && v > 0 && v <= VALOR_MAXIMO;
const moedaValida = (m) => MOEDAS.includes(m);
const taxaValida = (t) => typeof t === 'number' && Number.isFinite(t) && t > 0;
const dataValida = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const divisaoValida = (d) => ['igual', 'percentual'].includes(d?.modo) && Array.isArray(d.partes)
  && new Set(d.partes.map((p) => p?.pessoaId)).size === d.partes.length
  && d.partes.every((p) => texto(p?.pessoaId)
    && (d.modo === 'igual' || (Number.isInteger(p.pontos) && p.pontos >= 0 && p.pontos <= 10000)))
  && erroDivisao(d) === null;

const listaValida = (l, item) => l === undefined || (Array.isArray(l) && l.length <= 100 && l.every(item));
const VALIDAR = {
  viagem: (r) => texto(r.nome) && moedaValida(r.moedaBase) && ['unificado', 'porMoeda'].includes(r.modoAcerto)
    && Array.isArray(r.moedas) && r.moedas.every((m) => moedaValida(m?.codigo) && taxaValida(m.taxa))
    && listaValida(r.categorias, (c) => texto(c?.id) && texto(c.nome) && ['undefined', 'boolean'].includes(typeof c.foraDoDia))
    && ((r.inicio ?? null) === null ? (r.dias ?? null) === null : dataValida(r.inicio) && Number.isInteger(r.dias) && r.dias >= 1 && r.dias <= 365),
  orcamento: (r) => texto(r.viagemId) && texto(r.nome) && moedaValida(r.moeda) && divisaoValida(r.divisao) && inteiro(r.valorReferencia)
    && r.divisao.partes.some((p) => p.pessoaId === r.referenciaId && (r.divisao.modo === 'igual' || p.pontos > 0))
    && listaValida(r.categorias, (c) => texto(c?.categoriaId) && inteiro(c.valor)),
  pessoa: (r) => texto(r.viagemId) && texto(r.nome),
  gasto: (r) => texto(r.viagemId) && texto(r.descricao) && inteiro(r.valor) && moedaValida(r.moeda)
    && (r.categoriaId === undefined || r.categoriaId === null || texto(r.categoriaId))
    && (r.taxa === null || taxaValida(r.taxa)) && dataValida(r.data) && texto(r.pagadorId) && divisaoValida(r.divisao),
  pagamento: (r) => texto(r.viagemId) && texto(r.de) && texto(r.para) && inteiro(r.valor) && moedaValida(r.moeda) && dataValida(r.data),
};

export const valido = (r) => Boolean(r) && texto(r.id) && Object.hasOwn(VALIDAR, r.tipo) && Number.isFinite(r.criadoEm)
  && Number.isFinite(r.alteradoEm) && typeof r.excluido === 'boolean' && VALIDAR[r.tipo](r);

/** Remove o que só faz sentido na viagem compartilhada: a cópia é sempre uma viagem local. */
export const semAcesso = ({ gestorUid, emails, vinculos, autorUid, pessoaIds, ...r }) => r;

/** Lê uma cópia de segurança e a junta aos registros locais. Lança erro sem alterar nada se houver inconsistência. */
export function lerCopia(conteudo, locais) {
  let copia;
  try { copia = JSON.parse(conteudo); } catch { throw new Error('Este arquivo não é uma cópia do app.'); }
  if (copia?.formato !== FORMATO || !Array.isArray(copia.registros)) throw new Error('Este arquivo não é uma cópia do app.');
  if (![1, 2].includes(copia.versao)) throw new Error('Esta cópia é de uma versão mais nova do app. Atualize o app primeiro.');
  const danificada = new Error('A cópia está danificada; nada foi importado.');
  const recebidos = migrar(copia.registros);
  if (!recebidos.every(valido)) throw danificada;
  const juntos = mesclar(locais, recebidos.map(semAcesso));
  const porId = new Map(juntos.map((r) => [r.id, r]));
  const pessoaDe = (id, viagemId) => porId.get(id)?.tipo === 'pessoa' && porId.get(id).viagemId === viagemId;
  for (const r of juntos) {
    const viagem = r.tipo === 'viagem' ? r : porId.get(r.viagemId);
    if (viagem?.tipo !== 'viagem') throw danificada;
    const temMoeda = (m) => m === viagem.moedaBase || viagem.moedas.some((x) => x.codigo === m);
    const ids = r.tipo === 'gasto' ? [r.pagadorId, ...r.divisao.partes.map((p) => p.pessoaId)]
      : r.tipo === 'pagamento' ? [r.de, r.para]
        : r.tipo === 'orcamento' ? r.divisao.partes.map((p) => p.pessoaId) : [];
    if (!ids.every((id) => pessoaDe(id, viagem.id))) throw danificada;
    if (r.moeda && !temMoeda(r.moeda)) throw danificada;
  }
  return juntos;
}

/** Banco local do navegador (IndexedDB). */
export async function abrirBanco() {
  const banco = await new Promise((ok, erro) => {
    const p = indexedDB.open('orcamento-viagem', 1);
    p.onupgradeneeded = () => p.result.createObjectStore('registros', { keyPath: 'id' });
    p.onsuccess = () => ok(p.result);
    p.onerror = () => erro(p.error);
  });
  const executar = (modo, acao) => new Promise((ok, erro) => {
    const t = banco.transaction('registros', modo);
    const pedido = acao(t.objectStore('registros'));
    t.oncomplete = () => ok(pedido?.result);
    t.onerror = t.onabort = () => erro(t.error);
  });
  return {
    carregar: () => executar('readonly', (s) => s.getAll()),
    apagar: (ids) => executar('readwrite', (s) => { ids.forEach((id) => s.delete(id)); }),
    gravar: (registros) => executar('readwrite', (s) => { registros.forEach((r) => s.put(r)); }),
  };
}
