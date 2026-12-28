// Testa firestore.rules contra o simulador, sem passar pelo app. Rode com: npm run test:regras
import test from 'node:test';
import assert from 'node:assert/strict';

const BASE = 'http://localhost:8180/v1/projects/orcamento-viagem/databases/(default)/documents';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sufixo = Date.now().toString(36);
const V = `v${sufixo}`;
const usuario = (nome, verificado = true) => ({
  uid: nome, email: `${nome}@x.com`,
  token: `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: 'https://securetoken.google.com/orcamento-viagem', aud: 'orcamento-viagem', sub: nome, user_id: nome,
    email: `${nome}@x.com`, email_verified: verificado, iat: 1, exp: 9999999999, auth_time: 1, firebase: { sign_in_provider: 'google.com', identities: {} },
  })}.`,
});
const [ana, beto, carla, zeca] = ['ana', 'beto', 'carla', 'zeca'].map((n) => usuario(n));
const val = (v) => (Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
  : typeof v === 'object' ? { mapValue: { fields: campos(v) } } : typeof v === 'number' ? { integerValue: v } : { stringValue: v });
const campos = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
async function pedir(u, metodo, caminho, corpo) {
  const r = await fetch(BASE + caminho, {
    method: metodo, headers: { 'content-type': 'application/json', ...(u && { authorization: `Bearer ${u.token}` }) }, body: corpo && JSON.stringify(corpo),
  });
  return { ok: r.ok, status: r.status, corpo: await r.json() };
}
const gravar = (u, caminho, d) => pedir(u, 'PATCH', caminho, { fields: campos(d) });
const ler = (u, caminho) => pedir(u, 'GET', caminho);
const buscar = async (u, pai, colecao, campo, valor) => {
  const r = await pedir(u, 'POST', `${pai}:runQuery`, { structuredQuery: {
    from: [{ collectionId: colecao }], ...(campo && { where: { fieldFilter: { field: { fieldPath: campo }, op: 'ARRAY_CONTAINS', value: { stringValue: valor } } } }) } });
  return r.ok ? r.corpo.filter((x) => x.document).length : 'recusado';
};
const permitido = async (p, m) => assert.equal((await p).status, 200, m);
const recusado = async (p, m) => assert.equal((await p).status, 403, m);

const viagem = {
  id: V, tipo: 'viagem', gestorUid: 'ana', emails: ['ana@x.com', 'beto@x.com', 'carla@x.com'],
  vinculos: { 'ana@x.com': 'pa', 'beto@x.com': 'pb', 'carla@x.com': 'pc' },
};
const reg = (id, tipo, autorUid) => ({ id, tipo, viagemId: V, autorUid });
const orc = (id, ...pessoaIds) => ({ id, tipo: 'orcamento', viagemId: V, pessoaIds });
const r = `/viagens/${V}`;

test('regras de acesso', async (t) => {
  await t.test('viagem: só o gestor grava; só participantes leem', async () => {
    await recusado(gravar(zeca, r, viagem), 'criar em nome de outro');
    await recusado(gravar(null, r, viagem));
    await permitido(gravar(ana, r, viagem));
    await permitido(ler(beto, r));
    await recusado(ler(zeca, r));
    await recusado(ler(null, r));
    await recusado(ler(usuario('beto', false), r), 'e-mail não verificado');
    await recusado(gravar(beto, r, { ...viagem, gestorUid: 'beto' }), 'tomar a gestão');
    await recusado(gravar(beto, r, viagem));
    await recusado(gravar(ana, r, { ...viagem, emails: ['ana@x.com'] }), 'vínculo sem e-mail');
    assert.equal(await buscar(beto, '', 'viagens', 'emails', 'beto@x.com'), 1);
    assert.equal(await buscar(zeca, '', 'viagens', 'emails', 'beto@x.com'), 'recusado');
    assert.equal(await buscar(zeca, '', 'viagens'), 'recusado');
  });
  await t.test('gastos: todos veem; altera só o autor ou o gestor', async () => {
    await permitido(gravar(beto, `${r}/registros/g1`, reg('g1', 'gasto', 'beto')));
    await recusado(gravar(beto, `${r}/registros/g2`, reg('g2', 'gasto', 'ana')), 'lançar em nome de outro');
    await recusado(gravar(beto, `${r}/registros/p1`, reg('p1', 'pessoa', 'beto')), 'participante criar pessoa');
    await permitido(gravar(ana, `${r}/registros/p1`, reg('p1', 'pessoa', 'ana')));
    await recusado(gravar(zeca, `${r}/registros/g3`, reg('g3', 'gasto', 'zeca')));
    assert.equal(await buscar(carla, r, 'registros'), 2);
    assert.equal(await buscar(zeca, r, 'registros'), 'recusado');
    await recusado(gravar(carla, `${r}/registros/g1`, reg('g1', 'gasto', 'beto')));
    await recusado(gravar(carla, `${r}/registros/g1`, reg('g1', 'gasto', 'carla')), 'tomar autoria');
    await recusado(gravar(beto, `${r}/registros/g1`, reg('g1', 'pessoa', 'beto')), 'trocar o tipo');
    await permitido(gravar(beto, `${r}/registros/g1`, reg('g1', 'gasto', 'beto')));
    await permitido(gravar(ana, `${r}/registros/g1`, reg('g1', 'gasto', 'beto')));
    await recusado(pedir(beto, 'DELETE', `${r}/registros/g1`));
  });
  await t.test('orçamentos: gestor vê e gere todos; cada um vê só o seu', async () => {
    await permitido(gravar(ana, `${r}/orcamentos/o1`, orc('o1', 'pa', 'pb')));
    await permitido(gravar(ana, `${r}/orcamentos/o2`, orc('o2', 'pc')));
    await permitido(ler(beto, `${r}/orcamentos/o1`));
    await recusado(ler(beto, `${r}/orcamentos/o2`));
    await recusado(ler(carla, `${r}/orcamentos/o1`));
    await recusado(gravar(beto, `${r}/orcamentos/o1`, orc('o1', 'pa', 'pb')), 'participante alterar');
    assert.equal(await buscar(ana, r, 'orcamentos'), 2);
    assert.equal(await buscar(beto, r, 'orcamentos', 'pessoaIds', 'pb'), 1);
    assert.equal(await buscar(beto, r, 'orcamentos', 'pessoaIds', 'pc'), 'recusado');
    assert.equal(await buscar(beto, r, 'orcamentos'), 'recusado');
    assert.equal(await buscar(zeca, r, 'orcamentos', 'pessoaIds', 'pb'), 'recusado');
  });
  await t.test('quem é retirado perde o acesso', async () => {
    await permitido(gravar(ana, r, { ...viagem, emails: ['ana@x.com', 'carla@x.com'], vinculos: { 'ana@x.com': 'pa', 'carla@x.com': 'pc' } }));
    await recusado(ler(beto, r));
    await recusado(ler(beto, `${r}/orcamentos/o1`));
    await recusado(gravar(beto, `${r}/registros/g1`, reg('g1', 'gasto', 'beto')));
  });
});
