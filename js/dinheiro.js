// Valores são sempre inteiros na menor unidade da moeda (centavos), para não acumular erro de ponto flutuante.

export const MOEDAS = ['BRL', 'USD', 'EUR', 'GBP', 'ARS', 'CLP', 'UYU', 'PYG', 'PEN', 'COP', 'BOB', 'MXN',
  'CAD', 'AUD', 'NZD', 'CHF', 'JPY', 'CNY', 'KRW', 'THB', 'INR', 'IDR', 'VND', 'SGD', 'HKD', 'AED', 'ILS',
  'TRY', 'EGP', 'MAD', 'ZAR', 'SEK', 'NOK', 'DKK', 'ISK', 'PLN', 'CZK', 'HUF', 'RON', 'CRC', 'DOP', 'CUP'];

const SEM_CENTAVOS = new Set(['CLP', 'PYG', 'JPY', 'KRW', 'VND', 'ISK']);
export const VALOR_MAXIMO = 1e11;

export const casas = (moeda) => (SEM_CENTAVOS.has(moeda) ? 0 : 2);

export function nomeMoeda(moeda) {
  try {
    return new Intl.DisplayNames('pt-BR', { type: 'currency' }).of(moeda);
  } catch {
    return moeda;
  }
}

/** "1.234,56" → "1234.56". Um ponto sozinho seguido de três dígitos é separador de milhar. */
function normalizar(texto, pontoEhMilhar) {
  const t = String(texto).replace(/\s/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  if (t.includes(',')) {
    if (!/^(\d+|\d{1,3}(\.\d{3})+),\d*$/.test(t)) return null;
    return t.replace(/\./g, '').replace(',', '.');
  }
  if (pontoEhMilhar && /^\d{1,3}(\.\d{3})+$/.test(t)) return t.replace(/\./g, '');
  return /^\d+(\.\d*)?$/.test(t) ? t : null;
}

const SIMBOLOS = { R$: 'BRL', US$: 'USD', '€': 'EUR', '£': 'GBP' };
/** Moeda do símbolo escrito junto do valor ("R$ 32,50" → "BRL"), ou null. */
export const moedaDoSimbolo = (texto) => SIMBOLOS[/^\s*(R\$|US\$|€|£)/i.exec(texto)?.[1].toUpperCase()] ?? null;

/** Texto digitado → inteiro na menor unidade, ou null se inválido. */
export function lerValor(texto, moeda) {
  const simbolo = moedaDoSimbolo(texto);
  if (simbolo && simbolo !== moeda) return null; // "R$ 10" num gasto em euro: não adivinhar
  const t = normalizar(simbolo ? texto.replace(/^\s*(R\$|US\$|€|£)/i, '') : texto, true);
  if (t === null) return null;
  const [inteiro, fracao = ''] = t.split('.');
  const n = casas(moeda);
  if (/[1-9]/.test(fracao.slice(n))) return null;
  const valor = Number(inteiro + fracao.slice(0, n).padEnd(n, '0'));
  return valor > 0 && valor <= VALOR_MAXIMO ? valor : null;
}

/** Taxa de conversão: aqui o ponto é sempre decimal ("5.432" é 5,432). */
export function lerTaxa(texto) {
  const t = normalizar(texto, false);
  const taxa = t === null ? NaN : Number(t);
  return taxa > 0 && Number.isFinite(taxa) ? taxa : null;
}

/**
 * A taxa é guardada sempre como "1 unidade da moeda vale X na principal". Quando a cotação usual é ao contrário
 * (viagem em euro, "1 EUR = 6,25 BRL"), `invertida` muda só o que se digita e o que se lê.
 */
export const daCotacao = (cotacao, invertida) => (cotacao && invertida ? 1 / cotacao : cotacao);
export const cotacaoParaCampo = (taxa, invertida) => (invertida ? 1 / taxa : taxa)
  .toLocaleString('pt-BR', { useGrouping: false, maximumSignificantDigits: 10 });

/** Percentual com até duas casas → centésimos de ponto percentual (100% = 10000). */
export function lerPercentual(texto) {
  const t = normalizar(texto, false);
  if (t === null || (t.split('.')[1] ?? '').length > 2) return null;
  const pontos = Math.round(Number(t) * 100);
  return pontos >= 0 && pontos <= 10000 ? pontos : null;
}

export const formatarPercentual = (pontos) => `${(pontos / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

export function formatar(valor, moeda) {
  const n = casas(moeda);
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency', currency: moeda, minimumFractionDigits: n, maximumFractionDigits: n,
  }).format(valor / 10 ** n);
}

/** Valor para preencher um campo de texto: "1234,50". */
export function paraCampo(valor, moeda) {
  const n = casas(moeda);
  return (valor / 10 ** n).toFixed(n).replace('.', ',');
}
