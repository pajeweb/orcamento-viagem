import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretar } from '../js/voz.js';

const pessoas = ['Ana', 'Beto', 'Carla', 'Davi', 'Eva Lima'].map((nome) => ({ id: nome.split(' ')[0].toLowerCase(), nome }));
const ctx = { pessoas, moedas: ['BRL', 'EUR', 'USD', 'ARS', 'JPY'], moedaPadrao: 'EUR', euId: 'ana' };
const TODOS = 'ana,beto,carla,davi,eva';

const casos = [
  ['jantar, 200 euros, Carla pagou, dividido entre todos', 'Jantar', 20000, 'EUR', 'carla', TODOS],
  ['Jantar 200 € Carla pagou dividido entre todos', 'Jantar', 20000, 'EUR', 'carla', TODOS],
  ['almoço R$ 45,50 eu paguei dividido entre eu e Beto', 'Almoço', 4550, 'BRL', 'ana', 'ana,beto'],
  ['Beto pagou quarenta e cinco euros e cinquenta centavos no táxi para Ana e Beto', 'Táxi', 4550, 'EUR', 'beto', 'ana,beto'],
  ['hotel mil e duzentos reais pago pela Eva entre todos menos Davi', 'Hotel', 120000, 'BRL', 'eva', 'ana,beto,carla,eva'],
  ['hotel 2 mil reais pago por Davi dividido por 5', 'Hotel', 200000, 'BRL', 'davi', TODOS],
  ['hotel R$ 1.200 pago por mim para todos', 'Hotel', 120000, 'BRL', 'ana', TODOS],
  ['um café 5 dólares paguei só para mim', 'Um café', 500, 'USD', 'ana', 'ana'],
  ['museu 30 pesos Karla pagou entre Karla e Beto', 'Museu', 3000, 'ARS', 'carla', 'carla,beto'],
  ['ingresso para o museu 60 euros Eva Lima pagou entre todos', 'Ingresso para o museu', 6000, 'EUR', 'eva', TODOS],
  ['trem 1500 ienes Beto pagou entre Ana, Beto e Carla', 'Trem', 1500, 'JPY', 'beto', 'ana,beto,carla'],
];
for (const [frase, descricao, valor, moeda, pagador, partes] of casos) {
  test(frase, () => {
    const r = interpretar(frase, ctx);
    assert.deepEqual(
      [r.descricao, r.valor, r.moeda, r.pagadorId, r.divisao.partes.map((p) => p.pessoaId).join()],
      [descricao, valor, moeda, pagador, partes], JSON.stringify(r));
    assert.deepEqual(r.avisos, []);
  });
}

for (const frase of [
  'mercado 80 euros ontem Beto pagou Ana 60% e Beto 40%',
  'mercado 80 euros ontem Beto pagou dividido 60% para Ana e 40% para Beto',
  'mercado oitenta euros ontem Beto pagou sessenta por cento Ana quarenta por cento Beto',
]) {
  test(frase, () => {
    const r = interpretar(frase, ctx);
    assert.deepEqual(r.divisao, { modo: 'percentual', partes: [{ pessoaId: 'ana', pontos: 6000 }, { pessoaId: 'beto', pontos: 4000 }] });
    assert.deepEqual([r.descricao, r.valor, r.pagadorId, r.diasAtras, r.avisos], ['Mercado', 8000, 'beto', 1, []]);
  });
}

test('o que falta vira aviso, não palpite silencioso', () => {
  const r = interpretar('padaria 12', ctx);
  assert.deepEqual([r.descricao, r.valor, r.moeda, r.pagadorId], ['Padaria', 1200, 'BRL', 'ana']);
  assert.equal(r.moedaDita, false); // a tela mostra que a moeda foi suposta
  assert.equal(r.avisos.length, 2);
  const libra = interpretar('pub 20 libras paguei entre todos', ctx);
  assert.equal(libra.moeda, null);
  assert.equal(libra.avisos.length, 1);
  assert.equal(interpretar('jantar 50 euros Zuleica pagou entre todos', ctx).pagadorId, null);
  assert.match(interpretar('jantar 50 euros paguei entre Ana e Zuleica', ctx).avisos.join(), /Zuleica/);
  assert.equal(interpretar('jantar 50 euros paguei', { ...ctx, euId: null }).pagadorId, null);
  assert.equal(interpretar('', ctx).valor, null);
  assert.equal(interpretar('🍕 pizza 20 euros paguei entre todos', ctx).valor, 2000);
});

