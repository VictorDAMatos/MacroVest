# Vault — Simulador de Sobrevivência Financeira

O **Vault** é uma plataforma distribuída de simulação de cenários econômicos que calcula por quanto tempo (em meses e dias) uma pessoa conseguiria manter o seu padrão de vida caso perdesse sua fonte de renda fixa.

Diferente de uma calculadora de saldo convencional, o motor do Vault cruza reservas, dívidas ativas, despesas fixas e variáveis com projeções de inflação composta e acontecimentos inesperados (emergências médicas, manutenções, reajustes), permitindo avaliar diferentes estratégias de corte de gastos (**Políticas de Consumo**).

---

## Arquitetura do Sistema

O projeto foi construído em **Java 21**, **Spring Boot 3.4** e **Maven** (estrutura multi-módulo), dividido em três microsserviços independentes que se comunicam via REST/JSON:

1. **`vault-api` (Porta `8080` — Gateway & Orquestrador):**
   - Porta de entrada pública da aplicação.
   - Gerencia o cadastro e a persistência de perfis e simulações no **MySQL**.
   - Garante **idempotência** nas simulações através do cabeçalho `Idempotency-Key`.
   - Orquestra chamadas assíncronas e paralelas (`CompletableFuture`) ao `vault-dados`, protegidas por **Timeout**, **Retry**, **Circuit Breaker** e **Fallback** (**Resilience4j**).
2. **`vault-dados` (Porta `8081` — Fornecedor de Cenários e Fixtures):**
   - Fornece projeções de inflação (`IPCA`) e listas de eventos inesperados a partir de arquivos estáticos (`fixtures/*.json`).
   - Possui um **Simulador de Instabilidade (Caos)** configurável para testar latência (*delay*) e indisponibilidade (HTTP `503`) sem precisar derrubar o serviço.
3. **`vault-simulador` (Porta `8082` — Motor Matemático e Domínio):**
   - Serviço *stateless* (sem banco de dados) responsável pelo cálculo iterativo mês a mês até o esgotamento da reserva.
   - Implementa polimorfismo através da interface `PoliticaConsumo` com três estratégias:
     - **`PADRAO`**: Mantém 100% das despesas essenciais e não essenciais.
     - **`ECONOMICA`**: Mantém 100% das despesas essenciais e 50% das não essenciais.
     - **`EMERGENCIA`**: Mantém somente as despesas essenciais.
   - As parcelas de dívidas são calculadas separadamente e limitadas ao saldo devedor real.

---

## Pré-requisitos

- **Java JDK 21** (ou superior)
- **Maven 3.9+**
- **MySQL 8.x.**
* **Execução via Docker (Recomendado):** Docker Engine e Docker Compose v2+.

---

## Como Executar o Projeto


### Opção 1: Via Docker Compose (Ambiente Completo)

1. Crie um arquivo `Back-end/.env` na pasta que contém o `docker-compose.yml` com as credenciais do banco:
   ```env
   DB_PASS=escolha_uma_senha
   ```
   (copie de `.env.example`; no Docker o usuário do banco é sempre `root`)

**2. Abra o terminal na pasta `Back-end/` e suba o MySQL e os três microsserviços:**

```
docker compose up --build -d
```

**3. Verifique o status de saúde dos contêineres (aguarde todos ficarem como healthy):**


```
docker compose ps
```
**4.Para encerrar o ambiente:**
```
docker compose down
```

### Opção 2: Executar pela IDE ou terminal

1. **Configurar o banco de dados (MySQL).** Certifique-se de que o servidor MySQL está ativo. O banco `vault_db` será criado automaticamente na inicialização do `vault-api`. Caso o usuário `root` local possua senha, defina as variáveis de ambiente ou ajuste `vault-api/src/main/resources/application.yml`:

```yaml
spring:
  datasource:
    url: jdbc:mysql://localhost:3306/vault_db?createDatabaseIfNotExist=true&useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC
    username: ${DB_USER:root}
    password: ${DB_PASS:}
```

2. **Compilar o projeto multi-módulo.** Na pasta `Back-end/`, execute:

```bash
mvn clean install
```

3. **Iniciar os três microsserviços.** Abra três terminais distintos (ou utilize a aba *Services* do IntelliJ IDEA) e inicie cada módulo:

```bash
# Terminal 1 - Fornecedor de Dados (Porta 8081)
mvn -pl vault-dados spring-boot:run

# Terminal 2 - Motor Matemático (Porta 8082)
mvn -pl vault-simulador spring-boot:run

# Terminal 3 - Gateway e Orquestrador (Porta 8080)
mvn -pl vault-api spring-boot:run
```

