# Contrato entre o frontend Vault e o backend

Este documento descreve o contrato implementado no repositório integrado. A comunicação do navegador passa exclusivamente pelo `vault-api`.

## Endereços

- Frontend: `http://localhost:5173` (desenvolvimento) ou `http://localhost:4173` (preview).
- API pública: `http://localhost:8080`.
- `vault-dados` (`8081`) e `vault-simulador` (`8082`) são serviços internos; o navegador não os chama diretamente.

## Endpoints públicos

| Método | Rota | Responsabilidade |
|---|---|---|
| `GET` | `/health` | Verificar o gateway. |
| `POST` | `/perfis` | Criar perfil financeiro. |
| `GET` | `/perfis/{id}` | Consultar perfil por ID. |
| `DELETE` | `/perfis/{id}` | Excluir perfil, dívidas e simulações associadas. |
| `POST` | `/perfis/{id}/simulacoes` | Calcular e persistir uma simulação. |
| `GET` | `/simulacoes/{id}` | Recuperar uma simulação persistida. |

Não existe endpoint para listar todos os perfis, atualizar perfis existentes ou autenticar usuários. A exclusão individual está disponível em `DELETE /perfis/{id}`.

## Cadastro de perfil

O `POST /perfis` recebe os totais e os metadados de cenário necessários para reproduzir o cálculo detalhado. Exemplo resumido:

```json
{
  "nome": "Cleiton",
  "rendaMensal": 6500.00,
  "rendaFixaMensal": 6500.00,
  "rendaVariavelMensal": 0.00,
  "reservaTotal": 400.00,
  "despesasFixas": 3800.00,
  "despesasVariaveis": 120.00,
  "despesasSensibilidadeCambioFixas": 1140.00,
  "despesasSensibilidadeCambioVariaveis": 36.00,
  "despesasMoradiaFixas": 1200.00,
  "despesasMoradiaVariaveis": 0.00,
  "detalhamentoCenario": {
    "despesasFixasEssenciais": 3200.00,
    "despesasFixasNaoEssenciais": 600.00,
    "despesasVariaveisEssenciais": 100.00,
    "despesasVariaveisNaoEssenciais": 20.00,
    "cambioFixasEssenciais": 960.00,
    "cambioFixasNaoEssenciais": 180.00,
    "cambioVariaveisEssenciais": 30.00,
    "cambioVariaveisNaoEssenciais": 6.00,
    "moradiaFixasEssenciais": 1200.00,
    "moradiaFixasNaoEssenciais": 0.00,
    "moradiaVariaveisEssenciais": 0.00,
    "moradiaVariaveisNaoEssenciais": 0.00
  },
  "dividas": [
    {
      "descricao": "Cartão parcelado",
      "valorParcela": 22.00,
      "parcelasRestantes": 7,
      "saldoDevedor": 137.00
    }
  ]
}
```

Os valores do exemplo são ilustrativos. O frontend calcula os agregados a partir dos itens cadastrados e envia:

- renda total, fixa e variável;
- reservas, despesas fixas/variáveis e respectivas classificações essenciais/não essenciais;
- valores ponderados por sensibilidade cambial e por moradia, separados por essencialidade;
- saldo devedor real, valor da parcela e quantidade de parcelas de cada dívida.

O backend armazena o detalhamento de cenário como JSON associado ao perfil. A resposta de `POST /perfis` e `GET /perfis/{id}` devolve os valores e o ID do perfil. O backend valida que a renda total corresponde à soma das rendas fixa e variável quando os campos separados são enviados e rejeita valores de dívida inválidos.

Antes de chamar `POST /perfis/{id}/simulacoes`, o frontend consulta o perfil e confere se os totais e os detalhes correspondem ao que está na tela. Se encontrar divergência, cancela a simulação e orienta o cadastro de um novo perfil, evitando usar um ID antigo com dados diferentes.

Perfis antigos podem ter apenas os totais agregados. Eles continuam consultáveis, mas não possuem a classificação por essencialidade ou categoria que não foi enviada no cadastro original. A API informa avisos quando utiliza regras de compatibilidade. Para ter os detalhes completos, crie um novo perfil pela interface atualizada.

## Simulação

O `POST /perfis/{id}/simulacoes` exige o cabeçalho `Idempotency-Key`. Corpo:

