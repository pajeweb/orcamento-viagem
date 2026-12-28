// Categorias de gasto e dedução pelo nome do lugar. Na dúvida devolve null: a tela pergunta.
import { semAcento } from './voz.js';

export const PADRAO = [
  ['mercado', 'Mercado'], ['restaurante', 'Restaurante'], ['bar', 'Bar'], ['transporte', 'Transporte'], ['hospedagem', 'Hospedagem'], ['passagens', 'Passagens'],
  ['passeios', 'Passeios'], ['compras', 'Compras'], ['saude', 'Saúde'], ['outros', 'Outros'],
].map(([id, nome]) => ({ id, nome, foraDoDia: ['hospedagem', 'passagens'].includes(id) }));

/** `foraDoDia`: a categoria não entra no limite diário. Listas gravadas antes dessa opção recebem o padrão e a categoria Passagens. */
export function categoriasDe({ categorias }) {
  if (!categorias) return PADRAO;
  const lista = categorias.map((c) => ({ ...c, foraDoDia: c.foraDoDia ?? /^(hospeda|hote[li]|passage[mn])/.test(semAcento(c.nome)) }));
  if (categorias.some((c) => 'foraDoDia' in c) || lista.some((c) => c.id === 'passagens' || /^passage[mn]/.test(semAcento(c.nome)))) return lista;
  return [...lista, PADRAO.find((c) => c.id === 'passagens')];
}

// Tipo de lugar ou serviço: decide sozinho.
const LUGARES = {
  mercado: 'mercado supermercado hipermercado minimercado mercearia hortifruti sacolao',
  restaurante: 'restaurante pizzaria lanchonete churrascaria hamburgueria sorveteria cafeteria cantina bistro trattoria osteria rodizio ifood',
  bar: 'bar barzinho boteco botequim pub cervejaria adega choperia balada boate',
  transporte: 'taxi uber cabify onibus metro trem bonde aeroporto barco balsa ferry transfer gasolina combustivel posto estacionamento pedagio locadora',
  passagens: 'passagem passagens voo aviao',
  hospedagem: 'hotel pousada hostel albergue airbnb hospedagem resort',
  passeios: 'museu ingresso passeio tour excursao parque teatro cinema castelo zoologico aquario',
  compras: 'loja shopping souvenir lembranca lembrancinha presente roupa',
  saude: 'farmacia drogaria remedio medico hospital dentista',
};
// O que se consumiu: só vale se nenhum lugar foi citado ("jantar no Bar do Peixe" é bar).
const CONSUMO = {
  restaurante: 'almoco jantar janta lanche cafe pizza hamburguer sorvete sobremesa',
  bar: 'cerveja chope chopp drink drinque caipirinha happy',
};
const indice = (grupos) => new Map(Object.entries(grupos).flatMap(([id, lista]) => lista.split(' ').map((p) => [p, id])));
const POR_LUGAR = indice(LUGARES);
const POR_CONSUMO = indice(CONSUMO);

const palavras = (t) => semAcento(t).split(/[^a-z0-9]+/).filter(Boolean);
const singular = (p) => (p.length > 3 ? p.replace(/s$/, '') : p);

/**
 * @param {string} descricao
 * @param {{id:string,nome:string}[]} categorias
 * @param {{descricao:string,categoriaId?:string|null}[]} anteriores gastos já lançados, do mais novo ao mais antigo
 */
export function inferir(descricao, categorias, anteriores = []) {
  let lista = palavras(descricao);
  // "Passagem de metrô" é transporte do dia a dia.
  if (lista.some((p) => /^(metro|bonde|circular)$/.test(p))) lista = lista.filter((p) => !/^passage(m|ns)$/.test(p));
  if (!lista.length) return null;
  const existe = (id) => categorias.some((c) => c.id === id);
  // Mesmo nome já classificado antes: repete a escolha.
  const igual = anteriores.find((g) => existe(g.categoriaId) && palavras(g.descricao).join(' ') === lista.join(' '));
  if (igual) return igual.categoriaId;
  const nomes = categorias.filter((c) => c.id !== 'outros').map((c) => [c.id, palavras(c.nome).map(singular)]).filter(([, n]) => n.length);
  const base = lista.map(singular);
  // Vale a primeira palavra reconhecida: "Restaurante do Mercado" é restaurante.
  for (let i = 0; i < base.length; i++) {
    const porNome = nomes.find(([, n]) => n.every((p, k) => base[i + k] === p));
    if (porNome) return porNome[0];
    const id = POR_LUGAR.get(lista[i]) ?? POR_LUGAR.get(base[i]);
    if (existe(id)) return id;
    if (id === 'passagens' && existe('transporte')) return 'transporte';
  }
  for (const [i, p] of base.entries()) {
    const id = POR_CONSUMO.get(lista[i]) ?? POR_CONSUMO.get(p);
    if (existe(id)) return id;
  }
  return null;
}