4. **Verificar a saúde dos serviços (`Health Check`).** Confirme se todos os serviços estão ativos:
- `GET http://localhost:8080/health` (`vault-api`)
- `GET http://localhost:8081/health` (`vault-dados`)
- `GET http://localhost:8082/health` (`vault-simulador`)

---

### Executando os Testes Automatizados
Para rodar a suíte de testes unitários do motor matemático (vault-simulador) e os testes de integração, idempotência e fallback (vault-api com banco em memória H2):
```
mvn clean test
```

## Documentação de Endpoints e Payloads de Teste

### Endpoints Públicos (`vault-api` — `http://localhost:8080`)

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `POST` | `/perfis` | Cadastra um novo perfil financeiro com reservas, despesas e dívidas. |
| `GET` | `/perfis/{id}` | Consulta os dados cadastrais e financeiros de um perfil pelo ID. |
| `DELETE` | `/perfis/{id}` | Exclui o perfil, suas dívidas e as simulações associadas. |
| `POST` | `/perfis/{id}/simulacoes` | Executa uma nova simulação de sobrevivência (exige header `Idempotency-Key`). |
| `GET` | `/simulacoes/{id}` | Retorna o relatório completo da simulação, evolução mês a mês e tempo de execução. |

---

#### 1. Criar Perfil Financeiro
* **Método:** `POST`
* **URL:** `http://localhost:8080/perfis`
* **Headers:** `Content-Type: application/json`
* **Body (JSON):**
```json
{
  "nome": "Mariana Costa",
  "rendaMensal": 7500.00,
  "rendaFixaMensal": 6500.00,
  "rendaVariavelMensal": 1000.00,
  "reservaTotal": 28000.00,
  "despesasFixas": 3200.00,
  "despesasVariaveis": 1600.00,
  "detalhamentoCenario": {
    "despesasFixasEssenciais": 2500.00,
    "despesasFixasNaoEssenciais": 700.00,
    "despesasVariaveisEssenciais": 800.00,
    "despesasVariaveisNaoEssenciais": 800.00,
    "cambioFixasEssenciais": 750.00,
    "cambioFixasNaoEssenciais": 210.00,
    "cambioVariaveisEssenciais": 480.00,
    "cambioVariaveisNaoEssenciais": 240.00,
    "moradiaFixasEssenciais": 1800.00,
    "moradiaFixasNaoEssenciais": 0.00,
    "moradiaVariaveisEssenciais": 0.00,
    "moradiaVariaveisNaoEssenciais": 0.00
  },
  "dividas": [
    {
      "descricao": "Financiamento Veículo",
      "valorParcela": 850.00,
      "parcelasRestantes": 6,
      "saldoDevedor": 5100.00
    },
    {
      "descricao": "Empréstimo Consignado",
      "valorParcela": 400.00,
      "parcelasRestantes": 3,
      "saldoDevedor": 1200.00
    }
  ]
}
```

---

#### 2. Consultar Perfil Cadastrado
* **Método:** `GET`
* **URL:** `http://localhost:8080/perfis/1`

---

#### 3. Executar Simulação de Sobrevivência
* **Método:** `POST`
* **URL:** `http://localhost:8080/perfis/1/simulacoes`
* **Headers:**
  - `Content-Type: application/json`
  - `Idempotency-Key: sim-mariana-001` *(Obrigatório — envie um valor único por simulação)*
* **Body (JSON) — Desvalorização da moeda com política econômica:**
```json
{
  "tipoPolitica": "ECONOMICA",
  "incluirEventosInesperados": false,
  "tipoCenario": "DESVALORIZACAO_MOEDA"
}
```
* **Body (JSON) — Desastre natural com política de emergência:**
```json
{
  "tipoPolitica": "EMERGENCIA",
  "incluirEventosInesperados": false,
  "tipoCenario": "DESASTRE_NATURAL"
}
```
* **Body (JSON) — Evento inesperado consultado no `vault-dados`:**
```json
{
  "tipoPolitica": "PADRAO",
  "incluirEventosInesperados": true,
  "tipoCenario": "EVENTO_INESPERADO"
}
```

> **Teste de Idempotência:** Reenvie a mesma requisição `POST` mantendo o cabeçalho `Idempotency-Key: sim-mariana-001`. O sistema retornará status `200 OK` com o cabeçalho `X-Idempotency-Hit: true` e o mesmo `simulacaoId`, sem duplicar o cálculo.

---

