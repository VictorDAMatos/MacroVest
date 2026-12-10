# Alinhamento de contrato com o backend

Este documento separa o que foi especificado no material do Vault do que ainda depende de confirmação do `vault-api`.

## Autenticação: contrato ainda ausente

O documento de requisitos não apresenta rotas públicas para login, cadastro de usuário, encerramento de sessão, recuperação de senha ou redefinição com token. Por isso, o frontend **não inventa** endpoints como `/auth/login`, `/auth/register` ou `/auth/reset-password`. Em modo Mock, `src/services/auth.ts` oferece cadastro e login locais apenas para demonstrar a navegação protegida. Em modo API, os formulários ficam indisponíveis e informam a ausência do contrato.

Para concluir a integração real, o backend deverá definir pelo menos: mecanismo de autenticação (por exemplo, sessão ou token), endpoints de cadastro e login, estrutura das respostas, expiração/renovação, logout, recuperação de senha, emissão e validação de token de redefinição, regras de senha, tratamento de conta não verificada e política de armazenamento seguro. O frontend não deve armazenar senhas nem tokens sensíveis em `localStorage` sem uma decisão arquitetural explícita.

O fluxo local de recuperação é apenas demonstrativo: não envia e-mail, não confirma a identidade e não modifica senhas.

## Endereço-base da API e porta 8080

A informação de que o endpoint principal da API está na porta `8080` corresponde, em desenvolvimento local, ao endereço-base `http://localhost:8080` (considerando que o backend esteja rodando no mesmo computador do navegador). Essa configuração já é o padrão do projeto em `src/services/api.ts` e em `scripts/env.mjs`.

O endereço-base não é o endpoint completo. O frontend acrescenta as rotas públicas documentadas, formando, por exemplo:

- `http://localhost:8080/perfis`
- `http://localhost:8080/perfis/{id}`
- `http://localhost:8080/perfis/{id}/simulacoes`
- `http://localhost:8080/simulacoes/{id}`

A aplicação frontend, separadamente, é servida em `http://localhost:5173`. O backend precisa aceitar essa origem por CORS. Se o backend estiver em outro computador, `localhost` deve ser substituído pelo endereço IP desse computador na rede local. A porta `8080` isoladamente não informa contratos JSON nem endpoints de autenticação.

Para manter a autenticação demonstrativa enquanto o backend não define login e cadastro, mantenha `VITE_USE_MOCKS=true`. Nesse modo, os serviços financeiros também usam dados Mock. A mudança para `VITE_USE_MOCKS=false` liga a camada de API, mas o acesso continuará bloqueado enquanto não existirem endpoints de autenticação definidos.

## Rotas públicas informadas

| Método | Rota | Uso na interface |
|---|---|---|
| POST | `/perfis` | Cadastrar um perfil financeiro |
| GET | `/perfis/{id}` | Consultar um perfil pelo identificador |
| POST | `/perfis/{id}/simulacoes` | Solicitar uma simulação |
| GET | `/simulacoes/{id}` | Consultar estado/resultado da simulação |

Não foram especificadas rotas públicas para listar perfis, alterar ou excluir perfis. Também não foi especificada uma rota pública agregada de health check.

Na interface, a seleção do perfil para uma simulação é explícita: o `profileId` selecionado é usado para chamar `POST /perfis/{id}/simulacoes`, e o resultado permanece associado a esse mesmo ID. No modo Mock, a ordem dos perfis é salva localmente e a exclusão remove o perfil e o último resultado relacionado. No modo API, não se inventa uma rota `DELETE` nem uma operação de ordenação: a exclusão é desabilitada e a reordenação afeta apenas a ordem visual da sessão atual. Para permitir essas operações de forma persistente no servidor, o backend deverá publicar e documentar os endpoints correspondentes.

## Adaptadores provisórios implementados

Todos estão centralizados em `src/services/api.ts`.

### Criação de perfil

`profileToCreatePayload()` gera atualmente um corpo provisório em camelCase com:

- `name`, `description`;
- `income`;
- `fixedExpenses` e `variableExpenses`;
- `reserves`;
- `debts`.

Os campos dos itens também usam camelCase (`name`, `amount`, `category`, `essential`, `balance`, `monthlyPayment`). Essa estrutura é apenas uma proposta técnica para manter o front desacoplado. Não é um DTO oficial.

### Resposta do perfil

`adaptProfileResponse()` aceita alguns aliases em português e inglês para acomodar o alinhamento futuro, como `name/nome`, `income/renda`, `fixedExpenses/despesasFixas`, `reserves/reservas` e `debts/dividas`. A forma definitiva deve ser reduzida ao contrato real quando o backend for entregue.

### Início da simulação

O corpo provisório enviado por `ApiSimulationService.run()` é:

```json
{ "policy": "standard" }
```

Os valores de política utilizados pelo frontend são `standard`, `economic` e `emergency`. O nome do campo, os valores aceitos e o envelope da resposta inicial precisam ser confirmados.

### Cenários demonstrativos disponíveis no modo Mock

O seletor local do modo Mock também permite explorar:

- **Desvalorização da moeda:** aumento ilustrativo e persistente de custos sensíveis ao câmbio, refletido no impacto mensal de inflação/despesas.
- **Desastre natural:** despesas extraordinárias de reparos após enchente e custos temporários de moradia/deslocamento, exibidos como eventos inesperados.

