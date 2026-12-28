# Orçamento de viagem

App web instalável (PWA) para controlar o orçamento e os gastos de uma viagem em grupo. Funciona sem internet, exceto o reconhecimento de voz do navegador, que normalmente precisa dela.

## O que faz

- **Orçamentos** por subgrupo: uma viagem pode ter vários, todos alimentados pelos mesmos gastos, e cada pessoa participa de um só. Em cada um, define-se o percentual de cada pessoa e o valor de uma; o app calcula o das demais.
- **Gastos** com qualquer parte do grupo, em partes iguais ou por percentual, digitados ou falados.
- **Saldo** atualizado a cada gasto. O que reduz o saldo é a parte que cabe à pessoa, não o que ela desembolsou.
- **Várias moedas**, com totais por moeda e unificados. Há uma taxa padrão por moeda, que pode ser trocada em um gasto específico.
- **Acerto** com poucas transferências, unificado ou por moeda, e registro do que já foi pago.

## Instalar no Android

Abra o endereço do app no Chrome e use o menu ⋮ → **Adicionar à tela inicial**.

## Onde ficam os dados

Só no navegador do aparelho (IndexedDB). Nada é enviado a um servidor do app. Limpar os dados do navegador apaga tudo: use **Viagem → Exportar cópia**. No lançamento por voz, quem converte o áudio em texto é o serviço do navegador (no Chrome, o do Google).

## Desenvolvimento

Sem dependências nem etapa de compilação.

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
| `js/dados.js` | Armazenamento, cópia e junção de dados |
| `js/app.js` | Telas |
| `sw.js` | Uso sem internet e atualização |

### Expansão para vários celulares

Cada registro tem identificador único, data de alteração e marca de exclusão, e `mesclar` já junta dados de dois aparelhos (vale a última alteração de cada registro). Hoje isso é feito importando a cópia de outra pessoa. Para sincronizar sozinho, faltam login, um servidor e o envio automático.