const grupo = ['Alexandre', 'João', 'Maria', 'Pedro'].map((nome) => ({ id: nome, nome }));
const P50 = 'Alexandre:5000 João:2500 Maria:2500';
for (const [frase, descricao, partes] of [
  ['Bar do Peixe, R$100, pago por Alexandre, 50% para Alexandre, 25% para João, 25% para Maria', 'Bar do Peixe', P50],
  ['Bar do Peixe cem reais pago por Alexandre cinquenta por cento para Alexandre vinte e cinco por cento para João vinte e cinco por cento para Maria', 'Bar do Peixe', P50],
  ['Bar do Peixe R$ 100 pago pelo Alexandre 50 por cento pro Alexandre 25 por cento pro João 25 por cento pra Maria', 'Bar do Peixe', P50],
  ['Bar do Peixe R$ 100 Alexandre pagou metade para Alexandre 25% João 25% Maria', 'Bar do Peixe', P50],
  ['no Bar do Peixe gastei R$ 100,00 paguei eu, 50% meu, 25% do João e 25% da Maria', 'Bar do Peixe', P50],
  ['Bar do João R$ 100 pago por Alexandre metade para Alexandre e metade para Maria', 'Bar do João', 'Alexandre:5000 Maria:5000'],
  ['Presente para Maria R$ 100 paguei 50% João e 50% Pedro', 'Presente para Maria', 'João:5000 Pedro:5000'],
  ['Presente para Maria R$ 100 paguei dividido entre João e Pedro', 'Presente para Maria', 'João: Pedro:'],
  ['Padaria Pão para Todos 100 reais paguei entre Pedro e Maria', 'Padaria Pão para Todos', 'Pedro: Maria:'],
  ['Bar do Peixe R$ 100 paguei para João e Maria 50% cada um', 'Bar do Peixe', 'João: Maria:'],
]) {
  test(frase, () => {
    const r = interpretar(frase, { pessoas: grupo, moedas: ['EUR', 'BRL'], moedaPadrao: 'EUR', euId: 'Alexandre' });
    assert.deepEqual([r.descricao, r.valor, r.moeda, r.pagadorId, r.divisao.partes.map((p) => `${p.pessoaId}:${p.pontos ?? ''}`).join(' '), r.avisos],
      [descricao, 10000, 'BRL', 'Alexandre', partes, []]);
  });
}

test('reais nas várias formas em que a fala chega escrita', () => {
  const ler = (f, moedas = ['EUR', 'BRL']) => interpretar(`${f} pago por Alexandre entre todos`, { pessoas: grupo, moedas, moedaPadrao: moedas[0], euId: 'Alexandre' });
  for (const f of ['R$ 32,50', 'R$32,50', 'R$\u00a032,50', 'r$ 32,50', 'R $ 32,50', '$ 32,50', 'R＄ 32,50', 'BRL 32,50', 'R$ 32.50', 'R$ 32,50 reais',
    '32,50 reais', '32,50 R$', '32,50 em reais', 'em reais 32,50', 'reais 32,50', 'valor em real, 32,50', '32,50, moeda real', '32:50 reais',
    '32 reais e 50 centavos', '32 reais e 50', '32 e 50 reais', '32 vírgula 50 reais', 'R$ 32 e 50 centavos', 'trinta e dois reais e cinquenta centavos',
    'trinta e dois e cinquenta reais', 'trinta e dois vírgula cinquenta reais']) {
    const r = ler(`restaurante X, ${f}`);
    assert.deepEqual([r.descricao, r.valor, r.moeda, r.avisos], ['Restaurante X', 3250, 'BRL', []], f);
  }
  for (const f of ['R$ 32,5', 'R$32,5', '$ 32,5', '32,5 reais', '32 vírgula 5 reais', 'trinta e dois vírgula cinco reais', 'R$ 32.5']) {
    const r = ler(`restaurante X, ${f}`, ['BRL', 'EUR']);
    assert.deepEqual([r.descricao, r.valor, r.moeda], ['Restaurante X', 3250, 'BRL'], f);
  }
  for (const [f, descricao, valor, moeda] of [
    ['restaurante 10 R$ 32,50', 'Restaurante 10', 3250, 'BRL'], ['Hotel Real 32 euros', 'Hotel Real', 3200, 'EUR'], ['bala R$ 50 centavos', 'Bala', 50, 'BRL'],
    ['bala 50 centavos de real', 'Bala', 50, 'BRL'], ['hotel R$ 1.232,50', 'Hotel', 123250, 'BRL'], ['hotel duzentos e cinquenta reais', 'Hotel', 25000, 'BRL'],
    ['hotel dois mil trezentos e quarenta e cinco reais', 'Hotel', 234500, 'BRL'], ['bar 32 real', 'Bar', 3200, 'BRL'],
  ]) {
    const r = ler(f);
    assert.deepEqual([r.descricao, r.valor, r.moeda], [descricao, valor, moeda], f);
  }
  assert.match(ler('bar R$ 10', ['EUR']).avisos.join(), /BRL.*não está cadastrada/);
  assert.equal(ler('bar $ 10', ['USD', 'ARS', 'BRL']).moeda, null);
});

