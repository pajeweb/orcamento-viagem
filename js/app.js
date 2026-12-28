import * as D from './dinheiro.js';
import * as C from './calculo.js';
import { interpretar } from './voz.js';
import { categoriasDe, inferir } from './categorias.js';
import { abrirBanco, gerarCopia, lerCopia, migrar, semAcesso } from './dados.js';

// ---------- HTML com escape automático ----------
class Html { constructor(t) { this.t = t; } toString() { return this.t; } }
const escapar = (v) => {
  if (v instanceof Html) return v.t;
  if (Array.isArray(v)) return v.map(escapar).join('');
  if (v === null || v === undefined || v === false) return '';
  return String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
};
const h = (partes, ...valores) => new Html(partes.reduce((a, p, i) => a + escapar(valores[i - 1]) + p));

const $ = (s, raiz = document) => raiz.querySelector(s);
const $$ = (s, raiz = document) => [...raiz.querySelectorAll(s)];
const app = $('#app');
const folha = $('#folha');
const ICONE_MIC = h`<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;

// ---------- Estado ----------
let banco;
let registros = new Map(); // tudo o que as telas usam: `locais` + `online`
let locais = new Map(); // viagens que só existem neste aparelho
let online = []; // viagens compartilhadas, vindas do servidor
let idsOnline = new Set();
let nuvem = null; // módulo nuvem.js; null enquanto não carrega
let usuario = null;
let carregando = false;
let criando = false; // pediu "Nova viagem": não trocar de tela quando chegarem dados
// Atalho de uma viagem: o app abre com ?viagem=ID.
let pedida = new URLSearchParams(location.search).get('viagem');
if (location.search) history.replaceState(null, '', location.pathname);
let viagemId = pedida || localStorage.getItem('viagemAtual');
let aba = 'gastos';

const ativos = (tipo) => [...registros.values()].filter((r) => r.tipo === tipo && !r.excluido);
const temMoeda = (r) => !r.moeda || codigos(viagemAtual()).includes(r.moeda);
const daViagem = (tipo) => ativos(tipo).filter((r) => r.viagemId === viagemId && temMoeda(r));
/** Lançado sem internet enquanto o gestor removia a moeda: não dá para converter, mas também não pode sumir calado. */
const semTaxa = () => [...registros.values()].filter((r) => r.viagemId === viagemId && !r.excluido && !temMoeda(r));
const viagemAtual = () => ativos('viagem').find((v) => v.id === viagemId) ?? null;
const nome = (id) => registros.get(id)?.nome ?? '?';
const nomeCategoria = (id) => categoriasDe(viagemAtual()).find((c) => c.id === id)?.nome ?? 'Sem categoria';
const codigos = (v) => [v.moedaBase, ...v.moedas.map((m) => m.codigo)];
/** Quem usa este aparelho: preferência local, nunca vai para a cópia. */
const estaOnline = (v = viagemAtual()) => idsOnline.has(v?.id);
/** Em viagem compartilhada, só o gestor altera pessoas, moedas, orçamentos e a própria viagem. */
const souGestor = (v = viagemAtual()) => !estaOnline(v) || v.gestorUid === usuario?.uid;
const possoAlterar = (r) => souGestor() || r.autorUid === usuario?.uid;
const euId = () => {
  if (estaOnline()) return viagemAtual().vinculos[usuario?.email] ?? null;
  const id = localStorage.getItem(`eu:${viagemId}`);
  return id && !registros.get(id)?.excluido && registros.has(id) ? id : null;
};

function pessoasEmUso() {
  const ids = new Set(daViagem('orcamento').flatMap((o) => o.divisao.partes.map((p) => p.pessoaId)));
  for (const g of daViagem('gasto')) { ids.add(g.pagadorId); g.divisao.partes.forEach((p) => ids.add(p.pessoaId)); }
  for (const p of daViagem('pagamento')) ids.add(p.de).add(p.para);
  return ids;
}
/** Inclui alguém excluído em outro aparelho que ainda apareça em algum lançamento. */
function pessoas() {
  const uso = pessoasEmUso();
  return [...registros.values()].filter((r) => r.tipo === 'pessoa' && r.viagemId === viagemId && (!r.excluido || uso.has(r.id)))
    .sort((a, b) => a.criadoEm - b.criadoEm || a.id.localeCompare(b.id));
}

async function gravar(...novos) {
  const agora = Date.now();
  const prontos = novos.map((r) => ({
    ...r, id: r.id ?? crypto.randomUUID(), excluido: r.excluido ?? false, criadoEm: r.criadoEm ?? agora,
    alteradoEm: Math.max(agora, (registros.get(r.id)?.alteradoEm ?? 0) + 1),
  }));
  try {
    const viagemDe = (r) => (r.tipo === 'viagem' ? r.id : r.viagemId);
    const paraNuvem = prontos.filter((r) => idsOnline.has(viagemDe(r))).map((r) => nuvem.comAcesso(r, usuario.uid));
    const daqui = prontos.filter((r) => !idsOnline.has(viagemDe(r)));
    if (daqui.length) await banco.gravar(daqui);
    daqui.forEach((r) => locais.set(r.id, r));
    if (paraNuvem.length) nuvem.gravar(paraNuvem, (e) => recado(nuvem.mensagem(e)));
    [...daqui, ...paraNuvem].forEach((r) => registros.set(r.id, r));
  } catch (e) {
    recado('Não consegui salvar neste aparelho. Verifique o espaço livre.');
    throw e;
  }
  return prontos;
}
function remontar() {
  idsOnline = new Set(online.filter((r) => r.tipo === 'viagem').map((r) => r.id));
  const daqui = [...locais.values()].filter((r) => !idsOnline.has(r.viagemId ?? r.id));
  registros = new Map([...daqui, ...online].map((r) => [r.id, r]));
}
const alterarViagem = (mudancas) => gravar({ ...viagemAtual(), ...mudancas });
function escolherViagem(id) {
  viagemId = id;
  criando = false;
  if (id) localStorage.setItem('viagemAtual', id); else localStorage.removeItem('viagemAtual');
  aba = 'gastos';
}

// ---------- Datas (sempre no fuso do aparelho) ----------
const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const diaRelativo = (atras) => { const d = new Date(); d.setDate(d.getDate() - atras); return isoLocal(d); };
const dataCurta = (iso) => new Date(`${iso}T12:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const ultimoDia = (inicio, dias) => { const d = new Date(`${inicio}T12:00`); d.setDate(d.getDate() + dias - 1); return isoLocal(d); };
function dataPorExtenso(iso) {
  if (iso === diaRelativo(0)) return 'Hoje';
  if (iso === diaRelativo(1)) return 'Ontem';
  return new Date(`${iso}T12:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

// ---------- Recado e folha ----------
let temporizador;
function recado(texto, botao, acao, fixo = false) {
  const el = $('#recado');
  clearTimeout(temporizador);
  el.innerHTML = h`<span>${texto}</span>${botao && h`<button type="button">${botao}</button>`}`;
  if (botao) $('button', el).onclick = () => { el.hidden = true; acao(); };
  el.hidden = false;
  el.dataset.fixo = fixo ? '1' : '';
  if (!fixo) temporizador = setTimeout(() => { el.hidden = true; }, 6000);
}

let aoFechar = null;
function abrirFolha(conteudo) {
  aoFechar?.();
  aoFechar = null;
  folha.innerHTML = conteudo;
  if (!folha.open) folha.showModal();
  folha.scrollTop = 0;
}
folha.addEventListener('close', () => { aoFechar?.(); aoFechar = null; folha.innerHTML = ''; });
folha.addEventListener('click', (e) => { if (e.target.closest('[data-fechar]')) folha.close(); });

/** Liga o envio de um formulário; a função devolve o texto do erro ou nada se deu certo. */
function aoEnviar(form, acao) {
  let ocupado = false;
  form.addEventListener('input', () => { $('.erro', form).textContent = ''; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (ocupado) return;
    ocupado = true;
    try {
      const erro = await acao();
      $('.erro', form).textContent = erro ?? '';
      if (!erro) { folha.close(); desenhar(); }
    } finally { ocupado = false; }
  });
}
const rodape = (texto, extra) => h`<p class="erro" role="alert"></p><div class="rodape">${extra}
  <button type="button" class="botao" data-fechar>Cancelar</button><button class="botao cheio">${texto}</button></div>`;
const opcoesMoeda = (lista, atual) => lista.map((c) => h`<option value="${c}" ${c === atual && 'selected'}>${c} · ${D.nomeMoeda(c)}</option>`);
const opcoesPessoa = (lista, atual) => lista.map((p) => h`<option value="${p.id}" ${p.id === atual && 'selected'}>${p.nome}</option>`);

// ---------- Divisão entre pessoas (usada no orçamento e nos gastos) ----------
function campoDivisao(titulo, lista, divisao) {
  const igual = divisao.modo === 'igual';
  return h`<fieldset class="divisao ${igual && 'igual'}"><legend>${titulo}</legend>
    <div class="segmentos">
      <label><input type="radio" name="modo" value="igual" ${igual && 'checked'}>Partes iguais</label>
      <label><input type="radio" name="modo" value="percentual" ${!igual && 'checked'}>Percentual</label>
    </div>
    <div>${lista.map((p) => {
      const parte = divisao.partes.find((x) => x.pessoaId === p.id);
      return h`<div class="pessoa" data-pessoa="${p.id}">
        <label><input type="checkbox" id="part-${p.id}" ${parte && 'checked'}>${p.nome}</label>
        <input class="pct" id="pct-${p.id}" inputmode="decimal" autocomplete="off" aria-label="Percentual de ${p.nome}" placeholder="%"
          value="${parte?.pontos !== undefined && parte?.pontos !== null ? String(parte.pontos / 100).replace('.', ',') : ''}">
        <output></output></div>`;
    })}</div></fieldset>`;
}

/** Lê a divisão da tela. Um único percentual em branco recebe o que falta para 100%. */
function lerDivisao(form) {
  const modo = $('[name=modo]:checked', form).value;
  const linhas = $$('.pessoa', form).filter((l) => $('[type=checkbox]', l).checked);
  if (modo === 'igual') return { modo, partes: linhas.map((l) => ({ pessoaId: l.dataset.pessoa })) };
  const partes = linhas.map((l) => {
    const t = $('.pct', l).value.replace('%', '').trim();
    return { pessoaId: l.dataset.pessoa, pontos: t ? D.lerPercentual(t) ?? NaN : null };
  });
  const vazias = partes.filter((p) => p.pontos === null);
  const falta = 10000 - partes.reduce((a, p) => a + (p.pontos ?? 0), 0);
  if (vazias.length === 1 && falta >= 0) vazias[0].pontos = falta;
  return { modo, partes };
}
/** Ao digitar percentuais, se falta uma única pessoa para chegar a 100%, ela entra com o resto; sai se deixar de faltar. */
function completarDivisao(form, e) {
  if (!e?.target.matches?.('.pct')) return;
  const linhas = $$('.pessoa', form);
  const auto = [...linhas].find((l) => l.dataset.auto === '1');
  if (auto) {
    auto.dataset.auto = '';
    if ($('.pct', auto).value.trim() || auto.contains(e.target)) return;
    $('[type=checkbox]', auto).checked = false;
  }
  const fora = [...linhas].filter((l) => !$('[type=checkbox]', l).checked);
  const { partes } = lerDivisao(form);
  if (fora.length !== 1 || !partes.length || partes.some((p) => !(p.pontos >= 0)) || partes.reduce((a, p) => a + p.pontos, 0) >= 10000) return;
  $('.pct', fora[0]).value = '';
  $('[type=checkbox]', fora[0]).checked = true;
  fora[0].dataset.auto = '1';
}
function erroNaDivisao(d) {
  if (d.partes.some((p) => Number.isNaN(p.pontos))) return 'Há um percentual inválido.';
  if (d.partes.some((p) => p.pontos === null)) return 'Preencha os percentuais dos participantes.';
  return C.erroDivisao(d);
}
/** Mostra quanto cabe a cada um enquanto se digita. `valores`: Map pessoaId → valor, ou null. */
function mostrarPartes(form, d, valores, moeda) {
  $('.divisao', form).classList.toggle('igual', d.modo === 'igual');
  for (const l of $$('.pessoa', form)) {
    const parte = d.partes.find((p) => p.pessoaId === l.dataset.pessoa);
    const campo = $('.pct', l);
    campo.hidden = d.modo === 'igual';
    campo.disabled = !parte;
    campo.placeholder = !campo.value && parte?.pontos ? D.formatarPercentual(parte.pontos) : '%';
    $('output', l).textContent = valores?.has(l.dataset.pessoa) ? D.formatar(valores.get(l.dataset.pessoa), moeda) : '';
  }
}

// ---------- Nova viagem ----------
function telaNova() {
  return h`<div class="placa"><header><h1 class="total">Sua viagem, conta certa</h1></header></div>
  <main><form id="nova">
    <p>Controle os gastos do grupo e, para quem quiser, o orçamento de cada um.</p>
    ${usuario ? h`<div class="aviso"><p>Você entrou como <strong>${usuario.email}</strong>.${!idsOnline.size && ' Nenhuma viagem foi compartilhada com este e-mail. Peça ao gestor que cadastre exatamente este endereço, ou crie uma viagem abaixo.'}</p></div>
      <button type="button" class="botao" data-acao="sair">Sair desta conta</button>`
      : h`<p>Já participa de uma viagem compartilhada?</p><button type="button" class="botao" data-acao="entrar">Entrar com Google</button>`}
    <label class="campo"><span>Nome da viagem</span><input name="nome" required maxlength="60" autocomplete="off" placeholder="Ex.: Lisboa, julho"></label>
    <label class="campo"><span>Seu nome</span><input name="eu" required maxlength="40" autocomplete="off"></label>
    <label class="campo"><span>Demais pessoas, uma por linha</span><textarea name="outros" rows="4" required></textarea></label>
    <label class="campo"><span>Moeda principal</span><select name="moeda">${opcoesMoeda(D.MOEDAS, 'BRL')}</select>
      <span class="suave">É nela que os gastos são unificados. Não muda depois.</span></label>
    <p class="erro" role="alert"></p>
    <div class="acoes"><button class="botao cheio">Criar viagem</button>
    <button type="button" class="botao" data-acao="importar">Importar cópia</button>
    ${ativos('viagem').length > 0 && h`<button type="button" class="botao" data-acao="viagens">Minhas viagens</button>`}</div>
  </form></main>`;
}
const repetido = (nomes) => new Set(nomes.map((n) => n.toLowerCase())).size < nomes.length;

function ligarNova() {
  const form = $('#nova');
  aoEnviar(form, async () => {
    const f = form.elements;
    const nomes = [f.eu.value, ...f.outros.value.split(/[\n,;]/)].map((n) => n.trim()).filter(Boolean);
    if (!f.nome.value.trim() || !f.eu.value.trim()) return 'Preencha o nome da viagem e o seu.';
    if (nomes.length < 2) return 'Inclua pelo menos mais uma pessoa.';
    if (nomes.some((n) => n.length > 40)) return 'Use nomes de até 40 letras.';
    if (repetido(nomes)) return 'Há nomes repetidos. Diferencie-os, por exemplo com o sobrenome.';
    const id = crypto.randomUUID();
    const agora = Date.now();
    const salvos = await gravar(
      { id, tipo: 'viagem', nome: f.nome.value.trim(), moedaBase: f.moeda.value, moedas: [], modoAcerto: 'unificado' },
      ...nomes.map((n, i) => ({ tipo: 'pessoa', viagemId: id, nome: n, criadoEm: agora + i })),
    );
    localStorage.setItem(`eu:${id}`, salvos[1].id);
    escolherViagem(id);
    aba = 'viagem';
    navigator.storage?.persist?.();
    recado('Viagem criada. Cadastre as outras moedas, se houver.');
    return null;
  });
}

// ---------- Abas ----------
function telaGastos(v) {
  const gastos = daViagem('gasto').sort((a, b) => b.data.localeCompare(a.data) || b.criadoEm - a.criadoEm);
  if (!gastos.length) {
    return h`<div class="vazio"><h2>Nenhum gasto ainda</h2>
      <p>Toque em Falar e diga, por exemplo: “jantar, 200 reais, ${nome(pessoas()[0]?.id)} pagou, dividido entre todos”.</p></div>`;
  }
  const dias = Map.groupBy ? Map.groupBy(gastos, (g) => g.data) : gastos.reduce((m, g) => m.set(g.data, [...(m.get(g.data) ?? []), g]), new Map());
  return [...dias].map(([data, lista]) => h`<section><h2 class="dia">${dataPorExtenso(data)}</h2><ul class="linhas">${lista.map((g) => h`
    <li><button class="item" data-acao="gasto" data-id="${g.id}"><span>${g.descricao}<br><span class="suave">${nomeCategoria(g.categoriaId)}<br>${nome(g.pagadorId)} pagou, ${quantos(g)}${g.divisao.modo === 'percentual' && h`<br>${cadaUm(C.dividir(g.valor, g.divisao), g.moeda)}`}</span></span>
    <span class="num"><strong>${D.formatar(g.valor, g.moeda)}</strong>${g.moeda !== v.moedaBase
      && h`<br><span class="suave">${D.formatar(C.converter(v, g.valor, g.moeda, v.moedaBase, g.taxa), v.moedaBase)}</span>`}</span></button></li>`)}</ul></section>`);
}
/** "Alexandre R$ 50,00, João R$ 25,00" */
const cadaUm = (partes, moeda) => [...partes].filter(([, valor]) => valor > 0).map(([id, valor]) => `${nome(id)} ${D.formatar(valor, moeda)}`).join(' · ');
function quantos(g) {
  const partes = g.divisao.partes.filter((p) => g.divisao.modo === 'igual' || p.pontos > 0);
  if (partes.length === 1) return `só para ${nome(partes[0].pessoaId)}`;
  return partes.length === pessoas().length ? 'para todos' : `para ${partes.length} pessoas`;
}

function telaOrcamento(v) {
  const orcamentos = daViagem('orcamento').sort((a, b) => a.criadoEm - b.criadoEm);
  if (!orcamentos.length && !souGestor()) {
    return h`<div class="vazio"><h2>Você não participa de um orçamento</h2><p>Só o gestor da viagem pode criar um orçamento e incluir você.</p></div>`;
  }
  if (!orcamentos.length) {
    return h`<div class="vazio"><h2>Sem orçamento definido</h2>
      <p>Escolha quem participa, o percentual de cada um e o valor de uma única pessoa. O app calcula o das demais. Pode haver vários orçamentos, um para cada subgrupo. Quem ficar de fora continua normalmente nos gastos e no acerto.</p>
      <button class="botao cheio" data-acao="orcamento">Definir orçamento</button></div>`;
  }
  const gastos = daViagem('gasto');
  // Pode acontecer ao juntar a cópia de outro aparelho, ou em dados anteriores a esta regra.
  const repetidas = pessoas().filter((p) => orcamentos.filter((o) => o.divisao.partes.some((x) => x.pessoaId === p.id)).length > 1);
  const livres = pessoas().some((p) => !orcamentos.some((o) => o.divisao.partes.some((x) => x.pessoaId === p.id)));
  return h`${repetidas.length > 0 && h`<p class="aviso">Em mais de um orçamento: ${repetidas.map((p) => p.nome).join(', ')}. Cada pessoa deve ficar em um só; altere um deles.</p>`}
    ${orcamentos.map((o) => blocoOrcamento(v, o, gastos))}
    ${!souGestor() ? '' : livres ? h`<section><button class="botao" data-acao="orcamento">Novo orçamento</button></section>` : h`<p class="suave">Todas as pessoas já têm orçamento.</p>`}`;
}
const deHoje = (gastos) => gastos.filter((g) => g.data === diaRelativo(0));
const enumerar = (l) => new Intl.ListFormat('pt-BR').format(l);
/** Texto do limite diário de uma pessoa, categoria ou orçamento. */
function textoDiario(d, moeda) {
  if (!d) return '';
  if (d.resta === null) return h`<span class="num">${D.formatar(d.limite, moeda)}</span> por dia`;
  return d.resta < 0 ? h`Hoje <strong class="num negativo">passou ${D.formatar(-d.resta, moeda)}</strong> do limite de ${D.formatar(d.limite, moeda)}`
    : h`Hoje ainda pode <strong class="num">${D.formatar(d.resta, moeda)}</strong> de ${D.formatar(d.limite, moeda)}`;
}
function blocoDiario(p, moeda, orcado, gasto, gastoHoje, separado, fixas) {
  if (!p) return souGestor() && h`<p class="suave">Para ver o limite de gasto por dia, informe os dias da viagem.</p><button class="botao" data-acao="dias">Informar os dias da viagem</button>`;
  const planejado = h`Planejado: ${D.formatar(Math.floor(Math.max(orcado, 0) / p.dias), moeda)} por dia, em ${p.dias} ${p.dias > 1 ? 'dias' : 'dia'}.`;
  if (p.fase === 'depois') return h`<p class="suave">A viagem terminou. ${planejado}</p>`;
  const d = C.limiteDiario(p, orcado, gasto, gastoHoje);
  return h`<div class="diario"><h3>${p.fase === 'antes' ? 'Limite por dia' : `Limite de hoje, dia ${p.dia} de ${p.dias}`}</h3>
    <div class="valor num">${D.formatar(d.limite, moeda)}</div>
    ${p.fase === 'durante' && h`<p>${d.resta < 0 ? h`Hoje já foram ${D.formatar(gastoHoje, moeda)}: <strong class="negativo">passou ${D.formatar(-d.resta, moeda)}</strong>.`
      : h`Hoje já foram ${D.formatar(gastoHoje, moeda)}. Ainda pode gastar <strong>${D.formatar(d.resta, moeda)}</strong>.`}</p>`}
    ${d.proximos !== null && gastoHoje > 0 && h`<p>A partir de amanhã: <strong>${D.formatar(d.proximos, moeda)}</strong> por dia.</p>`}
    <p class="suave">${planejado}</p>
    ${fixas.length > 0 && h`<p class="suave">${separado > 0 ? `Fora desta conta: ${D.formatar(separado, moeda)} de ${enumerar(fixas.map((c) => c.nome))}.`
      : `${enumerar(fixas.map((c) => c.nome))} ${fixas.length > 1 ? 'ficam' : 'fica'} fora desta conta.${souGestor() ? ' Reserve o valor delas em “Alterar”, na divisão por categoria, para descontá-lo desde já.' : ''}`}</p>`}</div>`;
}
function blocoOrcamento(v, o, gastos) {
  const { moeda, divisao } = o;
  const linhas = C.saldosOrcamento(v, o, gastos);
  const soma = (k) => linhas.reduce((a, l) => a + l[k], 0);
  const p = C.periodo(v, diaRelativo(0));
  const fixas = categoriasDe(v).filter((c) => c.foraDoDia);
  const fixo = C.separarFixos(v, o, gastos, new Set(fixas.map((c) => c.id)));
  const doDia = new Map(C.saldosOrcamento(v, o, fixo.diarios).map((l) => [l.pessoaId, l.gasto]));
  const hoje = new Map(C.saldosOrcamento(v, o, deHoje(fixo.diarios)).map((l) => [l.pessoaId, l.gasto]));
  const somar = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  return h`<section><h2>${o.nome}</h2>
    <p>Restam <strong class="num">${D.formatar(soma('saldo'), moeda)}</strong> de <span class="num">${D.formatar(soma('orcado'), moeda)}</span></p>
    ${blocoDiario(p, moeda, soma('orcado') - fixo.total, somar(doDia), somar(hoje), fixo.total, fixas)}
    ${linhas.map((l) => {
      const pontos = divisao.partes.find((p) => p.pessoaId === l.pessoaId).pontos;
      return h`<div class="saldo"><h3>${nome(l.pessoaId)}${pontos !== undefined && h` <span class="suave">${D.formatarPercentual(pontos)}</span>`}</h3>
      <div class="valor num ${l.saldo < 0 && 'negativo'}">${D.formatar(l.saldo, moeda)}</div>
      <progress class="${l.saldo < 0 && 'estourou'}" max="${Math.max(l.orcado, 1)}" value="${Math.min(l.gasto, Math.max(l.orcado, 1))}" aria-label="Parte usada do orçamento"></progress>
      ${p && p.fase !== 'depois' && h`<p>${textoDiario(C.limiteDiario(p, l.orcado - fixo.porPessoa.get(l.pessoaId), doDia.get(l.pessoaId), hoje.get(l.pessoaId)), moeda)}</p>`}
      <dl><dt>Orçamento</dt><dd>${D.formatar(l.orcado, moeda)}</dd>
      <dt>Parte nos gastos</dt><dd>${D.formatar(l.gasto, moeda)}</dd>
      ${(l.porMoeda.size > 1 || (l.porMoeda.size > 0 && !l.porMoeda.has(moeda))) && [...l.porMoeda].map(([m, val]) => h`<dt class="suave">em ${m}</dt><dd class="suave">${D.formatar(val, m)}</dd>`)}
      <dt class="suave">Desembolsou (não altera o saldo)</dt><dd class="suave">${D.formatar(l.desembolsado, moeda)}</dd></dl></div>`;
    })}
    ${blocoCategorias(v, o, gastos, soma('orcado'), p)}
    ${souGestor() && h`<button class="botao" data-acao="orcamento" data-id="${o.id}">Alterar ${o.nome}</button>`}</section>`;
}

function blocoCategorias(v, o, gastos, total, p) {
  const lista = categoriasDe(v);
  const limites = new Map((o.categorias ?? []).map((c) => [c.categoriaId, c.valor]));
  const gasto = C.gastosPorCategoria(v, o, gastos, new Set(lista.map((c) => c.id)));
  const hoje = C.gastosPorCategoria(v, o, deHoje(gastos), new Set(lista.map((c) => c.id)));
  const linhas = [...lista, { id: null, nome: 'Sem categoria' }].filter((c) => limites.has(c.id) || gasto.has(c.id));
  if (!linhas.length) return '';
  const livre = total - [...limites.values()].reduce((a, b) => a + b, 0);
  return h`<div class="por-categoria"><h3>Por categoria</h3>${linhas.map((c) => {
    const usado = gasto.get(c.id) ?? 0;
    const limite = limites.get(c.id);
    const saldo = limite - usado;
    return h`<div><dl><dt>${c.nome}</dt><dd><strong class="${saldo < 0 && 'negativo'}">${limite === undefined ? D.formatar(usado, o.moeda)
      : saldo < 0 ? `passou ${D.formatar(-saldo, o.moeda)}` : `restam ${D.formatar(saldo, o.moeda)}`}</strong></dd></dl>
      ${limite === undefined ? limites.size > 0 && h`<span class="suave">gastos, sem valor reservado</span>`
        : h`<progress class="${saldo < 0 && 'estourou'}" max="${limite}" value="${Math.min(usado, limite)}" aria-label="Parte usada em ${c.nome}"></progress>
        <span class="suave">${D.formatar(usado, o.moeda)} de ${D.formatar(limite, o.moeda)}</span>
        ${p && p.fase !== 'depois' && h`<div class="por-dia ${c.foraDoDia && 'suave'}">${c.foraDoDia ? 'Fora do limite diário' : textoDiario(C.limiteDiario(p, limite, usado, hoje.get(c.id) ?? 0), o.moeda)}</div>`}`}</div>`;
  })}${limites.size > 0 && livre > 0 && h`<p class="suave">Ainda não distribuído entre as categorias: ${D.formatar(livre, o.moeda)}.</p>`}</div>`;
}

function telaAcerto(v) {
  const pagamentos = daViagem('pagamento').sort((a, b) => b.criadoEm - a.criadoEm);
  const gastos = daViagem('gasto');
  const blocos = C.acerto(v, gastos, pagamentos, v.modoAcerto);
  const travado = pagamentos.length > 0;
  const fixo = travado || !souGestor();
  return h`<section><div class="segmentos" role="radiogroup" aria-label="Como acertar">
      <label><input type="radio" name="modoAcerto" value="unificado" ${v.modoAcerto === 'unificado' && 'checked'} ${fixo && 'disabled'}>Tudo em ${v.moedaBase}</label>
      <label><input type="radio" name="modoAcerto" value="porMoeda" ${v.modoAcerto === 'porMoeda' && 'checked'} ${fixo && 'disabled'}>Por moeda</label></div>
    ${!souGestor() ? h`<p class="suave">A forma de acerto é definida pelo gestor.</p>` : travado && h`<p class="suave">Para trocar a forma de acerto, exclua antes os pagamentos registrados.</p>`}</section>
    ${!blocos.length && h`<div class="vazio"><h2>Nada a acertar</h2><p>O acerto aparece assim que houver gastos.</p></div>`}
    ${blocos.map((b) => h`<section><h2>${b.transferencias.length ? `Quem paga a quem, em ${b.moeda}` : `Tudo acertado em ${b.moeda}`}</h2>
      <ul class="linhas">${b.transferencias.map((t) => h`<li class="item"><span>${nome(t.de)} paga a ${nome(t.para)}<br><strong class="num">${D.formatar(t.valor, b.moeda)}</strong></span>
        <button class="botao curto" data-acao="pagar" data-de="${t.de}" data-para="${t.para}" data-valor="${t.valor}" data-moeda="${b.moeda}">Já pagou</button></li>`)}</ul>
      <details><summary>Ver a conta de cada um</summary>${b.linhas.map((l) => h`<div class="saldo"><h3>${nome(l.pessoaId)}</h3><dl>
        <dt>Pagou em gastos</dt><dd>${D.formatar(l.pago, b.moeda)}</dd><dt>Parte que lhe cabe</dt><dd>${D.formatar(l.parte, b.moeda)}</dd>
        ${l.transferido !== 0 && h`<dt>${l.transferido > 0 ? 'Já pagou no acerto' : 'Já recebeu no acerto'}</dt><dd>${D.formatar(Math.abs(l.transferido), b.moeda)}</dd>`}
        <dt><strong>${l.saldo > 0 ? 'A receber' : l.saldo < 0 ? 'A pagar' : 'Quite'}</strong></dt><dd><strong>${D.formatar(Math.abs(l.saldo), b.moeda)}</strong></dd></dl></div>`)}</details></section>`)}
    ${travado && h`<section><h2>Pagamentos registrados</h2><ul class="linhas">${pagamentos.map((p) => h`<li class="item">
      <span>${nome(p.de)} pagou a ${nome(p.para)}<br><span class="suave num">${D.formatar(p.valor, p.moeda)}, ${dataPorExtenso(p.data).toLowerCase()}</span></span>
      ${possoAlterar(p) && h`<button class="botao curto perigo" data-acao="excluir" data-id="${p.id}">Excluir</button>`}</li>`)}</ul></section>`}`;
}

function telaViagem(v) {
  const lista = pessoas();
  const gere = souGestor();
  const emails = Object.fromEntries(Object.entries(v.vinculos ?? {}).map(([e, id]) => [id, e]));
  return h`${blocoOnline(v)}<section><h2>Dias da viagem</h2>
      <p>${v.inicio ? h`${v.dias} ${v.dias > 1 ? 'dias' : 'dia'}, de ${dataCurta(v.inicio)} a ${dataCurta(ultimoDia(v.inicio, v.dias))}.` : 'Não informados. Com eles, o orçamento mostra quanto dá para gastar por dia.'}</p>
      ${gere && h`<button class="botao" data-acao="dias">${v.inicio ? 'Alterar os dias' : 'Informar os dias'}</button>`}</section>
    <section><h2>Moedas e taxas</h2>
      <p class="suave">Principal: ${v.moedaBase}. Mudar uma taxa recalcula todos os gastos nessa moeda, menos os que têm taxa própria.</p>
      ${v.moedas.map((m) => h`<div class="moeda"><div><label for="taxa-${m.codigo}">${rotuloCotacao(v, m)}<br><span class="suave">${D.nomeMoeda(m.codigo)}</span></label>
        ${gere && h`<button class="ligacao" data-acao="inverter" data-id="${m.codigo}">Usar ${rotuloCotacao(v, { ...m, invertida: !m.invertida })}</button>`}</div>
        <input id="taxa-${m.codigo}" data-taxa="${m.codigo}" inputmode="decimal" autocomplete="off" value="${D.cotacaoParaCampo(m.taxa, m.invertida)}" ${!gere && 'disabled'}>
        ${gere && h`<button class="botao curto perigo" data-acao="tirarMoeda" data-id="${m.codigo}" aria-label="Remover ${m.codigo}">Remover</button>`}</div>`)}
      ${gere && h`<button class="botao" data-acao="moeda">Adicionar moeda</button>`}</section>
    <section><h2>Categorias</h2><ul class="linhas">${categoriasDe(v).map((c) => h`<li><button class="item" data-acao="categoria" data-id="${c.id}" ${!gere && 'disabled'}><span>${c.nome}${c.foraDoDia && h`<br><span class="suave">Fora do limite diário</span>`}</span><span class="suave">${gere && 'Editar'}</span></button></li>`)}</ul>
      ${gere && h`<button class="botao" data-acao="categoria">Adicionar categoria</button>`}</section>
    <section><h2>Pessoas</h2><ul class="linhas">${lista.map((p) => h`<li><button class="item" data-acao="pessoa" data-id="${p.id}" ${!gere && 'disabled'}><span>${p.nome}${estaOnline(v) && h`<br><span class="suave">${emails[p.id] ?? 'Sem acesso: falta o e-mail'}</span>`}</span>
        <span class="suave">${p.id === euId() ? 'Você' : gere && 'Editar'}</span></button></li>`)}</ul>
      ${gere && h`<button class="botao" data-acao="pessoa">Adicionar pessoa</button>`}
      ${!estaOnline(v) && h`<label class="campo"><span>Quem é você neste celular</span><select id="eu"><option value="">Não informado</option>${opcoesPessoa(lista, euId())}</select>
      <span class="suave">Assim o app entende “eu paguei” no lançamento por voz.</span></label>`}</section>
    <section><h2>Atalho na tela inicial</h2><p>Um ícone com o nome desta viagem, que abre direto nela.</p>
      <button class="botao" data-acao="atalho">Criar atalho</button></section>
    <section><h2>${estaOnline(v) ? 'Cópia de segurança (opcional)' : 'Cópia dos dados'}</h2>
      ${estaOnline(v) ? h`<p>Não é preciso exportar para sincronizar. A cópia contém o que você vê nesta viagem. Quem a receber verá também os orçamentos incluídos nela.</p>`
        : h`<p>Esta viagem fica só neste celular. Exporte uma cópia de vez em quando: limpar os dados do navegador apaga tudo.</p>
      <p class="suave">Outra pessoa também pode importar a sua cópia; o app junta os lançamentos dos dois.</p>`}
      <div class="acoes"><button class="botao cheio" data-acao="exportar">Exportar cópia</button><button class="botao" data-acao="importar">Importar cópia</button></div></section>
    ${gere && h`<section><h2>Esta viagem</h2><div class="acoes"><button class="botao" data-acao="renomear">Renomear</button><button class="botao perigo" data-acao="excluirViagem">Excluir viagem</button></div></section>`}
    <p class="suave" id="versao">${versao && `Versão do app: ${versao}`}</p>`;
}
/** "1 BRL em EUR" ou, com a cotação invertida, "1 EUR em BRL". */
const rotuloCotacao = (v, m) => (m.invertida ? `1 ${v.moedaBase} em ${m.codigo}` : `1 ${m.codigo} em ${v.moedaBase}`);
function blocoOnline(v) {
  if (estaOnline(v)) {
    const gestor = v.gestorUid === usuario.uid ? 'você' : nome(v.gestorPessoaId);
    return h`<section><h2>Viagem compartilhada</h2><p>Gestor: ${gestor}. Você entrou como ${usuario.email}.</p>
      <p>Tudo sincroniza sozinho entre os celulares do grupo. O que for lançado sem internet é enviado quando a conexão voltar.</p>
      ${souGestor(v) && h`<p class="suave">Para dar acesso a alguém, toque no nome em Pessoas, informe o e-mail da conta Google e envie o endereço do app.</p>`}
      <button class="botao" data-acao="sair">Sair da conta</button></section>`;
  }
  return h`<section><h2>Compartilhar com o grupo</h2>
    <p>Cada um entra com a própria conta Google, vê todos os gastos e só o orçamento de que participa. Você será o gestor e verá tudo.</p>
    <p class="suave">Os dados desta viagem passam a ficar também nos servidores do Google (Firebase).</p>
    ${usuario ? h`<p class="suave">Você entrou como ${usuario.email}.</p><div class="acoes"><button class="botao cheio" data-acao="compartilhar">Compartilhar esta viagem</button><button class="botao" data-acao="sair">Sair da conta</button></div>`
      : h`<button class="botao cheio" data-acao="entrar">Entrar com Google</button>`}</section>`;
}

const ABAS = { gastos: ['Gastos', telaGastos], orcamento: ['Orçamento', telaOrcamento], acerto: ['Acerto', telaAcerto], viagem: ['Viagem', telaViagem] };

let redesenhar = false;
function desenhar() {
  redesenhar = false;
  if (carregando) { app.innerHTML = h`<main><p>Carregando a viagem…</p></main>`; return; }
  const v = viagemAtual();
  if (!v) { app.innerHTML = telaNova(); ligarNova(); return; }
  const fora = semTaxa();
  const t = C.totais(v, daViagem('gasto'));
  const varias = t.porMoeda.size > 1 || (t.porMoeda.size === 1 && !t.porMoeda.has(v.moedaBase));
  app.innerHTML = h`<div class="placa"><header><button class="troca" data-acao="viagens">${v.nome}</button>
      <h1 class="total num">${D.formatar(t.unificado, v.moedaBase)}</h1>
      <div>gastos do grupo</div>
      ${varias && h`<div class="moedas num">${[...t.porMoeda].map(([m, val]) => h`<span>${D.formatar(val, m)}</span>`)}</div>`}</header></div>
    <main>${fora.length > 0 && h`<p class="aviso">Fora das contas, por falta de taxa de conversão: ${fora.map((r) => `${r.descricao ?? r.nome ?? 'pagamento'} (${D.formatar(r.valor ?? r.valorReferencia, r.moeda)})`).join(', ')}. ${souGestor() ? 'Cadastre a moeda na aba Viagem.' : 'Peça ao gestor que cadastre a moeda.'}</p>`}
    ${ABAS[aba][1](v)}</main>
    <div class="base">${aba === 'gastos' && h`<div class="lancar"><button class="voz" data-acao="voz">${ICONE_MIC}Falar</button><button data-acao="gasto">Digitar</button></div>`}
    <nav class="abas" aria-label="Seções"><div>${Object.entries(ABAS).map(([k, [rotulo]]) => h`<button data-aba="${k}" ${k === aba && new Html('aria-current="page"')}>${rotulo}</button>`)}</div></nav></div>`;
}

// ---------- Folhas ----------
/** Moeda sugerida: a do último gasto lançado. */
const moedaRecente = (v) => daViagem('gasto').sort((a, b) => b.criadoEm - a.criadoEm)[0]?.moeda ?? v.moedaBase;
function folhaGasto(gasto, rascunho = null) {
  const v = viagemAtual();
  const lista = pessoas();
  const consulta = gasto && !possoAlterar(gasto);
  const g = gasto ?? rascunho ?? {
    descricao: '', valor: null, moeda: moedaRecente(v), taxa: null, data: diaRelativo(0), pagadorId: euId(),
    divisao: { modo: 'igual', partes: lista.map((p) => ({ pessoaId: p.id })) },
  };
  abrirFolha(h`<form id="f-gasto" autocomplete="off"><h2 id="folha-titulo">${consulta ? 'Gasto' : gasto ? 'Alterar gasto' : rascunho ? 'Confira antes de salvar' : 'Novo gasto'}</h2>
    ${rascunho && h`<div class="aviso"><p>“${rascunho.frase}”</p><p><strong id="cada-um"></strong></p>${rascunho.avisos.length > 0 && h`<ul>${rascunho.avisos.map((a) => h`<li>${a}</li>`)}</ul>`}
      ${g.valor && !g.moedaDita && codigos(v).length > 1 && h`<div id="qual-moeda"><p>${g.moeda ? h`Considerei <strong>${D.nomeMoeda(g.moeda)}</strong>, porque o Chrome não escreveu a moeda. Se foi outra, toque nela:` : h`<strong>Em que moeda?</strong> O Chrome não escreveu.`}</p>
        <div class="acoes">${codigos(v).filter((c) => c !== g.moeda).map((c) => h`<button type="button" class="botao" data-moeda="${c}">${D.nomeMoeda(c)}</button>`)}</div>
        ${rascunho.outras?.length > 0 && h`<details><summary>O que o Chrome ouviu</summary><ul>${rascunho.outras.slice(0, 8).map((o) => h`<li>${o}</li>`)}</ul></details>`}</div>`}</div>`}
    <label class="campo"><span>Local ou descrição</span><input name="descricao" required maxlength="100" value="${g.descricao}"></label>
    <label class="campo"><span>Categoria</span><select name="categoria"><option value="">Escolher ao salvar</option>${categoriasDe(v).map((c) => h`<option value="${c.id}">${c.nome}</option>`)}</select></label>
    <div class="par"><label class="campo"><span>Valor</span><input name="valor" required inputmode="decimal" value="${g.valor ? D.paraCampo(g.valor, g.moeda ?? v.moedaBase) : ''}"></label>
    <label class="campo"><span>Moeda</span><select name="moeda" required>${!g.moeda && h`<option value="">Escolha</option>`}${opcoesMoeda(codigos(v), g.moeda)}</select></label></div>
    <label class="campo" id="campo-taxa"><span id="rotulo-taxa-gasto"></span><input name="taxa" inputmode="decimal" value="${g.taxa ? D.cotacaoParaCampo(g.taxa, v.moedas.find((m) => m.codigo === g.moeda)?.invertida) : ''}"><span class="suave" id="ajuda-taxa"></span></label>
    <div class="par"><label class="campo"><span>Quem pagou</span><select name="pagador" required><option value="">Escolha</option>${opcoesPessoa(lista, g.pagadorId)}</select></label>
    <label class="campo"><span>Data</span><input type="date" name="data" required value="${g.data}"></label></div>
    ${campoDivisao('Quem participa', lista, g.divisao)}
    ${consulta ? h`<p class="suave">Só quem lançou ou o gestor pode alterar este gasto.</p><div class="rodape"><button type="button" class="botao cheio" data-fechar>Fechar</button></div>`
      : rodape('Salvar', gasto && h`<button type="button" class="botao perigo" data-acao="excluir" data-id="${gasto.id}">Excluir</button>`)}</form>`);
  const form = $('#f-gasto');
  const f = form.elements;
  $('#qual-moeda')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-moeda]');
    if (b) { f.moeda.value = b.dataset.moeda; atualizar({ target: f.moeda }); }
  });
  // Acompanha o nome digitado até a pessoa escolher por conta própria.
  let escolhida = categoriasDe(v).some((c) => c.id === g.categoriaId);
  const deduzir = () => {
    const anteriores = daViagem('gasto').filter((x) => x.id !== gasto?.id).sort((a, b) => b.criadoEm - a.criadoEm);
    if (!escolhida) f.categoria.value = inferir(f.descricao.value, categoriasDe(v), anteriores) ?? '';
  };
  if (escolhida) f.categoria.value = g.categoriaId;
  else if (!consulta) deduzir();
  if (consulta && !escolhida) f.categoria.options[0].textContent = 'Sem categoria';
  const atualizar = (e) => {
    const simbolo = e?.target === f.valor && D.moedaDoSimbolo(f.valor.value);
    if (simbolo && codigos(v).includes(simbolo)) f.moeda.value = simbolo;
    if (e?.target === f.categoria) escolhida = Boolean(f.categoria.value);
    if (e?.target === f.descricao) deduzir();
    const moeda = f.moeda.value;
    const estrangeira = Boolean(moeda) && moeda !== v.moedaBase;
    $('#campo-taxa').hidden = !estrangeira;
    const valor = moeda ? D.lerValor(f.valor.value, moeda) : null;
    if (estrangeira) {
      const padrao = C.taxaPadrao(v, moeda);
      const m = v.moedas.find((x) => x.codigo === moeda);
      const taxa = f.taxa.value.trim() ? D.daCotacao(D.lerTaxa(f.taxa.value), m.invertida) : padrao;
      f.taxa.placeholder = `${D.cotacaoParaCampo(padrao, m.invertida)} (padrão da viagem)`;
      $('#rotulo-taxa-gasto').textContent = `${rotuloCotacao(v, m)}, só neste gasto (opcional)`;
      $('#ajuda-taxa').textContent = valor && taxa ? `Equivale a ${D.formatar(C.converter(v, valor, moeda, v.moedaBase, taxa), v.moedaBase)}.` : '';
    }
    completarDivisao(form, e);
    const d = lerDivisao(form);
    const partes = valor && !erroNaDivisao(d) ? C.dividir(valor, d) : null;
    mostrarPartes(form, d, partes, moeda);
    if (moeda && e?.target === f.moeda) $('#qual-moeda')?.remove();
    if (rascunho) $('#cada-um').textContent = partes ? cadaUm(partes, moeda) : '';
  };
  form.addEventListener('input', atualizar);
  atualizar();
  if (consulta) { $$('input, select', form).forEach((c) => { c.disabled = true; }); return; }
  aoEnviar(form, async () => {
    const moeda = f.moeda.value;
    const valor = D.lerValor(f.valor.value, moeda);
    if (!f.descricao.value.trim()) return 'Escreva a descrição.';
    const simbolo = D.moedaDoSimbolo(f.valor.value);
    if (simbolo && !codigos(v).includes(simbolo)) return `${D.nomeMoeda(simbolo)} não está cadastrado nesta viagem. ${souGestor() ? 'Cadastre' : 'Peça ao gestor que cadastre'} na aba Viagem.`;
    if (!valor) return D.casas(moeda) ? 'Valor inválido. Use, por exemplo, 45,90.' : `Valor inválido. ${moeda} não tem centavos.`;
    const temTaxa = moeda !== v.moedaBase && f.taxa.value.trim();
    const taxa = temTaxa ? D.daCotacao(D.lerTaxa(f.taxa.value), v.moedas.find((m) => m.codigo === moeda).invertida) : null;
    if (temTaxa && !taxa) return 'Taxa inválida.';
    const divisao = lerDivisao(form);
    const erro = erroNaDivisao(divisao);
    if (erro) return erro;
    const categoriaId = f.categoria.value || await perguntarCategoria(f.descricao.value.trim());
    if (!categoriaId) return 'Escolha a categoria para salvar.';
    f.categoria.value = categoriaId;
    escolhida = true;
    await gravar({
      ...(gasto ?? { tipo: 'gasto', viagemId }), categoriaId, descricao: f.descricao.value.trim(), valor, moeda, taxa,
      data: f.data.value, pagadorId: f.pagador.value, divisao,
    });
    recado(gasto ? 'Gasto alterado.' : 'Gasto salvo.');
    return null;
  });
}

/** Último passo antes de salvar, quando o nome não basta para saber a categoria. */
function perguntarCategoria(descricao) {
  const janela = $('#escolha');
  janela.innerHTML = h`<h2 id="escolha-titulo">Qual é a categoria?</h2><p>${descricao}</p>
    <div class="grade">${categoriasDe(viagemAtual()).map((c) => h`<button class="botao" value="${c.id}">${c.nome}</button>`)}</div>
    <button class="botao" value="">Voltar</button>`;
  return new Promise((ok) => {
    let resposta = null;
    janela.onclick = (e) => {
      const botao = e.target.closest('button');
      if (botao) { resposta = botao.value || null; janela.close(); }
    };
    janela.onclose = () => { janela.innerHTML = ''; ok(resposta); };
    janela.showModal();
  });
}

function folhaVoz() {
  const v = viagemAtual();
  const Reconhecimento = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
  const [a, b] = pessoas();
  abrirFolha(h`<form id="f-voz"><h2 id="folha-titulo">Lançar por voz</h2>
    <button type="button" class="ouvindo" id="ouvir" ${!Reconhecimento && 'hidden'}>${ICONE_MIC}<span>Tocar para falar</span></button>
    ${!Reconhecimento && h`<p class="aviso">Este navegador não reconhece voz diretamente. Toque no campo abaixo e use o microfone do teclado, ou abra o app no Chrome.</p>`}
    <label class="campo"><span>O que o app entendeu</span><textarea name="frase" rows="3" placeholder="Você também pode escrever aqui"></textarea></label>
    <p class="suave">Diga o quê, o valor com a moeda, quem pagou e quem participa. Ex.: “jantar, 200 euros, ${a?.nome} pagou, dividido entre todos” ou “táxi, 30 reais, eu paguei, ${a?.nome} 60% e ${b?.nome} 40%”.</p>
    <p class="erro" role="alert"></p>
    <div class="rodape"><button type="button" class="botao" data-fechar>Cancelar</button><button class="botao cheio">Continuar</button></div></form>`);
  const form = $('#f-voz');
  const campo = form.elements.frase;
  const erro = $('.erro', form);
  let ouvidas = [];
  const continuar = () => {
    const frase = campo.value.trim();
    if (!frase) { erro.textContent = 'Fale ou escreva o gasto.'; return; }
    const abrir = () => {
      const r = entender();
      // Moeda falada que a viagem não tem: o gestor informa a cotação agora e o gasto continua de onde estava.
      if (r.moedaAusente && souGestor() && !recusou) {
        folhaMoeda(r.moedaAusente, `Você falou em ${D.nomeMoeda(r.moedaAusente)}, que ainda não está cadastrada nesta viagem. Informe a cotação para continuar o gasto.`, (ok) => { recusou = !ok; abrir(); });
      } else folhaGasto(null, { ...r, frase, outras: ouvidas.filter((t) => t !== frase), taxa: null, data: diaRelativo(r.diasAtras) });
    };
    let recusou = false;
    const entender = () => interpretar(frase, { pessoas: pessoas(), moedas: codigos(viagemAtual()), moedaPadrao: moedaRecente(viagemAtual()), euId: euId(), outras: ouvidas });
    abrir();
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); continuar(); });
  if (!Reconhecimento) { campo.focus(); return; }

  const botao = $('#ouvir');
  let sessao = null;
  const situacao = (ativo) => {
    botao.classList.toggle('ativo', ativo);
    $('span', botao).textContent = ativo ? 'Ouvindo… toque para parar' : 'Tocar para falar';
  };
  const MENSAGENS = {
    'not-allowed': 'O microfone está bloqueado. Libere-o nas permissões do site ou escreva abaixo.',
    'service-not-allowed': 'O reconhecimento de voz está bloqueado neste aparelho. Escreva no campo ou use o microfone do teclado.',
    network: 'Sem conexão para reconhecer a voz. Escreva no campo ou use o microfone do teclado.',
    'no-speech': 'Não ouvi nada. Tente de novo.',
    'audio-capture': 'Não encontrei um microfone.',
  };
  const ouvir = () => {
    const s = new Reconhecimento();
    let ouviu = false;
    let falhou = false;
    s.lang = 'pt-BR';
    s.interimResults = true;
    s.continuous = false;
    s.maxAlternatives = 5;
    ouvidas = [];
    s.onresult = (e) => {
      if (sessao !== s) return;
      // O Chrome do Android repete o texto acumulado em resultados sucessivos: vale só o último.
      campo.value = e.results[e.results.length - 1][0].transcript.trim();
      ouviu = Boolean(campo.value);
      const novas = [...e.results].flatMap((r) => [...r].map((x) => x.transcript.trim())).reverse();
      ouvidas = [...new Set([...novas, ...ouvidas])].filter(Boolean);
    };
    s.onerror = (e) => {
      if (sessao !== s) return;
      falhou = true;
      erro.textContent = MENSAGENS[e.error] ?? 'Não consegui reconhecer a voz. Tente de novo ou escreva.';
    };
    s.onend = () => {
      if (sessao !== s) return;
      sessao = null;
      situacao(false);
      if (ouviu && !falhou) continuar();
    };
    sessao = s;
    erro.textContent = '';
    try { s.start(); situacao(true); } catch { sessao = null; erro.textContent = 'Não consegui ligar o microfone.'; }
  };
  const cancelar = () => { const s = sessao; sessao = null; s?.abort(); situacao(false); };
  botao.onclick = () => (sessao ? sessao.stop() : ouvir());
  campo.addEventListener('input', () => { ouvidas = []; cancelar(); });
  aoFechar = cancelar;
  ouvir();
}

/** Cada pessoa participa de um só orçamento: pessoaId → outro orçamento em que ela já está. */
function emOutroOrcamento(id) {
  return new Map(daViagem('orcamento').filter((x) => x.id !== id).flatMap((x) => x.divisao.partes.map((p) => [p.pessoaId, x])));
}

function folhaOrcamento(o) {
  const v = viagemAtual();
  const ocupadas = emOutroOrcamento(o?.id);
  const jaNeste = new Set(o?.divisao.partes.map((p) => p.pessoaId));
  const lista = pessoas().filter((p) => !ocupadas.has(p.id) || jaNeste.has(p.id));
  const fora = pessoas().filter((p) => !lista.includes(p));
  const inicial = lista.some((p) => p.id === euId()) ? [{ pessoaId: euId() }] : [];
  abrirFolha(h`<form id="f-orc" autocomplete="off"><h2 id="folha-titulo">${o ? 'Alterar orçamento' : 'Novo orçamento'}</h2>
    <label class="campo"><span>Nome do orçamento</span><input name="nome" required maxlength="60" placeholder="Ex.: Ana e Beto" value="${o?.nome}"></label>
    ${campoDivisao('Quem participa do orçamento', lista, o?.divisao ?? { modo: 'percentual', partes: inicial })}
    ${fora.length > 0 && h`<p class="suave" id="fora">Já têm orçamento: ${fora.map((p) => `${p.nome} (${ocupadas.get(p.id).nome})`).join(', ')}.</p>`}
    <label class="campo"><span>Pessoa cujo valor você vai informar</span><select name="referencia" required></select></label>
    <div class="par"><label class="campo"><span>Valor dessa pessoa</span><input name="valor" required inputmode="decimal" value="${o ? D.paraCampo(o.valorReferencia, o.moeda) : ''}"></label>
    <label class="campo"><span>Moeda</span><select name="moeda">${opcoesMoeda(codigos(v), o?.moeda ?? v.moedaBase)}</select></label></div>
    <p id="total-orc"></p>
    <details ${o?.categorias?.length > 0 && 'open'}><summary>Dividir o total por categoria (opcional)</summary>
      <p class="suave">Digite um valor ou um percentual do total, como “20%”. Deixe em branco o que não quiser limitar.</p>
      ${categoriasDe(v).map((c) => {
        const valor = o?.categorias?.find((x) => x.categoriaId === c.id)?.valor;
        return h`<div class="fatia" data-categoria="${c.id}"><label for="cat-${c.id}">${c.nome}</label>
          <input id="cat-${c.id}" autocomplete="off" value="${valor ? D.paraCampo(valor, o.moeda) : ''}"><output></output></div>`;
      })}<p id="resto-orc"></p></details>
    ${rodape('Salvar', o && h`<button type="button" class="botao perigo" data-acao="excluir" data-id="${o.id}">Excluir</button>`)}</form>`);
  const form = $('#f-orc');
  const f = form.elements;
  let referencia = o?.referenciaId ?? euId();
  const fixas = new Set(categoriasDe(v).filter((c) => c.foraDoDia).map((c) => c.id));
  const montar = () => {
    const divisao = lerDivisao(form);
    const valorReferencia = D.lerValor(f.valor.value, f.moeda.value);
    const parte = divisao.partes.find((p) => p.pessoaId === f.referencia.value);
    const erro = erroNaDivisao(divisao) ?? (!parte ? 'Escolha a pessoa de referência.'
      : parte.pontos === 0 ? 'A pessoa de referência precisa ter percentual maior que zero.'
        : !valorReferencia ? 'Informe um valor válido.' : null);
    return { erro, orcamento: { moeda: f.moeda.value, divisao, referenciaId: f.referencia.value, valorReferencia } };
  };
  /** Lê a divisão do total por categoria. */
  const lerCategorias = (total, moeda) => {
    const itens = [];
    let erro = null;
    for (const l of $$('.fatia', form)) {
      const t = $('input', l).value.trim();
      const pontos = t.endsWith('%') ? D.lerPercentual(t.slice(0, -1).trim()) : null;
      const valor = pontos ? Math.round((total * pontos) / 10000) : t.endsWith('%') ? null : D.lerValor(t, moeda);
      const zero = /^0*([.,]0*)?%?$/.test(t.replace(/\s/g, ''));
      if (valor) itens.push({ categoriaId: l.dataset.categoria, valor });
      else if (!zero) erro ??= `Valor inválido em ${nomeCategoria(l.dataset.categoria)}.`;
      $('output', l).innerHTML = h`${valor && (t.endsWith('%') ? D.formatar(valor, moeda) : D.formatarPercentual(Math.round((valor * 10000) / total)))}${valor && v.dias && !fixas.has(l.dataset.categoria) && h`<br><span class="suave">${D.formatar(Math.floor(valor / v.dias), moeda)}/dia</span>`}`;
    }
    const resto = total - itens.reduce((a, c) => a + c.valor, 0);
    if (resto < 0) erro ??= `As categorias passam do total em ${D.formatar(-resto, moeda)}.`;
    return { itens, resto, erro };
  };
  const atualizar = (e) => {
    completarDivisao(form, e);
    if (e?.target === f.referencia) referencia = f.referencia.value;
    const participantes = lista.filter((p) => $(`#part-${p.id}`).checked);
    if (!participantes.some((p) => p.id === referencia)) referencia = participantes[0]?.id;
    f.referencia.innerHTML = h`${opcoesPessoa(participantes, referencia)}`;
    const { erro, orcamento } = montar();
    const r = erro ? null : C.calcularOrcamento(orcamento);
    mostrarPartes(form, orcamento.divisao, r?.porPessoa, orcamento.moeda);
    const c = r && lerCategorias(r.total, orcamento.moeda);
    const separado = c ? c.itens.filter((x) => fixas.has(x.categoriaId)).reduce((a, x) => a + x.valor, 0) : 0;
    $('#total-orc').innerHTML = r ? h`Total: <strong>${D.formatar(r.total, orcamento.moeda)}</strong>${v.dias && h`<br><strong>${D.formatar(Math.floor(Math.max(r.total - separado, 0) / v.dias), orcamento.moeda)}</strong> por dia em ${v.dias} ${v.dias > 1 ? 'dias' : 'dia'}${separado > 0 && h`, sem contar ${D.formatar(separado, orcamento.moeda)} de ${enumerar(categoriasDe(v).filter((x) => fixas.has(x.id) && c.itens.some((i) => i.categoriaId === x.id)).map((x) => x.nome))}`}`}` : '';
    $('#resto-orc').textContent = !c ? 'Preencha antes o valor do orçamento.' : c.erro ?? `Falta distribuir: ${D.formatar(c.resto, orcamento.moeda)}.`;
    $('#resto-orc').classList.toggle('negativo', Boolean(c?.erro));
  };
  form.addEventListener('input', atualizar);
  atualizar();
  aoEnviar(form, async () => {
    const { erro, orcamento } = montar();
    const n = f.nome.value.trim();
    if (!n) return 'Dê um nome ao orçamento.';
    if (erro) return erro;
    const repetida = orcamento.divisao.partes.find((p) => emOutroOrcamento(o?.id).has(p.pessoaId));
    const categorias = lerCategorias(C.calcularOrcamento(orcamento).total, orcamento.moeda);
    if (categorias.erro) return categorias.erro;
    if (repetida) return `${nome(repetida.pessoaId)} já está em outro orçamento. Desmarque aqui ou tire do outro.`;
    await gravar({ ...(o ?? { tipo: 'orcamento', viagemId }), nome: n, ...orcamento, categorias: categorias.itens });
    return null;
  });
}

