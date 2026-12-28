// Regras de orçamento, gastos e acerto. Só funções puras: nada aqui conhece tela ou armazenamento.
import { casas } from './dinheiro.js';

/** Divide um inteiro proporcionalmente aos pesos; a soma das partes é sempre igual ao valor. */
export function repartir(valor, pesos) {
  const soma = pesos.reduce((a, b) => a + b, 0);
  if (!(soma > 0)) throw new Error('A soma dos pesos precisa ser maior que zero.');
  const exatas = pesos.map((p) => (valor * p) / soma);
  const partes = exatas.map(Math.floor);
  let resto = valor - partes.reduce((a, b) => a + b, 0);
  const ordem = exatas.map((e, i) => [e - partes[i], i])
    .filter(([, i]) => pesos[i] > 0)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; resto > 0; k = (k + 1) % ordem.length, resto--) partes[ordem[k][1]]++;
  return partes;
}

const pesosDe = (divisao) => divisao.partes.map((p) => (divisao.modo === 'igual' ? 1 : p.pontos));

/** → Map pessoaId → parte do valor. */
export function dividir(valor, divisao) {
  const partes = repartir(valor, pesosDe(divisao));
  return new Map(divisao.partes.map((p, i) => [p.pessoaId, partes[i]]));
}

/** Mensagem de erro da divisão, ou null se estiver correta. */
export function erroDivisao(divisao) {
  if (!divisao.partes.length) return 'Escolha pelo menos uma pessoa.';
  if (divisao.modo === 'igual') return null;
  const soma = divisao.partes.reduce((a, p) => a + p.pontos, 0);
  if (soma === 10000) return null;
  return `Os percentuais somam ${(soma / 100).toLocaleString('pt-BR')}%, e precisam somar 100%.`;
}

/**
 * A partir do valor de uma pessoa (referência), calcula o das demais.
 * O valor da referência é mantido exatamente como foi lançado.
 */
export function calcularOrcamento({ divisao, referenciaId, valorReferencia }) {
  const pesos = pesosDe(divisao);
  const i = divisao.partes.findIndex((p) => p.pessoaId === referenciaId);
  if (i < 0 || !(pesos[i] > 0)) throw new Error('A pessoa de referência precisa ter percentual maior que zero.');
  const soma = pesos.reduce((a, b) => a + b, 0);
  const total = Math.round((valorReferencia * soma) / pesos[i]);
  const outros = pesos.map((p, k) => (k === i ? 0 : p));
  const partes = outros.some((p) => p > 0) ? repartir(total - valorReferencia, outros) : outros;
  partes[i] = valorReferencia;
  return { total, porPessoa: new Map(divisao.partes.map((p, k) => [p.pessoaId, partes[k]])) };
}

/** Taxa padrão da viagem: quantas unidades da moeda principal valem 1 unidade de `moeda`. */
export function taxaPadrao(viagem, moeda) {
  if (moeda === viagem.moedaBase) return 1;
  const taxa = viagem.moedas.find((m) => m.codigo === moeda)?.taxa;
  if (!(taxa > 0)) throw new Error(`Falta a taxa de conversão de ${moeda}.`);
  return taxa;
}

/** Converte passando pela moeda principal. `taxa` substitui a taxa padrão da moeda de origem. */
export function converter(viagem, valor, de, para, taxa = null) {
  if (de === para) return valor;
  const fator = (de === viagem.moedaBase ? 1 : taxa ?? taxaPadrao(viagem, de)) / taxaPadrao(viagem, para);
  const bruto = (valor * fator * 10 ** casas(para)) / 10 ** casas(de);
  return Math.round(Number(bruto.toPrecision(14)));
}

const somar = (mapa, chave, valor) => mapa.set(chave, (mapa.get(chave) ?? 0) + valor);

/** Total por moeda e total unificado na moeda principal. */
export function totais(viagem, gastos) {
  const porMoeda = new Map();
  let unificado = 0;
  for (const g of gastos) {
    somar(porMoeda, g.moeda, g.valor);
    unificado += converter(viagem, g.valor, g.moeda, viagem.moedaBase, g.taxa);
  }
  return { porMoeda, unificado };
}

/**
 * Saldo de quem participa de um orçamento (a viagem pode ter vários, um por subgrupo). O que reduz o saldo é a parte que cabe à pessoa em cada gasto;
 * o que ela desembolsou aparece à parte, apenas como informação.
 */
export function saldosOrcamento(viagem, orc, gastos) {
  const { porPessoa } = calcularOrcamento(orc);
  const linhas = new Map(orc.divisao.partes.map(({ pessoaId }) => [pessoaId, {
    pessoaId, orcado: porPessoa.get(pessoaId), gasto: 0, desembolsado: 0, porMoeda: new Map(),
  }]));
  for (const g of gastos) {
    const convertido = converter(viagem, g.valor, g.moeda, orc.moeda, g.taxa);
    for (const [id, parte] of dividir(convertido, g.divisao)) {
      if (linhas.has(id)) linhas.get(id).gasto += parte;
    }
    for (const [id, parte] of dividir(g.valor, g.divisao)) {
      if (linhas.has(id) && parte) somar(linhas.get(id).porMoeda, g.moeda, parte);
    }
    if (linhas.has(g.pagadorId)) linhas.get(g.pagadorId).desembolsado += convertido;
  }
  return [...linhas.values()].map((l) => ({ ...l, saldo: l.orcado - l.gasto }));
}

/**
 * Quanto o subgrupo do orçamento já gastou em cada categoria (só a parte que lhe cabe), na moeda do orçamento.
 * `conhecidas`: ids válidos; o resto entra em null, "sem categoria". → Map categoriaId → valor
 */
