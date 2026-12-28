// Interpreta uma frase em português e devolve um rascunho de gasto. Nunca grava: a tela pede confirmação.
import { lerValor, lerPercentual, nomeMoeda } from './dinheiro.js';

/** Minúsculas sem acento, com o MESMO comprimento do original, para que as posições coincidam. */
export const semAcento = (t) => [...t.normalize('NFC')]
  .map((c) => (c.length > 1 ? '  ' : (c.normalize('NFD')[0].toLowerCase()[0] ?? ' '))).join('');

const NUMEROS = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18,
  dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80,
  noventa: 90, cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300,
  quatrocentos: 400, quatrocentas: 400, quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600,
  setecentos: 700, setecentas: 700, oitocentos: 800, oitocentas: 800, novecentos: 900, novecentas: 900,
};

// A ordem importa: formas mais específicas primeiro.
const PALAVRAS_MOEDA = [
  ['dolar(?:es)? canadenses?', 'CAD'], ['dolar(?:es)? australianos?', 'AUD'], ['dolar(?:es)? neozelandes(?:es)?', 'NZD'],
  ['dolar(?:es)? americanos?', 'USD'], ['pesos? argentinos?', 'ARS'], ['pesos? chilenos?', 'CLP'],
  ['pesos? uruguaios?', 'UYU'], ['pesos? colombianos?', 'COP'], ['pesos? mexicanos?', 'MXN'],
  ['pesos? dominicanos?', 'DOP'], ['libras?(?: esterlinas?)?', 'GBP'], ['francos?(?: suicos?)?', 'CHF'],
  ['reais|real', 'BRL'], ['euros?', 'EUR'], ['dolar(?:es)?', 'dolar'], ['pesos?', 'peso'], ['ienes?', 'JPY'],
  ['guaranis?', 'PYG'], ['soles', 'PEN'], ['bolivianos?', 'BOB'], ['yuans?', 'CNY'],
  ['r\\$', 'BRL'], ['us?\\$', 'USD'], ['€', 'EUR'], ['£', 'GBP'], ['\\$', 'cifrao'],
];
const GENERICAS = {
  dolar: ['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD'],
  peso: ['ARS', 'CLP', 'UYU', 'COP', 'MXN', 'DOP', 'CUP'],
};
GENERICAS.cifrao = [...GENERICAS.dolar, ...GENERICAS.peso];

const FIM = '(?![a-z0-9])';
const INICIO = '(?<![a-z0-9])';
const NUM = '\\d+(?:[.,]\\d+)*';
const regexMoeda = (codigos) => [...PALAVRAS_MOEDA.map(([p]) => `(?:${p})`), ...codigos.map((c) => c.toLowerCase())]
  .map((p) => (/\$|€|£/.test(p) ? p : p + FIM)).join('|');

function identificarMoeda(texto, codigos) {
  const iso = codigos.find((c) => c.toLowerCase() === texto);
  if (iso) return { codigo: iso };
  const tipo = PALAVRAS_MOEDA.find(([p]) => new RegExp(`^(?:${p})$`).test(texto))[1];
  const opcoes = (GENERICAS[tipo] ?? [tipo]).filter((c) => codigos.includes(c));
  if (tipo === 'dolar' && opcoes.includes('USD')) return { codigo: 'USD' };
  // O Chrome às vezes escreve só "$" para reais.
  if (tipo === 'cifrao' && !opcoes.length && codigos.includes('BRL')) return { codigo: 'BRL' };
  return { codigo: opcoes.length === 1 ? opcoes[0] : null, ausente: GENERICAS[tipo] || opcoes.length ? null : tipo };
}