/** Dá acesso à viagem ao e-mail informado (ou retira, se vazio). */
function vincular(pessoaId, email) {
  const vinculos = Object.fromEntries(Object.entries(viagemAtual().vinculos).filter(([, id]) => id !== pessoaId));
  if (email) vinculos[email] = pessoaId;
  return alterarViagem({ vinculos, emails: Object.keys(vinculos) });
}

function folhaPessoa(id) {
  const p = registros.get(id);
  const v = viagemAtual();
  const emailAtual = p && Object.keys(v.vinculos ?? {}).find((e) => v.vinculos[e] === id);
  const gestora = p && estaOnline() && emailAtual === usuario.email;
  const livre = p && !gestora && !pessoasEmUso().has(id) && pessoas().length > 2;
  abrirFolha(h`<form id="f-pessoa"><h2 id="folha-titulo">${p ? 'Editar pessoa' : 'Adicionar pessoa'}</h2>
    <label class="campo"><span>Nome</span><input name="nome" required maxlength="40" autocomplete="off" value="${p?.nome}"></label>
    ${estaOnline() && h`<label class="campo"><span>E-mail da conta Google</span><input name="email" type="email" maxlength="200" autocomplete="off" value="${emailAtual}" ${gestora && 'disabled'}>
      <span class="suave">${gestora ? 'É a conta do gestor.' : 'Dá acesso aos gastos do grupo e ao orçamento de que a pessoa participa. Deixe em branco para não dar acesso.'}</span></label>`}
    ${p ? !livre && h`<p class="suave">Não pode ser excluída: há lançamentos ou orçamento com ela, ou restariam menos de duas pessoas.</p>`
      : h`<p class="suave">Os gastos já lançados não mudam.</p>`}
    ${rodape('Salvar', livre && h`<button type="button" class="botao perigo" data-acao="excluir" data-id="${id}">Excluir</button>`)}</form>`);
  const form = $('#f-pessoa');
  aoEnviar(form, async () => {
    const n = form.elements.nome.value.trim();
    if (!n) return 'Escreva o nome.';
    if (repetido([n, ...pessoas().filter((x) => x.id !== id).map((x) => x.nome)])) return 'Já existe alguém com esse nome.';
    const email = estaOnline() && !gestora ? form.elements.email.value.trim().toLowerCase() : emailAtual ?? '';
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'E-mail inválido.';
    if (email && email !== emailAtual && v.vinculos[email]) return `Este e-mail já é de ${nome(v.vinculos[email])}.`;
    const [salva] = await gravar({ ...(p ?? { tipo: 'pessoa', viagemId }), nome: n });
    if (email !== (emailAtual ?? '')) await vincular(salva.id, email);
    return null;
  });
}