export function gastosPorCategoria(viagem, orc, gastos, conhecidas) {
  const doOrcamento = new Set(orc.divisao.partes.map((p) => p.pessoaId));
  const porCategoria = new Map();
  for (const g of gastos) {
    let soma = 0;
    for (const [id, parte] of dividir(converter(viagem, g.valor, g.moeda, orc.moeda, g.taxa), g.divisao)) {
      if (doOrcamento.has(id)) soma += parte;
    }
    if (soma) somar(porCategoria, conhecidas.has(g.categoriaId) ? g.categoriaId : null, soma);
  }
  return porCategoria;
}

/**
 * Separa do orçamento o que não entra no limite diário (hospedagem, passagens): o já gasto nessas categorias, na parte de cada pessoa,
 * e o que ainda está reservado para elas, dividido como o orçamento.
 * → { porPessoa: Map pessoaId → valor separado, total, diarios: os gastos que contam no dia a dia }
 */
export function separarFixos(viagem, orc, gastos, fixas) {
  const doFixo = gastos.filter((g) => fixas.has(g.categoriaId));
  const usado = gastosPorCategoria(viagem, orc, doFixo, fixas);
  const aGastar = (orc.categorias ?? []).filter((c) => fixas.has(c.categoriaId))
    .reduce((a, c) => a + Math.max(c.valor - (usado.get(c.categoriaId) ?? 0), 0), 0);
  const reserva = dividir(aGastar, orc.divisao);
  const porPessoa = new Map(saldosOrcamento(viagem, orc, doFixo).map((l) => [l.pessoaId, l.gasto + reserva.get(l.pessoaId)]));
  return { porPessoa, total: [...porPessoa.values()].reduce((a, b) => a + b, 0), diarios: gastos.filter((g) => !fixas.has(g.categoriaId)) };
}

/** Em que ponto da viagem está `hoje` (AAAA-MM-DD)? null se o período não foi definido. `restantes` conta o próprio dia. */
export function periodo(viagem, hoje) {
  const { inicio, dias } = viagem;
  if (!inicio || !dias) return null;
  const dia = Math.round((Date.parse(hoje) - Date.parse(inicio)) / 86400000) + 1;
  if (dia < 1) return { fase: 'antes', dias, dia: 0, restantes: dias };
  if (dia > dias) return { fase: 'depois', dias, dia: dias, restantes: 0 };
  return { fase: 'durante', dias, dia, restantes: dias - dia + 1 };
}

/**
 * Limite diário: o que sobra do valor reservado, dividido pelos dias que restam. O gasto de hoje não muda o limite de hoje,
 * só o dos dias seguintes (`proximos`, null no último dia). Gastos de antes da viagem ou com data futura já contam.
 */
export function limiteDiario(p, reservado, gasto, gastoHoje) {
  if (!p || p.fase === 'depois') return null;
  const porDia = (valor, dias) => Math.floor(Math.max(valor, 0) / dias);
  if (p.fase === 'antes') return { limite: porDia(reservado - gasto, p.dias), resta: null, proximos: null };
  const limite = porDia(reservado - gasto + gastoHoje, p.restantes);
  return { limite, resta: limite - gastoHoje, proximos: p.restantes > 1 ? porDia(reservado - gasto, p.restantes - 1) : null };
}

/** Poucas transferências: o maior devedor paga ao maior credor até zerar (no máximo n − 1). */
export function transferencias(saldos) {
  const lista = [...saldos].map(([id, valor]) => ({ id, valor }));
  const credores = lista.filter((s) => s.valor > 0);
  const devedores = lista.filter((s) => s.valor < 0).map((s) => ({ id: s.id, valor: -s.valor }));
  const maior = (l) => l.reduce((a, b) => (b.valor > a.valor ? b : a));
  const saida = [];
  while (credores.some((c) => c.valor) && devedores.some((d) => d.valor)) {
    const c = maior(credores);
    const d = maior(devedores);
    const valor = Math.min(c.valor, d.valor);
    saida.push({ de: d.id, para: c.id, valor });
    c.valor -= valor;
    d.valor -= valor;
  }
  return saida;
}

/**
 * Acerto entre todos os participantes dos gastos.
 * modo 'unificado': um só bloco, na moeda principal. modo 'porMoeda': um bloco por moeda, sem conversão.
 */
export function acerto(viagem, gastos, pagamentos, modo) {
  const blocos = new Map();
  const linha = (moeda, id) => {
    if (!blocos.has(moeda)) blocos.set(moeda, new Map());
    const b = blocos.get(moeda);
    if (!b.has(id)) b.set(id, { pago: 0, parte: 0, transferido: 0 });
    return b.get(id);
  };
  const unificar = modo === 'unificado';
  for (const g of gastos) {
    const moeda = unificar ? viagem.moedaBase : g.moeda;
    const valor = converter(viagem, g.valor, g.moeda, moeda, g.taxa);
    linha(moeda, g.pagadorId).pago += valor;
    for (const [id, parte] of dividir(valor, g.divisao)) linha(moeda, id).parte += parte;
  }
  for (const p of pagamentos) {
    const moeda = unificar ? viagem.moedaBase : p.moeda;
    const valor = converter(viagem, p.valor, p.moeda, moeda);
    linha(moeda, p.de).transferido += valor;
    linha(moeda, p.para).transferido -= valor;
  }
  return [...blocos].map(([moeda, pessoas]) => {
    const linhas = [...pessoas].map(([pessoaId, l]) => ({ pessoaId, ...l, saldo: l.pago - l.parte + l.transferido }));
    return { moeda, linhas, transferencias: transferencias(linhas.map((l) => [l.pessoaId, l.saldo])) };
  });
}