```json
{
  "tipoPolitica": "PADRAO",
  "incluirEventosInesperados": false,
  "tipoCenario": "DESEMPREGO"
}
```

### Políticas

| Código | Regra quando há classificação de despesas |
|---|---|
| `PADRAO` | Mantém essenciais e não essenciais. |
| `ECONOMICA` | Mantém 100% das essenciais e 50% das não essenciais. |
| `EMERGENCIA` | Mantém somente as essenciais. |

Em perfis legados sem detalhamento, o motor mantém a regra de compatibilidade anterior: Padrão = todas as despesas; Econômica = despesas fixas + 50% das variáveis; Emergência = 85% das fixas + 15% das variáveis. O resultado traz aviso para não confundir essa aproximação com a regra detalhada.

### Cenários

| Código | Comportamento |
|---|---|
| `DESEMPREGO` | Desconsidera renda fixa; mantém renda variável. |
| `BASE` | Mantém toda a renda cadastrada. |
| `RESERVA_REDUZIDA` | Inicia com 25% das reservas. |
| `ALTO_COMPROMETIMENTO` | Multiplica despesas e pagamentos de dívidas por 1,35. |
| `EVENTO_INESPERADO` | Busca os eventos em `vault-dados`; o frontend habilita `incluirEventosInesperados`. |
| `INFLACAO_INDISPONIVEL` | Usa 0,40% de inflação mensal e sinaliza a premissa padrão. |
| `DESVALORIZACAO_MOEDA` | Aplica pressão cambial mensal crescente sobre despesas ponderadas por categoria. |
| `DESASTRE_NATURAL` | Inclui reparos no mês 3 e custos temporários de moradia/deslocamento nos meses 4, 5 e 6. |

Cada simulação processa um cenário por vez. Eventos do cenário de desastre são gerados pelo motor; o cenário de evento inesperado consulta o catálogo do `vault-dados`.

O `POST` retorna o relatório final diretamente, após o backend concluir o processamento e persistir o resultado. Não há polling no frontend. A mesma chave de idempotência não deve ser reutilizada para outra combinação de perfil, política ou cenário.

## Resposta da simulação

Campos principais de `SimulacaoResponseDTO`:

- `simulacaoId`, `perfilId`;
- `politicaAplicada`, `cenarioAplicado`;
- `mesesSobrevivencia`, `diasAdicionais`;
- `houveTimeoutDados`, `tempoProcessamentoMs`, `avisos`;
- `eventosConsiderados`;
- `evolucaoMensal`.

Cada item de `evolucaoMensal` contém `mes`, `saldoInicial`, `gastoCalculado`, `impactoEventos`, `saldoFinal`, `observacao`, `impactoInflacao`, `rendaConsiderada` e `pagamentosDividas`. O gasto projetado e as parcelas de dívidas são campos separados, para que o relatório não esconda nem conte duas vezes as dívidas.

`eventosConsiderados` contém todos os eventos selecionados para a simulação, inclusive os que ocorreriam depois do esgotamento da reserva. A série mensal termina no período em que a reserva se esgota, mas a lista permite identificar o conjunto de eventos planejados.

`houveTimeoutDados` representa fallback/timeout de fonte de dados, não um aviso de cadastro antigo. Avisos de compatibilidade podem marcar o resultado como degradado na interface sem afirmar que houve timeout.

## Dívidas

O perfil armazena o saldo devedor informado e a parcela mensal. Cada pagamento é limitado ao saldo que ainda resta. Exemplo: saldo de R$ 137,00 e parcela de R$ 22,00 resulta em seis pagamentos de R$ 22,00 e um pagamento final de R$ 5,00, não em sete pagamentos cheios.

## Autenticação e gerenciamento de perfis

Login, cadastro de usuário e recuperação de senha continuam demonstrativos no navegador. O backend não oferece autenticação. Também não oferece endpoint para listar todos os perfis ou atualizar um perfil existente. A interface mantém localmente os perfis criados/consultados e a ordem escolhida; a exclusão é persistida pela API em `DELETE /perfis/{id}`, removendo também as simulações e dívidas associadas. Salvar a edição de um perfil existente ainda cria um novo cadastro, pois não há operação de atualização.