function folhaCategoria(id) {
  const v = viagemAtual();
  const lista = categoriasDe(v);
  const c = lista.find((x) => x.id === id);
  // Conta também o que foi excluído: "Desfazer" pode trazer de volta.
  const emUso = [...registros.values()].some((r) => r.viagemId === viagemId && (r.categoriaId === id || r.categorias?.some((x) => x.categoriaId === id)));
  abrirFolha(h`<form id="f-categoria"><h2 id="folha-titulo">${c ? 'Editar categoria' : 'Adicionar categoria'}</h2>
    <label class="campo"><span>Nome</span><input name="nome" required maxlength="40" autocomplete="off" value="${c?.nome}"></label>
    <label class="marcar"><input type="checkbox" name="fora" ${c?.foraDoDia && 'checked'}>Deixar fora do limite diário</label>
    <p class="suave">Para o que não é gasto do dia a dia, como hotel e passagem.</p>
    ${c && (emUso || lista.length < 2) && h`<p class="suave">Não pode ser excluída, porque já foi usada em gastos ou no orçamento, ou é a única.</p>`}
    ${rodape('Salvar', c && !emUso && lista.length > 1 && h`<button type="button" class="botao perigo" data-acao="tirarCategoria" data-id="${id}">Excluir</button>`)}</form>`);
  const form = $('#f-categoria');
  aoEnviar(form, async () => {
    const n = form.elements.nome.value.trim();
    if (!n) return 'Escreva o nome.';
    if (repetido([n, ...lista.filter((x) => x.id !== id).map((x) => x.nome)])) return 'Já existe uma categoria com esse nome.';
    const foraDoDia = form.elements.fora.checked;
    await alterarViagem({ categorias: c ? lista.map((x) => (x.id === id ? { ...x, nome: n, foraDoDia } : x)) : [...lista, { id: crypto.randomUUID(), nome: n, foraDoDia }] });
    return null;
  });
}

