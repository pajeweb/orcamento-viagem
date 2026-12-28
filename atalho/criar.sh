#!/usr/bin/env bash
# Cria um endereço curto NOME.web.app que redireciona para o app. Feito para o Cloud Shell do Google, que já vem com o Firebase.
# Uso: bash atalho/criar.sh NOME [OUTRO_NOME ...]   (usa o primeiro que estiver livre)
set -uo pipefail
cd "$(dirname "$0")"
PROJETO=orcamento-viagem
[ $# -gt 0 ] || { echo "Informe pelo menos um nome."; exit 1; }

for nome in "$@"; do
  echo "Tentando $nome.web.app..."
  if saida=$(firebase hosting:sites:get "$nome" --project "$PROJETO" --non-interactive 2>&1) \
    || saida=$(firebase hosting:sites:create "$nome" --project "$PROJETO" --non-interactive 2>&1); then
    config=$(mktemp ./firebase.XXXXXX.json)
    trap 'rm -f "$config"' EXIT
    sed "s/\"hosting\": {/\"hosting\": { \"site\": \"$nome\",/" firebase.json > "$config"
    if firebase deploy --only hosting --project "$PROJETO" --config "$config" --non-interactive; then
      echo; echo "PRONTO: https://$nome.web.app"; exit 0
    fi
    echo; echo "O nome $nome foi reservado, mas a publicação falhou. Copie a mensagem acima."; exit 1
  fi
  echo "  Não deu: $(echo "$saida" | grep -m1 -i error || echo "$saida" | tail -1)"
done
echo; echo "Nenhum dos nomes pôde ser usado. Copie as mensagens acima."; exit 1
