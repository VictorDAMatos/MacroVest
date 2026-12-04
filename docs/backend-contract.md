# Contrato entre o front-end e o vault-api

Os adaptadores ficam em `src/services/api.ts`. Os DTOs oficiais estão em `Back-end/vault-api/src/main/java/br/edu/vault/api/dto`.

| Operação | Rota | Observação |
|---|---|---|
| Criar perfil | `POST /perfis` | `nome`, `rendaMensal`, `reservaTotal`, `despesasFixas`, `despesasVariaveis`, `dividas[]` |
| Consultar perfil | `GET /perfis/{id}` | devolve os totais, sem o detalhamento por item |
| Simular | `POST /perfis/{id}/simulacoes` | header `Idempotency-Key` obrigatório; resposta já traz o relatório |
| Consultar simulação | `GET /simulacoes/{id}` | mesmo formato da resposta do POST |

- Políticas: `standard`→`PADRAO`, `economic`→`ECONOMICA`, `emergency`→`EMERGENCIA`.
- Dívidas: `valorParcela` = parcela mensal; `parcelasRestantes` = saldo ÷ parcela, arredondado para cima.
- Idempotência: `201` para simulação nova e `200` + `X-Idempotency-Hit: true` para repetida. O front reaproveita a chave quando um envio fica sem resposta (rede ou timeout), enquanto a página estiver aberta.
- Fallback: `houveTimeoutDados: true` e `avisos[]` descrevem o que foi substituído.
- CORS: origens em `VAULT_CORS_ORIGENS` (padrão: portas 5173 e 4173 locais).
- O motor ignora a renda de propósito: o cenário é a perda do emprego.

## Fora do contrato

- Autenticação: não há endpoints. Login e cadastro são locais e demonstrativos, mesmo no modo API.
- Não há listagem, edição ou exclusão de perfis. O navegador guarda os perfis que ele criou ou consultou.