/** `aoConcluir(cadastrou)`: usado quando a moeda é pedida no meio de um gasto. */
function folhaMoeda(sugerida, motivo, aoConcluir) {
  const v = viagemAtual();
  abrirFolha(h`<form id="f-moeda"><h2 id="folha-titulo">Adicionar moeda</h2>${motivo && h`<p class="aviso">${motivo}</p>`}
    <label class="campo"><span>Moeda</span><select name="moeda">${opcoesMoeda(D.MOEDAS.filter((m) => !codigos(v).includes(m)), sugerida)}</select></label>
    <fieldset><legend>Como você tem a cotação?</legend><div class="segmentos">
      <label><input type="radio" name="sentido" value="direta" checked><span></span></label>
      <label><input type="radio" name="sentido" value="invertida"><span></span></label></div></fieldset>
    <label class="campo"><span id="rotulo-taxa"></span><input name="taxa" required inputmode="decimal" autocomplete="off" placeholder="Ex.: 6,25"></label>
    <p class="suave" id="exemplo-taxa"></p>${rodape('Adicionar')}</form>`);
  const form = $('#f-moeda');
  const f = form.elements;
  let cadastrou = false;
  const ler = () => ({ codigo: f.moeda.value, invertida: f.sentido.value === 'invertida' });
  const atualizar = (e) => {
    // Quem viaja costuma ver a cotação em reais: "1 EUR = 6,25 BRL".
    if (!e || e.target === f.moeda) f.sentido.value = f.moeda.value === 'BRL' ? 'invertida' : 'direta';
    const m = ler();
    const [direta, invertida] = $$('.segmentos span', form);
    direta.textContent = `1 ${m.codigo} = ? ${v.moedaBase}`;
    invertida.textContent = `1 ${v.moedaBase} = ? ${m.codigo}`;
    $('#rotulo-taxa').textContent = m.invertida ? `Quanto vale 1 ${v.moedaBase} em ${m.codigo}` : `Quanto vale 1 ${m.codigo} em ${v.moedaBase}`;
    const taxa = D.daCotacao(D.lerTaxa(f.taxa.value), m.invertida);
    const cem = 100 * 10 ** D.casas(m.codigo);
    $('#exemplo-taxa').textContent = taxa
      ? `Confira: ${D.formatar(cem, m.codigo)} equivalem a ${D.formatar(C.converter({ ...v, moedas: [{ ...m, taxa }] }, cem, m.codigo, v.moedaBase), v.moedaBase)}.` : '';
  };
  form.addEventListener('input', atualizar);
  atualizar();
  aoEnviar(form, async () => {
    const taxa = D.daCotacao(D.lerTaxa(f.taxa.value), ler().invertida);
    if (!taxa) return 'Taxa inválida. Use, por exemplo, 6,25.';
    await alterarViagem({ moedas: [...v.moedas, { ...ler(), taxa }] });
    cadastrou = true;
    return null;
  });
  if (aoConcluir) {
    f.taxa.focus();
    folha.addEventListener('close', () => aoConcluir(cadastrou), { once: true });
  }
}

