# Vault — Frontend integrado ao backend

O Vault é um simulador de sobrevivência financeira. Esta versão integra a interface TypeScript ao backend Java/Spring Boot e mantém os cenários de simulação disponíveis tanto no modo demonstrativo quanto no modo API.

## Estrutura

- `src/`: frontend, páginas, estado, adaptadores e dados demonstrativos.
- `Back-end/vault-api`: gateway REST público e persistência MySQL.
- `Back-end/vault-dados`: fixtures de inflação e eventos inesperados.
- `Back-end/vault-simulador`: motor matemático e políticas de consumo.
- `docs/backend-contract.md`: contrato entre frontend e API.

## Executar o backend

O arquivo Docker Compose está dentro de `Back-end/`. No PowerShell:

```powershell
Set-Location .\Back-end
docker compose up --build -d
docker compose ps
```

Aguarde os quatro serviços (`vault-mysql`, `vault-dados`, `vault-simulador` e `vault-api`) ficarem saudáveis. O gateway fica em `http://localhost:8080`.

Para verificar o gateway:

```powershell
Invoke-RestMethod http://localhost:8080/health
```

O arquivo `Back-end/.env` guarda a senha local do MySQL. Ele não deve ser enviado ao Git. Use `Back-end/.env.example` como modelo. Para parar os serviços, execute `docker compose down` dentro de `Back-end/`. Não acrescente `-v` se quiser preservar o banco.

## Executar o frontend

Abra outro PowerShell na raiz do projeto, onde está `package.json`:

```powershell
npm ci
npm run dev
```

A interface ficará em `http://localhost:5173`.

A configuração padrão desta integração é:

```env
VITE_API_BASE_URL=http://localhost:8080
VITE_USE_MOCKS=false
```

Esses valores ficam em `.env.example`. Crie o `.env` local a partir dele. O `.env` não deve ser enviado ao GitHub. Para usar os dados demonstrativos em vez da API, altere `VITE_USE_MOCKS=true` e reinicie `npm run dev`.

Frontend e backend são processos separados: o primeiro usa a porta `5173`; o gateway usa `8080`.

## Funcionalidades conectadas à API

- Cadastro e consulta de perfis por `POST /perfis` e `GET /perfis/{id}`.
- Execução de simulações com `POST /perfis/{id}/simulacoes`, chave `Idempotency-Key` e retorno do relatório final.
- Três políticas de consumo: `PADRAO`, `ECONOMICA` e `EMERGENCIA`.
- Oito cenários: desemprego, cenário base, reserva reduzida, alto comprometimento, evento inesperado, inflação indisponível, desvalorização da moeda e desastre natural.
- Resultado mensal com saldo inicial/final, despesas, inflação, eventos, renda considerada e parcelas de dívidas.
- Persistência do relatório de simulação e dos eventos considerados.

Antes de executar uma simulação, o frontend consulta o perfil salvo na API e compara renda fixa/variável, despesas, reservas e dívidas com os valores exibidos. Se houver divergência, a execução é bloqueada para evitar que o motor calcule um cadastro antigo ou diferente daquele que aparece na tela. Nesse caso, envie o perfil novamente para criar um novo registro e selecione o novo ID.

O frontend envia ao backend o detalhamento necessário para aplicar as políticas às despesas essenciais/não essenciais, além dos dados de sensibilidade cambial, moradia, rendas fixa/variável e saldo devedor das dívidas. Esse detalhamento é armazenado pelo backend junto ao perfil.

### Significado dos cenários

- **Desemprego:** desconsidera a renda fixa e mantém as rendas não fixas.
- **Cenário base:** mantém as rendas cadastradas e as despesas regulares.
- **Reserva reduzida:** considera 25% das reservas cadastradas.
- **Alto comprometimento:** aumenta despesas e parcelas de dívidas em 35%.
- **Evento inesperado:** solicita eventos ao `vault-dados` e aplica os impactos nos meses indicados.
- **Inflação indisponível:** usa uma premissa padrão de 0,40% ao mês e sinaliza a contingência.
- **Desvalorização da moeda:** aplica pressão crescente aos custos sensíveis ao câmbio, considerando a categoria cadastrada.
- **Desastre natural:** aplica reparos emergenciais no terceiro mês e custos temporários de moradia/deslocamento entre os meses 4 e 6.

As regras são hipóteses de simulação, não previsões econômicas. A inflação regular usada no modo API vem da fonte de dados do backend.

### Políticas de consumo

Quando o perfil contém o detalhamento, as políticas seguem a classificação das despesas:

- **Padrão:** mantém todas as despesas.
- **Econômica:** mantém 100% das essenciais e 50% das não essenciais.
- **Emergência:** mantém somente as essenciais.

Perfis antigos sem detalhamento continuam legíveis. Para eles, o backend usa a regra de compatibilidade anterior e apresenta um aviso no resultado quando a política depende da classificação ausente. Cadastre novamente o perfil para utilizar o detalhamento completo.

## Limitações do backend

- A API não oferece endpoint para listar todos os perfis nem para atualizar um perfil já cadastrado. Os perfis criados/consultados ficam em uma lista local por navegador; a ordem dessa lista é persistida localmente. A exclusão usa `DELETE /perfis/{id}` e remove as simulações associadas.
- Login, criação de conta e recuperação de senha permanecem demonstrativos no navegador. Não há autenticação no backend.
- Perfis criados antes desta versão podem não conter classificação de despesas, sensibilidade cambial, moradia ou saldo devedor individual. O sistema sinaliza quando recorre a regras de compatibilidade.

## Testes

Frontend:

```powershell
npm ci
npm run build
```

Backend, com Java 21 e Maven 3.9+, dentro de `Back-end/`:

```powershell
mvn clean test
```

O script `Back-end/scripts/e2e.sh` cobre fluxos ponta a ponta e pode ser executado no Git Bash com Docker ativo.

> O Vault é uma ferramenta de simulação. Seus resultados dependem dos dados e das premissas escolhidas; não são garantias de sobrevivência financeira nem aconselhamento financeiro.
