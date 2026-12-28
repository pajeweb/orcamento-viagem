import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../js/calculo.js';
import { lerValor, lerTaxa, lerPercentual, daCotacao, cotacaoParaCampo } from '../js/dinheiro.js';

const igual = (...ids) => ({ modo: 'igual', partes: ids.map((pessoaId) => ({ pessoaId })) });
const pct = (o) => ({ modo: 'percentual', partes: Object.entries(o).map(([pessoaId, p]) => ({ pessoaId, pontos: p * 100 })) });
const viagem = {
  moedaBase: 'BRL', moedas: [{ codigo: 'EUR', taxa: 6 }, { codigo: 'JPY', taxa: 0.04 }],
};
const orcamento = { moeda: 'BRL', divisao: pct({ ana: 60, beto: 40 }), referenciaId: 'ana', valorReferencia: 600000 };
const gasto = (o) => ({ taxa: null, moeda: 'BRL', ...o });
const todos = igual('ana', 'beto', 'carla', 'davi', 'eva');

test('leitura de valores', () => {
  assert.equal(lerValor('1.234,56', 'BRL'), 123456);
  assert.equal(lerValor('1.200', 'EUR'), 120000);
  assert.equal(lerValor('12.5', 'EUR'), 1250);
  assert.equal(lerValor('1.200', 'JPY'), 1200);
  for (const t of ['', '0', '-5', 'abc', '1,234', '1,2,3', '12.34,5']) assert.equal(lerValor(t, 'BRL'), null, t);
  for (const t of ['32,5', '32,50', 'R$ 32,5', 'R$32,50', 'r$ 32.5', '32,5 ']) assert.equal(lerValor(t, 'BRL'), 3250, t);
  assert.equal(lerValor('R$ 32,5', 'EUR'), null);
  assert.equal(lerValor('€ 1.200', 'EUR'), 120000);
  assert.equal(lerTaxa('5.432'), 5.432);
  assert.equal(lerTaxa('0'), null);
  assert.equal(lerPercentual('33,33'), 3333);
  assert.equal(lerPercentual('101'), null);
});

