#!/usr/bin/env bash
# Demonstração ponta a ponta. Rode na pasta Back-end, com "docker compose up --build -d" já saudável.
set -euo pipefail
API=${API:-http://localhost:8080}
RUN=$(date +%s)   # deixa as chaves únicas a cada execução

# Religa o vault-dados mesmo se algum passo falhar
trap 'docker compose start vault-dados >/dev/null 2>&1 || true' EXIT

falhar() { echo "FALHOU: $1" >&2; exit 1; }

# simular <chave>: guarda status e cabeçalhos em $CABECALHOS e o JSON em $CORPO
simular() {
  local resposta
  resposta=$(curl -sS -i -X POST "$API/perfis/$PERFIL/simulacoes" \
    -H 'Content-Type: application/json' -H "Idempotency-Key: $1" \
    -d '{"tipoPolitica":"ECONOMICA","incluirEventosInesperados":true}' | tr -d '\r')
  CABECALHOS=$(sed '/^$/q' <<<"$resposta")
  CORPO=$(sed '1,/^$/d' <<<"$resposta")
}
id_simulacao() { grep -o '"simulacaoId":[0-9]*' <<<"$CORPO" | cut -d: -f2; }

echo "1) Fluxo feliz"
CORPO=$(curl -sS -f -X POST "$API/perfis" -H 'Content-Type: application/json' \
  -d '{"nome":"Demo","rendaMensal":7500,"reservaTotal":28000,"despesasFixas":3200,"despesasVariaveis":1600,"dividas":[{"descricao":"Carro","valorParcela":850,"parcelasRestantes":6}]}')
PERFIL=$(grep -o '"id":[0-9]*' <<<"$CORPO" | head -1 | cut -d: -f2)
simular "demo-$RUN-a"
grep -q '^HTTP/[0-9.]* 201' <<<"$CABECALHOS" || falhar "esperava 201"
grep -q '"houveTimeoutDados":false' <<<"$CORPO" || falhar "não deveria haver fallback"
PRIMEIRA=$(id_simulacao)
echo "   OK: simulação $PRIMEIRA"

echo "2) Requisição duplicada (idempotência)"
simular "demo-$RUN-a"
grep -q '^HTTP/[0-9.]* 200' <<<"$CABECALHOS" || falhar "esperava 200"
grep -qi '^X-Idempotency-Hit: true' <<<"$CABECALHOS" || falhar "esperava X-Idempotency-Hit: true"
[ "$(id_simulacao)" = "$PRIMEIRA" ] || falhar "o ID deveria ser o mesmo"
echo "   OK: mesma simulação $PRIMEIRA"

echo "3) Queda do vault-dados (resiliência)"
docker compose stop vault-dados >/dev/null
simular "demo-$RUN-b"
grep -q '^HTTP/[0-9.]* 201' <<<"$CABECALHOS" || falhar "a simulação deveria concluir"
grep -q '"houveTimeoutDados":true' <<<"$CORPO" || falhar "o fallback deveria estar no relatório"
echo "   OK: $(grep -o '"avisos":\[[^]]*\]' <<<"$CORPO")"

echo "Tudo certo."
