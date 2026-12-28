import test from 'node:test';
import assert from 'node:assert/strict';
import { lerSw, versaoGravada, versaoCalculada } from '../scripts/versao.js';

test('sw.js está com a versão dos arquivos atuais (senão os celulares não recebem a atualização)', () => {
  const sw = lerSw();
  assert.equal(versaoGravada(sw), versaoCalculada(sw), 'rode: npm run versao');
});
