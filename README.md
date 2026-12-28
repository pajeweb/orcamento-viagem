# Orçamento de viagem

App web instalável (PWA) para controlar o orçamento e os gastos de uma viagem em grupo. Funciona sem internet, exceto o reconhecimento de voz do navegador, que normalmente precisa dela.

## O que faz

- **Orçamentos** por subgrupo: uma viagem pode ter vários, todos alimentados pelos mesmos gastos, e cada pessoa participa de um só. Em cada um, define-se o percentual de cada pessoa e o valor de uma; o app calcula o das demais.
- **Gastos** com qualquer parte do grupo, em partes iguais ou por percentual, digitados ou falados.
- **Saldo** atualizado a cada gasto. O que reduz o saldo é a parte que cabe à pessoa, não o que ela desembolsou.
- **Categorias** deduzidas pelo nome do lugar (“Bar do Peixe” → Bar) ou por escolha anterior; se não der, o app pergunta antes de salvar. O total de cada orçamento pode ser dividido entre elas.
- **Limite por dia**: com o primeiro dia e o número de dias da viagem, o app divide o que resta do orçamento, de cada pessoa e de cada categoria pelos dias que faltam, e recalcula a cada gasto. Hospedagem e Passagens ficam fora dessa conta, com o valor reservado para elas; o gestor escolhe isso em cada categoria.
- **Várias moedas**, com totais por moeda e unificados. Há uma taxa padrão por moeda, que pode ser trocada em um gasto específico. A cotação pode ser digitada nos dois sentidos (1 BRL em EUR ou 1 EUR em BRL).
- **Acerto** com poucas transferências, unificado ou por moeda, e registro do que já foi pago.

## Instalar no Android

Abra o endereço do app no Chrome e use o menu ⋮ → **Adicionar à tela inicial**.

## Viagem compartilhada

Em **Viagem → Compartilhar com o grupo**, quem compartilha vira o gestor e cadastra o e-mail Google de cada pessoa.

| | Gestor | Demais |
| --- | --- | --- |
| Gastos e acerto | vê tudo | vê tudo |
| Lançar gasto ou pagamento | sim | sim |
| Alterar ou excluir lançamento | qualquer um | só os que lançou |
| Orçamentos | vê e gere todos | só consulta o seu |
| Pessoas, moedas, taxas e viagem | gere | só consulta |

Quem garante isso é o servidor, pelas regras de `firestore.rules`. Mudou o arquivo, é preciso publicá-lo em Firestore → Rules no console do Firebase.

## Onde ficam os dados

- **Viagem não compartilhada:** só no navegador do aparelho (IndexedDB). Limpar os dados do navegador apaga tudo: use **Viagem → Exportar cópia**.
- **Viagem compartilhada:** no Firestore (Firebase, do Google), com cópia no aparelho para uso sem internet. Os participantes veem os e-mails uns dos outros.
- **Voz:** quem converte o áudio em texto é o serviço do navegador (no Chrome, o do Google).

## Endereço curto

`atalho/` cria um endereço `NOME.web.app` que só redireciona para o app. No [Cloud Shell](https://shell.cloud.google.com), com a conta dona do projeto Firebase: `bash atalho/criar.sh NOME`. Repita só se algo em `atalho/` mudar.

`NOME.web.app/v?id=ID&nome=NOME_DA_VIAGEM` abre o app direto em uma viagem. É esse endereço que o botão **Viagem → Criar atalho** põe na tela inicial.

## Desenvolvimento

Sem etapa de compilação.

```sh
npm start        # http://localhost:8080
npm test
npm run versao   # obrigatório após mudar qualquer arquivo do app; sem isso os celulares não se atualizam
```

| Arquivo | Papel |
| --- | --- |
| `js/dinheiro.js` | Moedas, leitura e formatação de valores (inteiros, em centavos) |
| `js/calculo.js` | Regras de orçamento, divisão, conversão e acerto |
| `js/voz.js` | Transforma a frase em rascunho de gasto |
| `js/categorias.js` | Categorias e dedução pelo nome |
| `js/dados.js` | Armazenamento, cópia e junção de dados |
| `js/nuvem.js` | Login e viagens compartilhadas |
| `js/app.js` | Telas |
| `sw.js` | Uso sem internet e atualização |

### Firebase

- `js/nuvem.js` tem o login e a sincronização. A configuração nele só identifica o projeto; não é segredo.
- Em `localhost` o app usa sempre o simulador (`npm run simulador`), nunca os dados reais. `npm run test:regras` testa as permissões com o simulador ligado.
- `js/vendor/firebase.js` (versão 13.5.1) é gerado de `scripts/firebase-entrada.js`. Para atualizar, numa pasta com `firebase` e `esbuild` instalados: `npx esbuild firebase-entrada.js --bundle --minify --format=esm --target=es2022 --legal-comments=inline --outfile=firebase.js`.