#### 4. Consultar Relatório da Simulação
* **Método:** `GET`
* **URL:** `http://localhost:8080/simulacoes/1`

---

### Endpoints Internos (Comunicação entre Microsserviços)

Estes endpoints são consumidos internamente pelo `vault-api`, mas também podem ser acionados diretamente para depuração e testes de caos:

| Serviço | Método | Rota | Descrição |
| :--- | :--- | :--- | :--- |
| `vault-dados` (`8081`) | `GET` | `/inflacao` | Retorna a projeção de inflação (`inflacao.json`). Aceita `?delayMs=3000` ou `?falhar=true`. |
| `vault-dados` (`8081`) | `GET` | `/eventos` | Retorna os eventos inesperados (`eventos.json`). Aceita `?delayMs=3000` ou `?falhar=true`. |
| `vault-simulador` (`8082`) | `POST` | `/calcular` | Recebe perfil, política, inflação e eventos e devolve a projeção mês a mês. |

#### Exemplo de Payload Direto para o Motor (`POST http://localhost:8082/calcular`)
```json
{
  "perfil": {
    "id": 1,
    "nome": "Teste Direto Motor",
    "rendaMensal": 5000.00,
    "rendaFixaMensal": 5000.00,
    "rendaVariavelMensal": 0.00,
    "reservaTotal": 15000.00,
    "despesasFixas": 2200.00,
    "despesasVariaveis": 1000.00,
    "detalhamentoCenario": {
      "despesasFixasEssenciais": 1800.00,
      "despesasFixasNaoEssenciais": 400.00,
      "despesasVariaveisEssenciais": 400.00,
      "despesasVariaveisNaoEssenciais": 600.00,
      "cambioFixasEssenciais": 540.00,
      "cambioFixasNaoEssenciais": 120.00,
      "cambioVariaveisEssenciais": 240.00,
      "cambioVariaveisNaoEssenciais": 180.00,
      "moradiaFixasEssenciais": 1200.00,
      "moradiaFixasNaoEssenciais": 0.00,
      "moradiaVariaveisEssenciais": 0.00,
      "moradiaVariaveisNaoEssenciais": 0.00
    },
    "dividas": [
      {
        "descricao": "Cartão Parcelado",
        "valorParcela": 300.00,
        "parcelasRestantes": 4,
        "saldoDevedor": 1200.00
      }
    ]
  },
  "tipoPolitica": "PADRAO",
  "tipoCenario": "DESEMPREGO",
  "inflacao": {
    "fonte": "IPCA_TESTE",
    "taxaMensalMedia": 0.0045,
    "projecaoMensal": [0.0042, 0.0046, 0.0051],
    "fallbackAplicado": false
  },
  "eventos": [
    {
      "mesOcorrencia": 2,
      "descricao": "Conserto urgente",
      "impactoFinanceiro": 1200.00
    }
  ]
}
```

---

## Testando a Resiliência (Queda do `vault-dados`)

Para validar o comportamento de **Retry**, **Circuit Breaker** e **Fallback**:
### 1.  **Validar Idempotência:**

 Envie POST http://localhost:8080/perfis/1/simulacoes com Idempotency-Key: chave-teste-100. A resposta virá com status 201 Created e header X-Idempotency-Hit: false.

 Reenvie a mesma requisição com a mesma Idempotency-Key. O sistema retornará imediatamente 200 OK, header X-Idempotency-Hit: true e o mesmo simulacaoId, sem reprocessar cálculos ou duplicar registros no banco.

 ### 2. **Validar Tolerância a Falhas (Resilience4j):**

 Derrube o contêiner de dados com docker stop vault-dados (ou pare o serviço localmente).

 Dispare uma nova simulação com uma nova Idempotency-Key.
 O vault-api acionará o Circuit Breaker / Fallback, concluirá o cálculo utilizando taxa de inflação padrão (0.40% ao mês) sem eventos externos e sinalizará "houveTimeoutDados": true no JSON de resposta.
 
Restaure o serviço com docker start vault-dados.

---

## Demonstração automatizada (ponta a ponta)

Com o ambiente de pé (`docker compose up --build -d` e todos `healthy`), na pasta `Back-end`:

```bash
bash scripts/e2e.sh   # no Windows, use o Git Bash
```

O script cobre o fluxo feliz, a requisição duplicada e a queda forçada do `vault-dados` (que é religado ao final).

## Front-end

Na raiz do frontend, crie um `.env` com `VITE_API_BASE_URL=http://localhost:8080` e `VITE_USE_MOCKS=false`, depois rode `npm ci && npm run dev`.