const PALAVRA = '(reais|real|euros?|d[oó]lar(?:es)?|libras?|pesos?)';
// "e 45" são centavos, a não ser que comece outra coisa: "50 reais e 50%", "10 reais e 20 euros".
const SO_CENTAVOS = `(\\d{2})(?![\\d.,]*\\d|\\s*(?:%|por\\s+cento|pessoas|${PALAVRA}))`;
/** Une os centavos ao valor nas várias formas em que a fala chega escrita: "32 vírgula 50", "32 e 50 reais", "32:50 reais". */
const juntarCentavos = (t, reMoeda) => t
  .replace(new RegExp(`(?<![\\p{L}\\d])R\\$\\s*(\\d[\\d.,]*)\\s+(?:reais|real)(?!\\p{L})`, 'giu'), '$1 reais')
  .replace(/(\d,\d{1,2})\s+centavos/gi, '$1')
  .replace(new RegExp(`(\\d+)\\s+${PALAVRA}\\s+(?:(?:e|com)\\s+)?(\\d{1,2})\\s+centavos`, 'gi'), (_, i, m, c) => `${i},${c.padStart(2, '0')} ${m}`)
  .replace(new RegExp(`(?<![\\d.,])(\\d+)\\s+${PALAVRA}\\s+(?:e\\s+)?${SO_CENTAVOS}`, 'gi'), '$1,$3 $2')
  .replace(new RegExp(`(R\\$\\s*\\d+)(?:,?\\s+|\\s+e\\s+)${SO_CENTAVOS}(?!\\s+centavos)`, 'gi'), '$1,$2')
  .replace(/(\d)\s*v[ií]rgula\s*(\d{1,2})(?!\d)/gi, '$1,$2')
  .replace(new RegExp(`(?<![\\d.,])(\\d+)(?:\\s+e\\s+|:)(\\d{2})(?=\\s*(?:(?:de|em)\\s+)?(?:${reMoeda}))`, 'gi'), '$1,$2');

/** "quarenta e cinco euros" → "45 euros"; "2 mil reais" → "2000 reais". */
function numerosPorExtenso(original, reMoeda) {
  const n = semAcento(original);
  const termo = `(?:${Object.keys(NUMEROS).join('|')}|mil|\\d+)`;
  const re = new RegExp(`${INICIO}(?!(?<=por\\s+)cento)${termo}(?:(?:\\s+e)?\\s+${termo})*${FIM}(?![.,]\\d)`, 'g');
  const temDigito = /\d/.test(n);
  let saida = '';
  let pos = 0;
  for (const m of n.matchAll(re)) {
    const termos = m[0].split(/\s+/).filter((t) => t !== 'e');
    if (termos.every((t) => /^\d+$/.test(t)) || /[.,]$/.test(n.slice(0, m.index)) && /\d[.,]$/.test(n.slice(0, m.index))) continue;
    const resto = n.slice(m.index + m[0].length);
    const temUnidade = new RegExp(`^\\s*(?:de\\s+)?(?:${reMoeda}|por cento|%|centavos?|cents?|virgula)`).test(resto)
      || /\d\s*virgula\s*$/.test(n.slice(0, m.index)) || /virgula\s*$/.test(n.slice(0, m.index));
    const soUm = termos.length === 1 && /^uma?$/.test(termos[0]);
    if (!temUnidade && !termos.includes('mil') && (temDigito || soUm)) continue;
    let total = 0;
    let atual = 0;
    let ordem = Infinity; // depois de dezena só cabe unidade: "trinta e dois e cinquenta" são dois números, 32 e 50
    const numeros = [];
    for (const t of termos) {
      if (t === 'mil') { total += (atual || 1) * 1000; atual = 0; ordem = 1000; continue; }
      const v = NUMEROS[t] ?? Number(t);
      if (v >= ordem) { numeros.push(total + atual); total = 0; atual = 0; }
      atual += v;
      ordem = v % 100 === 0 ? 100 : v % 10 === 0 && v > 10 ? 10 : 1;
    }
    numeros.push(total + atual);
    saida += original.slice(pos, m.index) + numeros.join(' e ');
    pos = m.index + m[0].length;
  }
  return saida + original.slice(pos);
}

function distancia(a, b) {
  let linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) {
      nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] !== b[j - 1]));
    }
    linha = nova;
  }
  return linha[b.length];
}