function folhaViagens() {
  abrirFolha(h`<h2 id="folha-titulo">Minhas viagens</h2><ul class="linhas">${ativos('viagem').sort((a, b) => b.criadoEm - a.criadoEm).map((v) => h`
    <li><button class="item" data-acao="abrirViagem" data-id="${v.id}"><span>${v.nome}</span><span class="suave">${v.id === viagemId && 'Aberta'}</span></button></li>`)}</ul>
    <div class="rodape"><button class="botao" data-fechar>Fechar</button><button class="botao cheio" data-acao="novaViagem">Nova viagem</button></div>`);
}

function folhaDias() {
  const v = viagemAtual();
  abrirFolha(h`<form id="f-dias" autocomplete="off"><h2 id="folha-titulo">Dias da viagem</h2>
    <div class="par"><label class="campo"><span>Primeiro dia</span><input type="date" name="inicio" required value="${v.inicio ?? diaRelativo(0)}"></label>
    <label class="campo"><span>Número de dias</span><input name="dias" required inputmode="numeric" maxlength="3" value="${v.dias ?? ''}"></label></div>
    <p id="fim-viagem"></p>
    <p class="suave">O limite de cada dia é o que resta do orçamento dividido pelos dias que faltam. Gastar menos hoje aumenta o limite dos próximos dias; gastar mais, diminui.</p>
    ${rodape('Salvar', v.inicio && h`<button type="button" class="botao perigo" data-acao="tirarDias">Remover</button>`)}</form>`);
  const form = $('#f-dias');
  const f = form.elements;
  const ler = () => {
    const dias = /^\d{1,3}$/.test(f.dias.value.trim()) ? Number(f.dias.value) : 0;
    return f.inicio.value && dias >= 1 && dias <= 365 ? { inicio: f.inicio.value, dias } : null;
  };
  const atualizar = () => { const p = ler(); $('#fim-viagem').textContent = p ? `Último dia: ${dataCurta(ultimoDia(p.inicio, p.dias))}.` : ''; };
  form.addEventListener('input', atualizar);
  atualizar();
  aoEnviar(form, async () => {
    const p = ler();
    if (!p) return 'Informe o primeiro dia e um número de dias de 1 a 365.';
    await alterarViagem(p);
    return null;
  });
}