Esses cenários são fixtures locais para demonstração da interface. Eles não são enviados à API, pois o contrato informado para `POST /perfis/{id}/simulacoes` não especifica um campo de cenário, nem define regras de cálculo ou parâmetros quantitativos para esses eventos. Para reproduzi-los no motor real, o backend deverá documentar os parâmetros aceitos e as premissas de cálculo.

A resposta inicial precisa permitir identificar o ID da simulação. O adaptador reconhece `id`, `simulationId`, `idSimulacao` e campos correlatos.

### Consulta da simulação

O frontend consulta `GET /simulacoes/{id}` com polling progressivo. O adaptador interpreta campos candidatos para status, duração, timeout, dados degradados, valores padrão, sobrevivência, saldo, série mensal, eventos e inflação.

A normalização de status reconhece estados comuns em português e inglês. O backend deve documentar os estados terminais reais e os campos obrigatórios de cada um.

## Pontos para fechar antes da integração definitiva

1. DTO exato de criação de perfil e exemplo de resposta, incluindo formato e tipo do ID.
2. Campos de dívidas: saldo devedor, parcela mensal, taxa, vencimento ou outros atributos que o domínio realmente exige.
3. DTO da solicitação de simulação e enumeração oficial das políticas.
4. Resposta inicial do POST de simulação e identificador retornado.
5. Estados possíveis do processamento e quais são terminais.
6. DTO de resultado: tempo de sobrevivência, saldo inicial/final, data de esgotamento, mensalidades e eventos.
7. Como o backend informa dados degradados, timeout e uso de valores padrão.
8. Unidade e origem do tempo de execução, especialmente se é informado em milissegundos.
9. Nome, formato e escopo do cabeçalho de idempotência.
10. Política de CORS para a origem usada durante o desenvolvimento.

## Segurança e limites de integração

- O frontend chama somente o `vault-api` público.
- Não há chamadas diretas aos microsserviços internos `vault-dados` ou `vault-simulador`.
- Não há credenciais ou segredos no cliente.
- Não há repetição automática de `POST`.
- O cabeçalho de idempotência é opcional e depende de configuração explícita.
- O limite local do polling não deve ser confundido com cancelamento do processamento do lado do servidor.

## Simulação demonstrativa e dados do perfil (Mock)

No modo Mock, `createMockSimulation()` calcula o resultado a partir do perfil selecionado. Isso é exclusivamente demonstrativo e não define nem antecipa regras do backend. Nenhum endpoint novo foi criado: no modo API o frontend continua enviando apenas `{ "policy": ... }` para `POST /perfis/{id}/simulacoes`, usando o ID do perfil selecionado, e o backend calcula com o perfil que tem armazenado.

O campo opcional `profileSnapshot` do resultado é preenchido pelo próprio frontend (totais do perfil exibidos no Vault na hora da solicitação) e não faz parte de nenhum DTO do backend. Ele serve para a tela de resultado mostrar quais dados foram considerados e avisar quando o perfil mudou depois da simulação.

O campo opcional `fixed` das rendas (renda fixa/salário) existe apenas no frontend. Ele **não** é enviado em `POST /perfis`, porque o contrato do backend desconhece esse campo; ao ler perfis da API, rendas sem `fixed` contam como fixas. Se o backend passar a distinguir renda fixa de não fixa (necessário para um cenário real de desemprego), os adaptadores em `src/services/api.ts` devem ser ajustados ao contrato real.

## Retorno do teste em modo API (10/12/2026)

O responsável pelo back-end testou o frontend em modo API e relatou:

1. **Não foi possível cadastrar perfis**: o formulário recebia "o nome é obrigatório" mesmo com o nome preenchido. Essa mensagem **não existe no frontend**; ela vem da validação do backend. O frontend envia o payload provisório (`name`, `description`, `income`, `fixedExpenses`, `variableExpenses`, `reserves`, `debts`), em inglês, e o backend provavelmente espera `nome` (ou outra estrutura). O DTO real continua desconhecido.
2. **Só funcionou com dados simulados**: esperado, pois o modo Mock não depende do contrato.
3. **Consulta de perfil por ID voltou zerada**: o adaptador só lê listas de itens com alguns apelidos de campo. Se o backend devolve valores numéricos soltos ou nomes diferentes, o perfil ficava vazio sem aviso.

### O que mudou no frontend (apenas diagnóstico; contrato NÃO foi inventado)

- Erros da API agora mostram a mensagem do backend, os detalhes por campo (`errors`, `erros`, `details`, `detalhes`, `campos`, `violations`) e o status HTTP, ex.: `nome é obrigatório (nome: não pode ser vazio) [HTTP 400]`.
- Se `GET /perfis/{id}` devolver algo sem listas financeiras legíveis, o frontend **não** adiciona um perfil zerado: mostra erro listando os campos recebidos e seus tipos. Campos não reconhecidos são registrados em `console.warn`.
- Verificado apenas com um backend **simulado (stub)** no teste do navegador; nada foi testado contra o backend real.

### Necessário do backend para fechar a integração

- JSON exato aceito por `POST /perfis` (nomes dos campos, estrutura de itens, campos obrigatórios) e um exemplo de resposta.
- Exemplo real de resposta de `GET /perfis/{id}` (ou a classe DTO/controller).
- DTOs de requisição e resposta das simulações e a lista de status.

Com isso, `profileToCreatePayload` e `adaptProfileResponse` em `src/services/api.ts` são ajustados em um único ponto.
