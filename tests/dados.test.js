import test from 'node:test';
import assert from 'node:assert/strict';
import { migrar, mesclar, gerarCopia, lerCopia } from '../js/dados.js';

const base = { criadoEm: 1, alteradoEm: 1, excluido: false };
const viagem = { ...base, id: 'v', tipo: 'viagem', nome: 'Lisboa', moedaBase: 'BRL', moedas: [], modoAcerto: 'unificado' };
const ana = { ...base, id: 'a', tipo: 'pessoa', viagemId: 'v', nome: 'Ana' };
const gasto = {
  ...base, id: 'g', tipo: 'gasto', viagemId: 'v', descricao: 'Café', valor: 500, moeda: 'BRL', taxa: null,
  data: '2026-12-28', pagadorId: 'a', divisao: { modo: 'igual', partes: [{ pessoaId: 'a' }] },
};

test('vale a versão alterada por último, inclusive exclusão', () => {
  const excluido = { ...gasto, excluido: true, alteradoEm: 5 };
  assert.equal(mesclar([gasto], [excluido])[0].excluido, true);
  assert.equal(mesclar([excluido], [gasto])[0].excluido, true);
});

test('moeda cadastrada em só um aparelho não se perde', () => {
  const outra = { ...viagem, moedas: [{ codigo: 'EUR', taxa: 6 }] };
  assert.deepEqual(mesclar([{ ...viagem, alteradoEm: 9 }], [outra])[0].moedas, outra.moedas);
});

test('ida e volta da cópia', () => {
  const tudo = [viagem, ana, gasto];
  assert.deepEqual(lerCopia(gerarCopia(tudo), []), tudo);
  assert.deepEqual(lerCopia(gerarCopia(tudo), tudo), tudo);
});

test('cópia inválida é recusada', () => {
  assert.throws(() => lerCopia('x', []));
  assert.throws(() => lerCopia('{}', []));
  assert.throws(() => lerCopia(gerarCopia([viagem, gasto]), []), /danificada/);
  for (const ruim of [{ valor: 1.5 }, { valor: '5' }, { moeda: 'EUR' }, { moeda: '<b>' }, { divisao: { modo: 'igual', partes: [] } }]) {
    assert.throws(() => lerCopia(gerarCopia([viagem, ana, { ...gasto, ...ruim }]), []), /danificada/);
  }
});

test('orçamento único da primeira versão vira registro próprio, igual em qualquer aparelho', () => {
  const orcamento = { moeda: 'BRL', divisao: { modo: 'igual', partes: [{ pessoaId: 'a' }] }, referenciaId: 'a', valorReferencia: 1000 };
  const antigos = [{ ...viagem, orcamento }, ana];
  const novos = migrar(antigos);
  assert.deepEqual(novos.map((r) => r.tipo), ['viagem', 'orcamento', 'pessoa']);
  assert.ok(!('orcamento' in novos[0]));
  assert.equal(novos[1].valorReferencia, 1000);
  assert.deepEqual(migrar(novos), novos);
  assert.deepEqual(migrar([{ ...viagem, orcamento: null }]), [viagem]);
  const copiaV1 = JSON.stringify({ formato: 'orcamento-viagem', versao: 1, registros: antigos });
  assert.deepEqual(lerCopia(copiaV1, novos), novos);
  assert.throws(() => lerCopia(gerarCopia([viagem, ana, { ...novos[1], referenciaId: 'x' }]), []), /danificada/);
});