test('valor em reais dentro de frases inteiras', () => {
  const valores = ['R$ 52,45', '52,45 reais', '52 reais e 45 centavos', '52 reais e 45', '52 e 45 reais', 'R$ 52 45', 'R$ 52 e 45', '52 reais 45 centavos', '52 reais 45',
    'R$ 52,45 centavos', 'R$ 52 reais e 45 centavos', 'R$ 52 reais 45', '52 reais com 45 centavos', 'R$ 52, 45', 'RS 52,45', 'R 52,45', 'rs 52,45', '52,45 reis'];
  const frases = [(v) => `restaurante X ${v}`, (v) => `Restaurante X, ${v}.`, (v) => `${v} restaurante X`, (v) => `gastei ${v} no restaurante X`,
    (v) => `restaurante X ${v} pago por Alexandre 50% para Alexandre 25% para João 25% para Maria`, (v) => `restaurante X ${v} dividido entre todos`,
    (v) => `restaurante X ${v} Alexandre pagou`, (v) => `restaurante X entre Alexandre e Maria ${v}`, (v) => `restaurante X ${v} 50 por cento Alexandre 50 por cento Maria`];
  for (const v of valores) {
    for (const f of frases) {
      const r = interpretar(f(v), { pessoas: grupo, moedas: ['EUR', 'BRL'], moedaPadrao: 'EUR', euId: 'Alexandre' });
      assert.deepEqual([r.descricao.toLowerCase(), r.valor, r.moeda, r.moedaAusente], ['restaurante x', 5245, 'BRL', null], f(v));
    }
  }
  assert.equal(interpretar('bar R$ 10', { pessoas: grupo, moedas: ['EUR'], moedaPadrao: 'EUR', euId: null }).moedaAusente, 'BRL');
});

test('moeda que o Chrome apagou do texto final', () => {
  const final = 'restaurante da baixinha 55,48 pago por Alexandre 53% para Alexandre';
  const ler = (outras, moedas = ['EUR', 'BRL']) => interpretar(final, { pessoas: grupo, moedas, moedaPadrao: 'EUR', euId: 'Alexandre', outras });
  for (const o of ['restaurante da baixinha 55 reais', 'restaurante da baixinha R$ 55,48 pago', 'restaurante da baixinha cinquenta e cinco reais e quarenta']) {
    const r = ler(['restaurante da baixinha 55,48 pago por', o, 'restaurante']);
    assert.deepEqual([r.valor, r.moeda, r.descricao, r.avisos], [5548, 'BRL', 'Restaurante da baixinha', []], o);
  }
  assert.equal(ler(['restaurante da baixinha 55']).moeda, 'BRL');
  assert.equal(ler([], ['EUR', 'USD']).moeda, null);
  assert.equal(ler([]).moedaDita, false);
  assert.equal(ler([], ['EUR']).moeda, 'EUR');
  assert.equal(ler(['baixinha 55 reais'], ['EUR']).moedaAusente, 'BRL');
});

test('quando falta uma única pessoa, o resto do percentual é dela', () => {
  const partes = (f, n) => interpretar(`bar 100 reais pago por Alexandre ${f}`, { pessoas: grupo.slice(0, n), moedas: ['BRL'], moedaPadrao: 'BRL', euId: 'Alexandre' }).divisao.partes.map((p) => p.pontos);
  assert.deepEqual(partes('53% para Alexandre', 2), [5300, null]);
  assert.deepEqual(partes('53% para Alexandre', 3), [5300]);
  assert.deepEqual(partes('50% para Alexandre 25% para João', 3), [5000, 2500, null]);
  assert.deepEqual(partes('100% para Alexandre', 2), [10000]);
  assert.deepEqual(partes('60% Alexandre e 40% João', 3), [6000, 4000]);
});