const escaparRegex = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function apelidos(pessoas) {
  const mapa = new Map();
  const primeiros = pessoas.map((p) => semAcento(p.nome).trim().split(/\s+/)[0]);
  pessoas.forEach((p, i) => {
    if (primeiros.filter((x) => x === primeiros[i]).length === 1) mapa.set(primeiros[i], p.id);
  });
  pessoas.forEach((p) => mapa.set(semAcento(p.nome).trim().replace(/\s+/g, ' '), p.id));
  return mapa;
}

/**
 * @param {string} frase
 * @param {{pessoas:{id:string,nome:string}[], moedas:string[], moedaPadrao:string, euId:string|null}} contexto
 * @returns rascunho com `avisos` sobre o que não foi entendido ou foi presumido
 */
/** `outras`: o que mais o reconhecedor ouviu, do mais recente ao mais antigo. O Chrome às vezes apaga "reais" só no texto final. */
export function interpretar(frase, { pessoas, moedas, moedaPadrao, euId, outras = [] }) {
  const avisos = [];
  const reMoeda = regexMoeda(moedas);
  const limpa = frase.normalize('NFC').replace(/\u00a0/g, ' ').replace(/＄/g, '$').replace(/(?<![\p{L}\d])R\s+\$/giu, 'R$')
    .replace(/(?<![\p{L}\d])Rs?\s*(?=\d+[.,]\d{1,2}(?!\d))/giu, 'R$ ').replace(/(\d)\s+réis(?!\p{L})|(\d)\s+reis(?!\p{L})/giu, '$1$2 reais');
  const original = juntarCentavos(numerosPorExtenso(limpa, reMoeda), reMoeda)
    .replace(/(?<![\p{L}\d])(?:a\s+)?metade(?![\p{L}\d])/giu, '50%');
  let n = semAcento(original);
  const usado = new Array(original.length).fill(false);
  const consumir = (ini, fim) => {
    usado.fill(true, ini, fim);
    n = n.slice(0, ini) + '\u0001'.repeat(fim - ini) + n.slice(fim);
  };
  const achar = (padrao) => new RegExp(INICIO + padrao).exec(n);

  const nomes = apelidos(pessoas);
  const reNome = [...nomes.keys()].sort((a, b) => b.length - a.length)
    .map((x) => escaparRegex(x).replace(/ /g, '\\s+')).join('|');
  const idDoNome = (t) => nomes.get(t.replace(/\s+/g, ' '));
  const nomeParecido = (palavra) => {
    const c = [...nomes].filter(([a]) => Math.max(a.length, palavra.length) >= 4 && Math.min(a.length, palavra.length) >= 3
      && distancia(a, palavra) === 1);
    return new Set(c.map(([, id]) => id)).size === 1 ? c[0][1] : null;
  };
  const eu = () => {
    if (!euId) avisos.push('Você disse “eu”, mas ainda não indicou quem é você na aba Viagem.');
    return euId;
  };

  // Data
  let diasAtras = 0;
  const data = achar(`(anteontem|ontem|hoje)${FIM}`);
  if (data) {
    diasAtras = { hoje: 0, ontem: 1, anteontem: 2 }[data[1]];
    consumir(data.index, data.index + data[0].length);
  }

  // Quem pagou
  let pagadorId;
  const artigo = '(?:[oa]\\s+)?';
  const padroesPagador = [
    `(?:quem\\s+pagou\\s+foi|pag[oa]\\s+(?:por|pel[oa]))\\s+${artigo}(${reNome}|mim|eu)${FIM}`,
    `${artigo}(${reNome})\\s+(?:que\\s+|quem\\s+)?pagou${FIM}`,
    `(?:(eu)\\s+(?:que\\s+)?paguei|paguei(?:\\s+(eu))?)${FIM}`,
    `(?:quem\\s+pagou\\s+foi|pag[oa]\\s+(?:por|pel[oa]))\\s+${artigo}([a-z]+)${FIM}`,
    `(?!quem\\s)([a-z]+)\\s+pagou${FIM}`,
  ];
  for (const [i, padrao] of padroesPagador.entries()) {
    const m = achar(padrao);
    if (!m) continue;
    if (i === 2) pagadorId = eu();
    else if (/^(mim|eu)$/.test(m[1])) pagadorId = eu();
    else pagadorId = idDoNome(m[1]) ?? nomeParecido(m[1]);
    if (!pagadorId && i > 2) {
      pagadorId = null;
      avisos.push(`Não reconheci quem pagou: “${original.slice(m.index, m.index + m[0].length)}”.`);
    }
    consumir(m.index, m.index + m[0].length);
    break;
  }
  if (pagadorId === undefined) {
    pagadorId = euId ?? null;
    avisos.push(euId ? 'Você não disse quem pagou; considerei você.' : 'Você não disse quem pagou.');
  }

  // Participantes e percentuais
  const pct = `${NUM}\\s*(?:%|por\\s+cento)`;
  const quem = `(?:${reNome}|todos|todas|todo\\s+mundo|eu|mim|meu|minha|nos)${FIM}`;
  const prep = '(?:para|pra|pras|pro|pros|da|do|de|ao)';
  const cada = achar(`${pct}\\s+(?:${prep}\\s+)?cada(?:\\s+uma?)?${FIM}`);
  if (cada) consumir(cada.index, cada.index + cada[0].length);
  // “Para” vem por último: pode ser parte do nome (“presente para Maria, dividido entre…”).
  const inicioDivisao = achar(`(?:(?:dividid[oa]s?|dividir|divide|dividindo|rachad[oa]s?|rachar|rachando)${FIM}|entre${FIM}(?=\\s+${artigo}(?:${quem}|\\d|${pct}))`
    + `|(?:so|somente|apenas)\\s+(?:(?:para|pra|entre)\\s+)?${artigo}(?=${quem})`
    + `|(?=(?:${reNome})\\s*:?\\s*(?:com\\s+)?${pct})|(?=${pct}\\s+(?:${prep}\\s+)?${artigo}(?:${quem})))`)
    ?? achar(`(?:para|pra|pras|pro|pros)\\s+${artigo}(?=${quem})`)
    ?? achar(`entre${FIM}`);
  let participantes = null;
  const pontos = new Map();
  if (inicioDivisao) {
    const ini = inicioDivisao.index;
    let pos = ini + inicioDivisao[0].length;
    const seq = [];
    const fora = new Set();
    let excluindo = false;
    let todos = false;
    let anterior = inicioDivisao[0].trim();
    const tokens = [
      ['espaco', /[\s,;:]+/y],
      ['pct', new RegExp(pct, 'y')],
      ['nome', new RegExp(`(?:${reNome})${FIM}`, 'y')],
      ['todos', new RegExp(`(?:todos|todas|todo\\s+mundo|nos)(?:\\s+(?:nos|do\\s+grupo))?${FIM}`, 'y')],
      ['eu', new RegExp(`(?:eu|mim|meu|minha)${FIM}`, 'y')],
      ['menos', new RegExp(`(?:menos|exceto|fora)${FIM}`, 'y')],
      ['igual', new RegExp(`(?:igualmente|(?:em\\s+)?partes\\s+iguais|por\\s+igual|igual)${FIM}`, 'y')],
      ['pessoas', new RegExp(`(\\d+)(?:\\s+pessoas)?${FIM}(?!\\s*(?:${reMoeda}))(?![.,]\\d)`, 'y')],
      ['liga', new RegExp(`(?:entre|para|pra|pras|pro|pros|por|em|com|e|de|da|do|ao|a|o|so|somente|apenas)${FIM}`, 'y')],
    ];
    laco: while (pos < n.length) {
      for (const [tipo, re] of tokens) {
        re.lastIndex = pos;
        const m = re.exec(n);
        if (!m) continue;
        if (tipo === 'pessoas') {
          if (!/^(por|entre|em|para|pra)$/.test(anterior)) break laco;
          if (Number(m[1]) === pessoas.length) todos = true;
          else avisos.push(`Você disse ${m[1]} pessoas, mas não quais. Confira os participantes.`);
        } else if (tipo === 'pct') seq.push({ pontos: lerPercentual(m[0].match(NUM)[0]) });
        else if (tipo === 'menos') excluindo = true;
        else if (tipo === 'todos') todos = true;
        else if (tipo === 'nome' || tipo === 'eu') {
          const id = tipo === 'eu' ? eu() : idDoNome(m[0]);
          if (id) { if (excluindo) fora.add(id); else seq.push({ id }); }
        }
        if (tipo !== 'espaco') anterior = m[0];
        else if (/[,;]/.test(m[0])) anterior = ',';
        pos += m[0].length;
        continue laco;
      }
      // Palavra desconhecida onde se espera um nome: tenta um nome parecido ("Karla" → "Carla").
      const palavra = /[a-z]+/y;
      palavra.lastIndex = pos;
      const m = palavra.exec(n);
      if (!m || !/^(entre|e|menos|exceto|fora|,)$/.test(anterior)) break;
      const id = nomeParecido(m[0]);
      if (!id) {
        if (anterior !== ',') avisos.push(`Não reconheci “${original.slice(pos, pos + m[0].length)}” entre os participantes.`);
        break;
      }
      if (excluindo) fora.add(id); else seq.push({ id });
      anterior = m[0];
      pos += m[0].length;
    }
    // Um conectivo solto no fim pertence à descrição, não à divisão, mas não faz falta a ela.
    consumir(ini, pos);
    const ids = [...new Set(seq.filter((s) => s.id).map((s) => s.id))];
    if (todos || (fora.size && !ids.length)) participantes = pessoas.map((p) => p.id).filter((id) => !fora.has(id));
    else if (ids.length) participantes = ids.filter((id) => !fora.has(id));
    if (seq.some((s) => 'pontos' in s)) {
      const nomePrimeiro = Boolean(seq[0].id);
      seq.forEach((s, i) => {
        if (!('pontos' in s)) return;
        const par = seq[nomePrimeiro ? i - 1 : i + 1];
        if (par?.id && s.pontos !== null) pontos.set(par.id, s.pontos);
        else avisos.push('Não entendi de quem é um dos percentuais.');
      });
      // Falta uma única pessoa: o resto é dela (a tela calcula o percentual em branco).
      const soma = [...pontos.values()].reduce((x, y) => x + y, 0);
      const ausentes = pessoas.filter((p) => !participantes?.includes(p.id) && !fora.has(p.id));
      if (soma < 10000 && ausentes.length === 1 && participantes?.every((id) => pontos.has(id))) participantes = [...participantes, ausentes[0].id];
    }
  }
  if (!participantes) {
    participantes = pessoas.map((p) => p.id);
    avisos.push('Você não disse quem participou; considerei todos.');
  }

  // Valor e moeda
  let valor = null;
  let moeda = moedaPadrao;
  let moedaAusente = null;
  let moedaDita = false;
  let textoValor = null;
  // "Hotel Real 32 euros": "real" antes do número pode ser nome; só vale com "em" ou "moeda".
  const antes = new RegExp(`(?<![a-z])(?:(?:em|moeda)\\s+(real)\\s+|(?!real${FIM})(${reMoeda})\\s*)(${NUM})`
    + `(?:\\s+e\\s+(\\d{1,2})\\s+(?:centavos?|cents?)${FIM}|\\s+(centavos?|cents?)${FIM})?(?:\\s*(?:reais|real|euros?|dolar(?:es)?)${FIM})?`).exec(n);
  const depois = new RegExp(`${INICIO}(${NUM})\\s*(?:(?:de|em)\\s+)?(${reMoeda})(?!\\s*(?<=[$€£]\\s*)\\d)(?:\\s+e\\s+(\\d{1,2})(?:\\s+(?:centavos?|cents?)${FIM}|(?=\\s*(?:[,.;\\u0001]|$))))?`).exec(n);
  const centavos = achar(`(\\d{1,2})\\s+(?:centavos?|cents?)${FIM}`);
  const comMoeda = (m, textoMoeda, numero) => {
    moedaDita = true;
    const { codigo, ausente } = identificarMoeda(textoMoeda, moedas);
    moeda = codigo;
    moedaAusente = ausente ?? null;
    if (ausente) avisos.unshift(`A moeda ${nomeMoeda(ausente)} (${ausente}) não está cadastrada nesta viagem. O gestor pode incluí-la na aba Viagem.`);
    else if (!moeda) avisos.push(`A moeda “${original.slice(m.index, m.index + m[0].length)}” não está clara ou não está cadastrada na viagem.`);
    textoValor = numero;
    consumir(m.index, m.index + m[0].length);
  };
  if (antes && !(depois && depois.index < antes.index)) {
    const cent = antes[5] ? antes[3] : antes[4];
    comMoeda(antes, antes[1] ?? antes[2], cent ? `${antes[5] ? 0 : antes[3].replace(/\./g, '')},${cent.padStart(2, '0')}` : antes[3]);
  }
  else if (depois) {
    const temCentavos = depois[3] && !/,\d{1,2}$/.test(depois[1]);
    comMoeda(depois, depois[2], temCentavos ? `${depois[1].replace(/\./g, '')},${depois[3].padStart(2, '0')}` : depois[1]);
  } else {
    const m = centavos ?? achar(`(${NUM})${FIM}`);
    if (m) {
      textoValor = centavos ? `0,${m[1].padStart(2, '0')}` : m[1];
      consumir(m.index, m.index + m[0].length);
      // Moeda dita longe do número: "valor em real, 32,50".
      const solta = new RegExp(`${INICIO}(?:valor\\s+)?(?:(?:em|moeda|(?<=\\u0001\\s*)de)\\s+)+(${reMoeda})|${INICIO}(reais|euros|dolares|pesos|libras)${FIM}`).exec(n);
      if (solta) {
        const numero = textoValor;
        comMoeda(solta, solta[1] ?? solta[2], numero);
      } else {
        const r = outras.map((o) => interpretar(o, { pessoas, moedas, moedaPadrao, euId })).find((x) => x.moedaDita && (x.moeda || x.moedaAusente));
        if (r) {
          ({ moeda, moedaAusente, moedaDita } = r);
          if (moedaAusente) avisos.unshift(...r.avisos.filter((a) => a.includes('não está cadastrada')));
        } else if (moedas.length > 1) moeda = moedas.includes('BRL') ? 'BRL' : null; // o Chrome em português apaga "reais"; a tela mostra a suposição ou pergunta
        else avisos.push(`Você não disse a moeda; considerei ${moedaPadrao}.`);
      }
    }
  }
  if (textoValor !== null) valor = lerValor(textoValor, moeda ?? moedaPadrao);
  if (valor === null) avisos.push('Não entendi o valor.');

  // O que sobrou é a descrição
  const sobra = original.split('').map((c, i) => (usado[i] ? ' ' : c)).join('');
  const vazias = /^(?:gastei|gasto|gastamos|gastou|lancar|lanca|anota|anotar|registrar|registra|custou|deu|foi|valor|de|do|da|dos|das|com|no|na|nos|nas|em|e|por|para|pra|o|a|os|as|que)$/;
  const palavras = sobra.replace(/[,;.:!?]+/g, ' ').split(/\s+/).filter((p) => p && !/^(?:gastei|gastamos|custou)$/i.test(p));
  while (palavras.length && vazias.test(semAcento(palavras[0]))) palavras.shift();
  while (palavras.length && vazias.test(semAcento(palavras.at(-1)))) palavras.pop();
  const texto = palavras.join(' ');
  const descricao = texto && texto[0].toUpperCase() + texto.slice(1);
  if (!descricao) avisos.push('Não entendi a descrição.');

  return {
    descricao, valor, moeda, moedaAusente, moedaDita, pagadorId, diasAtras,
    divisao: {
      modo: pontos.size ? 'percentual' : 'igual',
      partes: participantes.map((pessoaId) => (pontos.size ? { pessoaId, pontos: pontos.get(pessoaId) ?? null } : { pessoaId })),
    },
    avisos: [...new Set(avisos)],
  };
}