test('repartir preserva a soma', () => {
  assert.deepEqual(c.repartir(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(c.repartir(1, [0, 5000, 5000]), [0, 1, 0]);
  for (let i = 0; i < 2000; i++) {
    const pesos = Array.from({ length: 1 + (i % 7) }, () => 1 + Math.floor(Math.random() * 9999));
    const v = Math.floor(Math.random() * 1e11);
    assert.equal(c.repartir(v, pesos).reduce((a, b) => a + b), v);
  }
});

test('orçamento: o valor de uma pessoa define o das demais', () => {
  const r = c.calcularOrcamento(orcamento);
  assert.equal(r.total, 1000000);
  assert.deepEqual([...r.porPessoa], [['ana', 600000], ['beto', 400000]]);
  const t = c.calcularOrcamento({ divisao: pct({ a: 33.33, b: 33.33, c: 33.34 }), referenciaId: 'b', valorReferencia: 100001 });
  assert.equal(t.porPessoa.get('b'), 100001);
  assert.equal([...t.porPessoa.values()].reduce((a, b) => a + b), t.total);
});

test('jantar de € 200 pago por Carla: orçamento perde a parte de cada um, não o desembolso', () => {
  const g = [gasto({ valor: 20000, moeda: 'EUR', pagadorId: 'carla', divisao: todos })];
  const [ana, beto, ...resto] = c.saldosOrcamento(viagem, orcamento, g);
  assert.equal(resto.length, 0);
  assert.deepEqual([ana.gasto, ana.saldo, ana.desembolsado], [24000, 576000, 0]);
  assert.equal(ana.porMoeda.get('EUR'), 4000);
  assert.equal(beto.saldo, 376000);
  const [bloco] = c.acerto(viagem, g, [], 'porMoeda');
  assert.equal(bloco.transferencias.length, 4);
  assert.ok(bloco.transferencias.every((t) => t.para === 'carla' && t.valor === 4000));
});

test('subgrupos: os mesmos gastos alimentam orçamentos independentes', () => {
  const outro = { moeda: 'EUR', divisao: igual('carla', 'davi'), referenciaId: 'davi', valorReferencia: 50000 };
  const g = [gasto({ valor: 20000, moeda: 'EUR', pagadorId: 'carla', divisao: todos }),
    gasto({ valor: 6000, pagadorId: 'ana', divisao: igual('ana', 'davi') })];
  assert.deepEqual(c.saldosOrcamento(viagem, orcamento, g).map((l) => l.saldo), [573000, 376000]);
  assert.deepEqual(c.saldosOrcamento(viagem, outro, g).map((l) => l.saldo), [46000, 45500]);
});

test('conversão: casas decimais, taxa do gasto e moeda do orçamento', () => {
  assert.equal(c.converter(viagem, 1000, 'JPY', 'BRL'), 4000);
  assert.equal(c.converter(viagem, 4000, 'BRL', 'JPY'), 1000);
  assert.equal(c.converter(viagem, 1000, 'EUR', 'BRL', 6.5), 6500);
  assert.equal(c.converter(viagem, 1000, 'EUR', 'EUR', 6.5), 1000);
  assert.equal(c.converter({ ...viagem, moedas: [{ codigo: 'USD', taxa: 1.005 }] }, 100, 'USD', 'BRL'), 101);
  assert.throws(() => c.converter(viagem, 1, 'USD', 'BRL'));
});

test('totais por moeda e unificado', () => {
  const t = c.totais(viagem, [
    gasto({ valor: 1000, moeda: 'EUR' }), gasto({ valor: 1000, moeda: 'EUR', taxa: 7 }), gasto({ valor: 500 })]);
  assert.deepEqual([...t.porMoeda], [['EUR', 2000], ['BRL', 500]]);
  assert.equal(t.unificado, 13500);
});

test('acerto zera após os pagamentos, nos dois modos', () => {
  const ids = ['ana', 'beto', 'carla', 'davi', 'eva'];
  const g = Array.from({ length: 60 }, (_, i) => gasto({
    valor: 1 + Math.floor(Math.random() * 99999), moeda: ['BRL', 'EUR', 'JPY'][i % 3], pagadorId: ids[(i * 7) % 5],
    divisao: i % 2 ? todos : pct({ ana: 12.5, davi: 87.5 }), taxa: i % 5 === 1 ? 6.37 : null,
  }));
  for (const modo of ['unificado', 'porMoeda']) {
    const blocos = c.acerto(viagem, g, [], modo);
    assert.equal(blocos.length, modo === 'unificado' ? 1 : 3);
    const pagos = blocos.flatMap((b) => {
      assert.equal(b.linhas.reduce((a, l) => a + l.saldo, 0), 0);
      assert.ok(b.transferencias.length <= 4);
      return b.transferencias.map((t) => ({ ...t, moeda: b.moeda }));
    });
    for (const b of c.acerto(viagem, g, pagos, modo)) assert.ok(b.linhas.every((l) => l.saldo === 0));
  }
});

test('divisão percentual precisa somar 100%', () => {
  assert.equal(c.erroDivisao(pct({ a: 60, b: 40 })), null);
  assert.match(c.erroDivisao(pct({ a: 60, b: 30 })), /90%/);
  assert.ok(c.erroDivisao(igual()));
});

test('cotação invertida: viagem em euro, com 1 EUR = 6,15 BRL', () => {
  const taxa = daCotacao(6.15, true);
  const v = { moedaBase: 'EUR', moedas: [{ codigo: 'BRL', taxa, invertida: true }] };
  assert.equal(c.converter(v, 61500, 'BRL', 'EUR'), 10000);
  assert.equal(c.converter(v, 10000, 'EUR', 'BRL'), 61500);
  for (const [n, t] of [[6.15, '6,15'], [5.4321, '5,4321'], [1234.5, '1234,5'], [3, '3']]) {
    assert.equal(cotacaoParaCampo(daCotacao(n, true), true), t);
    assert.equal(cotacaoParaCampo(n, false), t);
  }
  assert.equal(cotacaoParaCampo(1 / 3e7, false), '0,00000003333333333');
  assert.equal(daCotacao(null, true), null);
});

test('limite diário se recalcula com os dias e os gastos', () => {
  const v = { inicio: '2027-02-27', dias: 10 };
  assert.equal(c.periodo({}, '2027-03-01'), null);
  assert.deepEqual(c.periodo(v, '2027-02-26'), { fase: 'antes', dias: 10, dia: 0, restantes: 10 });
  assert.deepEqual(c.periodo(v, '2027-02-27'), { fase: 'durante', dias: 10, dia: 1, restantes: 10 });
  assert.deepEqual(c.periodo(v, '2027-03-01'), { fase: 'durante', dias: 10, dia: 3, restantes: 8 });
  assert.deepEqual(c.periodo(v, '2027-03-08'), { fase: 'durante', dias: 10, dia: 10, restantes: 1 });
  assert.equal(c.periodo(v, '2027-03-09').fase, 'depois');
  const em = (d, gasto, hoje) => c.limiteDiario(c.periodo(v, d), 100000, gasto, hoje);
  // antes: passagem já comprada reduz o limite de todos os dias
  assert.deepEqual(em('2027-02-20', 20000, 20000), { limite: 8000, resta: null, proximos: null });
  assert.deepEqual(em('2027-02-27', 0, 0), { limite: 10000, resta: 10000, proximos: 11111 });
  // gastar hoje não muda o limite de hoje, só os seguintes
  assert.deepEqual(em('2027-02-27', 19000, 19000), { limite: 10000, resta: -9000, proximos: 9000 });
  assert.deepEqual(em('2027-02-28', 19000, 0), { limite: 9000, resta: 9000, proximos: 10125 });
  // último dia, e orçamento estourado
  assert.deepEqual(em('2027-03-08', 95000, 2000), { limite: 7000, resta: 5000, proximos: null });
  assert.deepEqual(em('2027-03-01', 120000, 500), { limite: 0, resta: -500, proximos: 0 });
  assert.equal(em('2027-03-09', 0, 0), null);
});

test('hospedagem e passagens ficam fora do limite diário', () => {
  const fixas = new Set(['hospedagem', 'passagens']);
  const orc = { ...orcamento, categorias: [{ categoriaId: 'hospedagem', valor: 300000 }, { categoriaId: 'bar', valor: 50000 }] };
  const g = (valor, categoriaId, divisao = igual('ana', 'beto')) => gasto({ valor, categoriaId, pagadorId: 'ana', divisao });
  const ver = (gastos) => { const s = c.separarFixos(viagem, orc, gastos, fixas); return [s.total, s.porPessoa.get('ana'), s.porPessoa.get('beto'), s.diarios.length]; };
  assert.deepEqual(ver([]), [300000, 180000, 120000, 0]); // só a reserva, 60/40
  assert.deepEqual(ver([g(100000, 'hospedagem'), g(7000, 'bar')]), [300000, 170000, 130000, 1]); // pagar o reservado não muda o total separado
  assert.deepEqual(ver([g(340000, 'hospedagem')]), [340000, 170000, 170000, 0]); // passou da reserva
  assert.deepEqual(ver([g(80000, 'passagens', igual('ana'))]), [380000, 260000, 120000, 0]); // sem reserva: conta o gasto
  assert.deepEqual(ver([g(80000, 'passagens', igual('carla'))]), [300000, 180000, 120000, 0]); // de quem não está no orçamento
});
