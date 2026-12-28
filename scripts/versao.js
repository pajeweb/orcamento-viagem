// Atualiza VERSAO em sw.js com o resumo dos arquivos que o app guarda no aparelho.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const raiz = new URL('../', import.meta.url);
export const lerSw = () => readFileSync(new URL('sw.js', raiz), 'utf8');
export const versaoGravada = (sw) => sw.match(/VERSAO = '(\w+)'/)[1];
export function versaoCalculada(sw) {
  const resumo = createHash('sha256').update(sw.replace(/VERSAO = '\w+'/, ''));
  for (const [, arquivo] of sw.match(/ARQUIVOS = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)) {
    resumo.update(readFileSync(new URL(arquivo === './' ? 'index.html' : arquivo, raiz)));
  }
  return resumo.digest('hex').slice(0, 12);
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sw = lerSw();
  const v = versaoCalculada(sw);
  writeFileSync(new URL('sw.js', raiz), sw.replace(/VERSAO = '\w+'/, `VERSAO = '${v}'`));
  console.log(v);
}
