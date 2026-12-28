import test from 'node:test';
import assert from 'node:assert/strict';
import { inferir, PADRAO, categoriasDe } from '../js/categorias.js';
import { gastosPorCategoria, saldosOrcamento } from '../js/calculo.js';
import { mesclar } from '../js/dados.js';

test('categoria pelo nome', () => {
  for (const [nome, id] of [
    ['Bar do Peixe', 'bar'], ['Restaurante da Baixinha', 'restaurante'], ['Restaurante do Mercado', 'restaurante'], ['Mercado Municipal', 'mercado'],
    ['jantar no Bar do Peixe', 'bar'], ['Jantar', 'restaurante'], ['Táxi para o restaurante', 'transporte'], ['Metrô', 'transporte'],
    ['Ingressos do museu', 'passeios'], ['Farmácia', 'saude'], ['Pousada do Sol', 'hospedagem'], ['Cervejas', 'bar'],
    ['Passagem aérea', 'passagens'], ['Passagens de trem', 'passagens'], ['Voo para Lisboa', 'passagens'], ['Passagem de metrô', 'transporte'], ['Ônibus', 'transporte'],
    ['Barbearia', null], ['Casa da Maria', null], ['Outros', null], ['', null],
  ]) assert.equal(inferir(nome, PADRAO), id, nome);
});

test('categoria própria, excluída e escolha anterior', () => {
  const lista = [...PADRAO.filter((c) => c.id !== 'bar'), { id: 'x', nome: 'Aulas de surfe' }];
  assert.equal(inferir('Aula de surfe com João', lista), 'x');
  assert.equal(inferir('Bar do Peixe', lista), null);
  const antes = [{ descricao: 'casa da maria', categoriaId: 'outros' }, { descricao: 'Bar do Peixe', categoriaId: 'restaurante' }];
  assert.equal(inferir('Casa da Maria', PADRAO, antes), 'outros');
  assert.equal(inferir('Bar do Peixe', PADRAO, antes), 'restaurante');
  assert.equal(inferir('Bar do Peixe', PADRAO, [{ descricao: 'Bar do Peixe', categoriaId: 'sumiu' }]), 'bar');
});

test('gasto por categoria fecha com o gasto das pessoas do orçamento', () => {
  const viagem = { moedaBase: 'EUR', moedas: [{ codigo: 'BRL', taxa: 0.16 }] };
  const divisao = (...ids) => ({ modo: 'igual', partes: ids.map((pessoaId) => ({ pessoaId })) });
  const orc = { moeda: 'EUR', divisao: divisao('a', 'b'), referenciaId: 'a', valorReferencia: 50000 };
  const g = (valor, categoriaId, ...ids) => ({ valor, moeda: 'BRL', taxa: null, categoriaId, pagadorId: 'a', divisao: divisao(...ids) });
  const gastos = [g(10000, 'bar', 'a', 'b', 'c'), g(3333, 'bar', 'a'), g(5001, undefined, 'b', 'c'), g(700, 'sumiu', 'a'), g(900, 'mercado', 'c')];
  const r = gastosPorCategoria(viagem, orc, gastos, new Set(['bar', 'mercado']));
  assert.deepEqual([...r.keys()], ['bar', null]);
  assert.equal([...r.values()].reduce((x, y) => x + y), saldosOrcamento(viagem, orc, gastos).reduce((x, l) => x + l.gasto, 0));
});

test('categoria criada em outro aparelho não se perde ao juntar cópias', () => {
  const v = { id: 'v', tipo: 'viagem', moedas: [], alteradoEm: 1 };
  const nova = { id: 'x', nome: 'Surfe' };
  const [r] = mesclar([{ ...v, alteradoEm: 9 }], [{ ...v, categorias: [...PADRAO, nova] }]);
  assert.deepEqual(r.categorias, [...PADRAO, nova]);
  assert.equal(mesclar([v], [{ ...v, alteradoEm: 2 }])[0].categorias, undefined);
});

test('listas de categorias gravadas antes do limite diário', () => {
  const antiga = PADRAO.filter((c) => c.id !== 'passagens').map(({ id, nome }) => ({ id, nome }));
  const fora = (l) => l.filter((c) => c.foraDoDia).map((c) => c.id);
  assert.deepEqual(fora(categoriasDe({ categorias: antiga })), ['hospedagem', 'passagens']);
  assert.deepEqual(fora(categoriasDe({ categorias: [{ id: 'x', nome: 'Passagem aérea' }, { id: 'y', nome: 'Hotéis' }] })), ['x', 'y']);
  // depois de gravada com a opção, vale a escolha: excluir Passagens ou mudar a marca não volta atrás
  const gravada = categoriasDe({ categorias: antiga }).filter((c) => c.id !== 'passagens').map((c) => ({ ...c, foraDoDia: c.id === 'compras' }));
  assert.deepEqual(categoriasDe({ categorias: gravada }), gravada);
  assert.equal(inferir('Passagem aérea', gravada), 'transporte');
});