function folhaRenomear() {
  abrirFolha(h`<form id="f-nome"><h2 id="folha-titulo">Renomear viagem</h2><label class="campo"><span>Nome</span>
    <input name="nome" required maxlength="60" autocomplete="off" value="${viagemAtual().nome}"></label>${rodape('Salvar')}</form>`);
  const form = $('#f-nome');
  aoEnviar(form, async () => {
    const n = form.elements.nome.value.trim();
    if (!n) return 'Escreva o nome.';
    await alterarViagem({ nome: n });
    return null;
  });
}

// ---------- Cópia dos dados ----------
async function exportar() {
  const nomeArquivo = `viagens-${diaRelativo(0)}.json`;
  const conteudo = gerarCopia([...registros.values()].map(semAcesso));
  // O compartilhamento do Android só aceita alguns tipos de arquivo; .txt é um deles.
  const arquivo = new File([conteudo], nomeArquivo.replace('.json', '.txt'), { type: 'text/plain' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([conteudo], { type: 'application/json' }));
  a.download = nomeArquivo;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

function importar() {
  const campo = document.createElement('input');
  campo.type = 'file';
  campo.accept = '.json,.txt,application/json,text/plain';
  campo.onchange = async () => {
    try {
      const conteudo = await campo.files[0].text();
      let juntos = lerCopia(conteudo, [...locais.values()]);
      const jaOnline = juntos.filter((r) => idsOnline.has(r.id) && !locais.has(r.id));
      juntos = juntos.filter((r) => !jaOnline.some((v) => v.id === (r.viagemId ?? r.id)));
      // Viagem excluída aqui, mas presente no arquivo: pergunta em vez de ignorar em silêncio.
      const vivas = new Set(JSON.parse(conteudo).registros.filter((r) => r.tipo === 'viagem' && !r.excluido).map((r) => r.id));
      const voltar = juntos.filter((r) => r.excluido && vivas.has(r.id));
      if (voltar.length && confirm(`Você excluiu ${voltar.map((r) => `“${r.nome}”`).join(', ')} neste celular. Restaurar?`)) {
        juntos = juntos.map((r) => (voltar.includes(r) ? { ...r, excluido: false, alteradoEm: Math.max(Date.now(), r.alteradoEm + 1) } : r));
      }
      await banco.gravar(juntos);
      locais = new Map(juntos.map((r) => [r.id, r]));
      remontar();
      if (!viagemAtual()) escolherViagem(ativos('viagem').find((v) => vivas.has(v.id))?.id ?? null);
      desenhar();
      recado(jaOnline.length ? `Não apliquei a cópia a ${jaOnline.map((v) => `“${v.nome}”`).join(', ')}: a viagem já está compartilhada e vale o que está online.` : 'Cópia importada.');
    } catch (e) { recado(e.message); }
  };
  campo.click();
}

// ---------- Ações ----------
const ACOES = {
  gasto: ({ id }) => folhaGasto(id ? registros.get(id) : null),
  voz: folhaVoz,
  orcamento: ({ id }) => folhaOrcamento(id ? registros.get(id) : null),
  pessoa: ({ id }) => folhaPessoa(id),
  moeda: () => folhaMoeda(),
  categoria: ({ id }) => folhaCategoria(id),
  async tirarCategoria({ id }) {
    await alterarViagem({ categorias: categoriasDe(viagemAtual()).filter((c) => c.id !== id) });
    folha.close();
    desenhar();
  },
  viagens: folhaViagens,
  renomear: folhaRenomear,
  dias: folhaDias,
  tirarDias: async () => { await alterarViagem({ inicio: null, dias: null }); folha.close(); desenhar(); },
  exportar,
  importar,
  atalho: () => {
    const v = viagemAtual();
    // Fora do endereço do app: dentro dele, o Chrome só oferece abrir o app já instalado.
    window.open(`https://ov-app.web.app/v?${new URLSearchParams({ id: v.id, nome: v.nome, ate: Date.now() + 10 * 60000 })}`, '_blank', 'noopener');
  },
  abrirViagem: ({ id }) => { escolherViagem(id); folha.close(); desenhar(); },
  novaViagem: () => { escolherViagem(null); criando = true; folha.close(); desenhar(); },
  async excluir({ id }) {
    const r = registros.get(id);
    await gravar({ ...r, excluido: true });
    if (r.tipo === 'pessoa' && estaOnline()) await vincular(id, '');
    folha.close();
    desenhar();
    recado('Excluído.', 'Desfazer', async () => { await gravar({ ...registros.get(id), excluido: false }); desenhar(); });
  },
  async entrar() {
    if (!nuvem) { recado('O login precisa de internet. Reabra o app com conexão.'); return; }
    try { await nuvem.entrar(); } catch (e) { recado(nuvem.mensagem(e)); }
  },
  async sair() {
    if (!await nuvem.tudoEnviado() && !confirm('Há lançamentos que ainda não chegaram ao servidor, e eles serão perdidos. Sair mesmo assim?')) return;
    await nuvem.sair();
    location.reload();
  },
  async compartilhar(_, botao) {
    const eu = euId();
    if (!eu) { recado('Antes, informe abaixo quem é você.'); return; }
    if (!confirm('Enviar esta viagem para o servidor e tornar-se o gestor dela?')) return;
    botao.disabled = true;
    const id = viagemId;
    const v = { ...locais.get(id), gestorUid: usuario.uid, gestorPessoaId: eu, vinculos: { [usuario.email]: eu }, emails: [usuario.email] };
    const daqui = [...locais.values()].filter((r) => r.viagemId === id);
    try {
      if (!navigator.onLine) throw { code: 'unavailable' };
      await nuvem.compartilhar(v, daqui.map((r) => nuvem.comAcesso(r, usuario.uid)));
    } catch (e) { recado(nuvem.mensagem(e)); desenhar(); return; }
    await banco.apagar([id, ...daqui.map((r) => r.id)]);
    [id, ...daqui.map((r) => r.id)].forEach((x) => locais.delete(x));
    if (idsOnline.has(id)) receber(online);
    recado('Viagem compartilhada. Agora informe o e-mail de cada pessoa.');
  },
  async excluirViagem() {
    const v = viagemAtual();
    if (!confirm(`Excluir “${v.nome}” e todos os seus gastos${estaOnline(v) ? ', para todo o grupo' : ''}?`)) return;
    await gravar({ ...v, excluido: true });
    escolherViagem(ativos('viagem')[0]?.id ?? null);
    desenhar();
    recado('Viagem excluída.', 'Desfazer', async () => {
      await gravar({ ...registros.get(v.id), excluido: false });
      escolherViagem(v.id);
      desenhar();
    });
  },
  async inverter({ id }) {
    await alterarViagem({ moedas: viagemAtual().moedas.map((m) => (m.codigo === id ? { ...m, invertida: !m.invertida } : m)) });
    desenhar();
  },
  async tirarMoeda({ id }) {
    const v = viagemAtual();
    // Conta também excluídos: "Desfazer" ou uma cópia pode trazê-los de volta.
    const uso = [...registros.values()].some((r) => r.viagemId === viagemId && r.moeda === id);
    if (uso) { recado(`${id} já foi usada em lançamentos ou no orçamento.`); return; }
    await alterarViagem({ moedas: v.moedas.filter((m) => m.codigo !== id) });
    desenhar();
  },
  async pagar({ de, para, valor, moeda }) {
    const [p] = await gravar({ tipo: 'pagamento', viagemId, de, para, valor: Number(valor), moeda, data: diaRelativo(0) });
    desenhar();
    recado('Pagamento registrado.', 'Desfazer', async () => { await gravar({ ...p, excluido: true }); desenhar(); });
  },
};
document.addEventListener('click', (e) => {
  const troca = e.target.closest('[data-aba]');
  if (troca) { aba = troca.dataset.aba; if (!$('#recado').dataset.fixo) $('#recado').hidden = true; desenhar(); scrollTo(0, 0); return; }
  const el = e.target.closest('[data-acao]');
  if (el) ACOES[el.dataset.acao](el.dataset, el);
});
app.addEventListener('change', async (e) => {
  const { target: el } = e;
  if (el.id === 'eu') { localStorage.setItem(`eu:${viagemId}`, el.value); desenhar(); }
  if (el.name === 'modoAcerto') { await alterarViagem({ modoAcerto: el.value }); desenhar(); }
  if (el.dataset.taxa) {
    const v = viagemAtual();
    const atual = v.moedas.find((m) => m.codigo === el.dataset.taxa);
    const taxa = D.daCotacao(D.lerTaxa(el.value), atual.invertida);
    if (taxa) await alterarViagem({ moedas: v.moedas.map((m) => (m.codigo === el.dataset.taxa ? { ...m, taxa } : m)) });
    recado(taxa ? 'Taxa atualizada.' : 'Taxa inválida; mantive a anterior.');
    // Só o cabeçalho e o campo mudam; redesenhar no próximo quadro não rouba o toque em andamento.
    if (!taxa) el.value = D.cotacaoParaCampo(atual.taxa, atual.invertida);
    else $('.placa .total').textContent = D.formatar(C.totais(viagemAtual(), daViagem('gasto')).unificado, v.moedaBase);
  }
});

// ---------- Início ----------
/** O atalho pode ser de uma viagem que esta conta não vê; não trocar de viagem calado. */
function conferirPedida() {
  if (!pedida) return;
  if (viagemAtual()?.id === pedida) localStorage.setItem('viagemAtual', pedida);
  else recado(usuario ? 'A viagem deste atalho não está disponível para esta conta.' : 'Para abrir a viagem deste atalho, entre com Google.');
  pedida = null;
}

/** Chegaram dados do servidor. */
function receber(lista) {
  online = lista;
  carregando = false;
  remontar();
  if (folha.open && folha.querySelector('[data-acao]') && viagemId && !viagemAtual()) folha.close();
  const nova = $('#nova');
  const preenchendo = criando || (nova && [...nova.elements].some((c) => c.matches('input, textarea') && c.value));
  conferirPedida();
  if (!viagemAtual() && !preenchendo) escolherViagem(ativos('viagem')[0]?.id ?? null);
  // Não redesenha embaixo de quem está digitando; espera sair do campo.
  if (preenchendo || app.contains(document.activeElement) && document.activeElement.matches('input, select, textarea')) redesenhar = true;
  else desenhar();
}
app.addEventListener('focusout', () => setTimeout(() => {
  if (redesenhar && !$('#nova') && !app.contains(document.activeElement)) desenhar();
}, 300));

// O limite diário muda à meia-noite, mesmo com o app esquecido aberto.
let diaMostrado = diaRelativo(0);
const conferirDia = () => {
  if (diaMostrado === diaRelativo(0)) return;
  if (!viagemAtual() || app.contains(document.activeElement) && document.activeElement.matches('input, select, textarea')) return;
  diaMostrado = diaRelativo(0);
  desenhar();
};
document.addEventListener('visibilitychange', conferirDia);
setInterval(conferirDia, 60000);

async function ligarNuvem() {
  try {
    nuvem = await import('./nuvem.js');
  } catch { receber([]); return; }
  let parar = null;
  nuvem.aoTrocarUsuario((u) => {
    parar?.();
    parar = null;
    usuario = u;
    if (!u) { receber([]); return; }
    parar = nuvem.observar(u, receber, (e) => { recado(nuvem.mensagem(e)); if (carregando) receber([]); });
  });
}

async function iniciar() {
  try {
    banco = await abrirBanco();
    const salvos = await banco.carregar();
    const atuais = migrar(salvos);
    if (salvos.some((r) => 'orcamento' in r)) await banco.gravar(atuais);
    locais = new Map(atuais.map((r) => [r.id, r]));
    remontar();
  } catch {
    app.innerHTML = h`<main><h1>Não consegui abrir os dados</h1><p>O navegador bloqueou o armazenamento. Saia do modo anônimo e abra de novo.</p></main>`;
    return;
  }
  // A última viagem aberta pode ser compartilhada: espera o login ser recuperado antes de escolher outra.
  carregando = Boolean(viagemId) && !viagemAtual();
  if (viagemAtual()) conferirPedida();
  if (carregando) setTimeout(() => { if (carregando) receber(online); }, 8000);
  else if (!viagemAtual()) escolherViagem(ativos('viagem')[0]?.id ?? null);
  desenhar();
  ligarNuvem();
}

/** A versão nova entra sozinha: baixa ao abrir ou voltar ao app e recarrega quando não há nada sendo preenchido. */
async function manterAtualizado() {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  let trocar = false;
  const recarregar = () => {
    const campo = document.activeElement?.matches('input, select, textarea');
    const digitado = [...app.querySelectorAll('form input, form textarea')].some((c) => c.value !== c.defaultValue);
    if (trocar && !folha.open && !campo && !digitado) { trocar = false; location.reload(); }
  };
  // Na primeira visita também há "controllerchange", mas a página já é a versão atual.
  let tinha = Boolean(sw.controller);
  sw.addEventListener('controllerchange', () => {
    if (tinha) { trocar = true; recarregar(); setInterval(recarregar, 2000); }
    tinha = true;
    perguntarVersao();
  });
  perguntarVersao();
  const registro = await sw.register('sw.js', { updateViaCache: 'none' }).catch(() => null);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) registro?.update().catch(() => {}); });
}
/** Mostrada na aba Viagem, para saber que versão está neste aparelho. */
let versao = '';
function perguntarVersao() {
  const canal = new MessageChannel();
  canal.port1.onmessage = (e) => { versao ||= e.data; const el = $('#versao'); if (el) el.textContent = `Versão do app: ${versao}`; };
  navigator.serviceWorker.controller?.postMessage('versao', [canal.port2]);
}
manterAtualizado();
iniciar();
