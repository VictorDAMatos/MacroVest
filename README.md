# Vault Frontend

Frontend responsivo para o Vault, uma aplicação de simulação de sobrevivência financeira. A interface inicia em modo demonstrativo, usa dados fictícios identificados visualmente e possui uma camada de serviços preparada para integrar com o `vault-api`.

> O Vault é uma ferramenta de simulação. Seus resultados são projeções condicionadas aos dados e às premissas utilizadas, não garantias de sobrevivência financeira nem aconselhamento financeiro.

## Requisitos

- Node.js 20 ou superior.
- npm.

O projeto não usa dependências em tempo de execução. O único pacote de desenvolvimento é o TypeScript.

## Instalação e execução

No terminal, dentro da pasta do projeto:

```bash
npm install
npm run dev
```

A aplicação estará disponível em `http://localhost:5173`.

Para gerar a versão de produção:

```bash
npm run build
```

Os arquivos serão gerados na pasta `dist/`. Para testar a versão compilada localmente:

```bash
npm run preview
```

O preview será servido em `http://localhost:4173`.

## Configuração de integração

Copie `.env.example` para `.env` e ajuste os valores. No PowerShell do Windows, use `Copy-Item .env.example .env`:

```env
VITE_API_BASE_URL=http://localhost:8080
VITE_USE_MOCKS=true
# VITE_IDEMPOTENCY_HEADER=
```

`http://localhost:8080` é o endereço-base da API, não uma rota completa. O frontend acrescenta os caminhos, por exemplo `/perfis` e `/simulacoes/{id}`. O servidor do frontend continua em `http://localhost:5173`; são dois servidores diferentes. Se o backend estiver em outro computador, substitua `localhost` pelo IP desse computador na rede local e permita a origem do frontend na configuração de CORS.

A porta `8080` confirma apenas onde a API está escutando. Ela não define, por si só, os contratos JSON nem cria rotas de login/cadastro. Como a autenticação ainda não foi especificada, mantenha `VITE_USE_MOCKS=true` para entrar no Vault. Alterar para `false` ativa o modo API, mas os formulários de login/cadastro permanecem bloqueados até o backend fornecer endpoints de autenticação.

### Modo Mock

Mantenha `VITE_USE_MOCKS=true`. O frontend utiliza perfis, cenários e resultados de demonstração. Perfis mock, rascunhos e preferências são persistidos no `localStorage` do navegador.

Os resultados mock são fixtures demonstrativas. Eles não reproduzem nem substituem o motor de cálculo do backend.

### Modo API

Altere para:

```env
VITE_USE_MOCKS=false
VITE_API_BASE_URL=http://localhost:8080
```

Reinicie o servidor (`npm run dev`). O frontend passa a chamar os endpoints públicos documentados:

| Operação | Método e rota |
|---|---|
| Criar perfil | `POST /perfis` |
| Consultar perfil | `GET /perfis/{id}` |
| Iniciar simulação | `POST /perfis/{id}/simulacoes` |
| Consultar simulação | `GET /simulacoes/{id}` |

A API deverá permitir CORS para a origem do frontend. Nenhuma senha, chave ou segredo deve ser armazenado no código do cliente.

**Importante sobre os contratos:** o material do projeto informa as rotas, mas não define integralmente os DTOs de requisição/resposta. Os mapeamentos em `src/services/api.ts` são adaptadores provisórios e precisam ser alinhados aos DTOs reais antes da integração definitiva. Consulte `docs/backend-contract.md`.

## Estrutura do projeto

```text
vault-frontend/
├── docs/
│   ├── backend-contract.md
│   └── nielsen-checklist.md
├── scripts/
│   ├── build-assets.mjs
│   ├── dev-server.mjs
│   └── env.mjs
├── src/
│   ├── data/
│   │   └── mock-data.ts
│   ├── services/
│   │   ├── api.ts
│   │   └── errors.ts
│   ├── utils/
│   │   ├── format.ts
│   │   └── storage.ts
│   ├── main.ts
│   ├── styles.css
│   └── types.ts
├── .env.example
├── index.html
├── package.json
└── tsconfig.json
```

### Principais responsabilidades

- `src/main.ts`: navegação, composição das páginas, eventos e estado da interface.
- `src/types.ts`: modelos e tipos centrais do frontend.
- `src/services/api.ts`: configuração de integração, cliente HTTP, adaptadores e serviços de perfil/simulação. A URL-base padrão é `http://localhost:8080`.
- `src/services/auth.ts`: cadastro/login demonstrativos, hash de senha e gerenciamento de sessão local.
- `src/services/errors.ts`: erro padronizado de comunicação com API.
- `src/data/mock-data.ts`: perfil e resultados fictícios para demonstração.
- `src/utils/storage.ts`: persistência local de perfis mock, rascunhos e preferências.
- `src/utils/format.ts`: formatação `pt-BR`, moeda e datas.
- `src/styles.css`: tokens de design, temas, acessibilidade e responsividade.
- `scripts/`: carregamento de `.env`, compilação de assets e servidor estático sem dependência de framework.

## Funcionalidades implementadas

- Tela de login obrigatória antes do acesso ao painel, com subtelas de criação de conta e recuperação de senha.
- Cadastro/login demonstrativos no navegador, com validação de campos, hash de senha PBKDF2, opção de manter a sessão e logout.
- Ao criar uma conta, o Vault cria automaticamente um perfil financeiro principal com o nome informado no cadastro e o associa ao identificador dessa conta. Ao entrar novamente, o perfil é recuperado.
- O perfil principal começa sem valores financeiros fictícios; renda, despesas, reservas e dívidas devem ser preenchidas pelo usuário antes de executar uma simulação.
- Dados de perfis, rascunhos e simulações isolados por conta demonstrativa neste navegador, sem importar dados anônimos de outra sessão para uma conta recém-criada.
- Dashboard com indicadores de renda, despesas, reservas e dívidas.
- Perfil financeiro com fontes de renda, despesas fixas/variáveis, reservas e dívidas dinâmicas.
- Cadastro de perfis e consulta por ID no modo API.
- Seletor explícito do perfil usado em cada simulação; o ID escolhido é preservado e enviado ao serviço de simulação, sem depender da posição na lista.
- Reordenação de perfis com persistência local no modo Mock e exclusão de perfis com confirmação, incluindo limpeza do resultado associado e escolha automática de outro perfil ativo.
- Rascunhos locais separados dos perfis cadastrados no servidor.
- Três políticas de consumo selecionáveis.
- Cenários mock para reserva reduzida, alto comprometimento, evento inesperado, indisponibilidade da inflação, desvalorização da moeda e desastre natural.
- No cenário de desvalorização da moeda, os custos sensíveis ao câmbio sofrem pressão mensal crescente; no cenário de desastre natural, são demonstrados gastos extraordinários com reparos e moradia/deslocamento temporários.
- Simulação mock assíncrona e fluxo API com polling progressivo e limite de consultas.
- Resultado com tempo de sobrevivência, gráfico SVG, detalhamento mensal, eventos e metadados de processamento.
- Tema claro, escuro e automático.
- Tamanho de fonte, alto contraste e redução de animações.
- Navegação por teclado, foco visível, landmarks semânticos, avisos com região `aria-live` e tabela alternativa para o gráfico.
- Layout adaptado para desktop, tablet e smartphone.
- Ajuda contextual e aviso de responsabilidade.

## Autenticação demonstrativa

A aplicação abre na tela de login. Em modo Mock, é possível criar uma conta local e entrar com e-mail e senha. O cadastro utiliza PBKDF2 com salt aleatório para não armazenar a senha em texto puro; a sessão pode ser mantida no navegador ou apenas na aba/sessão atual. O logout retorna à tela de login. Os perfis, rascunhos e simulações são separados por identificador de conta demonstrativa no armazenamento local.

Esta autenticação existe somente para demonstração do frontend. Ela não substitui autenticação de servidor, não protege dados contra alguém com acesso ao perfil local do navegador e não deve ser usada para contas ou informações financeiras reais. Não foram criados endpoints de autenticação fictícios.

A tela **Esqueci minha senha** demonstra a etapa inicial do fluxo, mas não envia e-mail, não verifica identidade e não altera credenciais. O fluxo real depende de endpoints, emissão/validação de token e serviço de envio de mensagens definidos pelo backend.

## Limitações conhecidas e decisões explícitas

1. O contrato apresentado não define endpoints de listagem, atualização ou exclusão de perfis. O frontend não chama `GET /perfis`, `PUT`, `PATCH` ou `DELETE`. Por isso, reordenação persistente e exclusão funcionam somente no modo Mock; no modo API, a ordem é apenas de apresentação durante a sessão e a ação de excluir fica desabilitada.
2. Edição de um perfil já carregado é mantida como rascunho local. O envio ao servidor cria um perfil novo, por meio de `POST /perfis`.
3. Os campos de request/response são provisórios até a definição dos DTOs oficiais. As telas não devem ser alteradas para acompanhar mudanças de DTO; ajuste os adaptadores.
4. O endpoint público de health check agregado não foi informado. Nenhum acesso direto a `vault-dados` ou `vault-simulador` é feito pelo frontend.
5. O polling termina após um número limitado de consultas. O estado `timeout` do frontend significa que o acompanhamento do navegador atingiu o limite; não prova que o backend interrompeu o processamento.
6. Não há retry automático de `POST`. O frontend desabilita a ação enquanto o envio está em andamento.
7. O cabeçalho de idempotência só é enviado quando `VITE_IDEMPOTENCY_HEADER` é configurado com o nome acordado com o backend.
8. Os dados e resultados mock são fictícios e devem permanecer identificados como demonstração.
9. Os cenários de desvalorização da moeda e desastre natural são demonstrativos e locais. Não são enviados à API até que o backend defina parâmetros e regras para esses casos.
10. O contrato não especifica autenticação, criação de conta ou recuperação de senha. Login e cadastro estão limitados ao modo Mock local; o modo API mantém o acesso bloqueado até o backend publicar um contrato de autenticação.
11. O perfil principal local é criado a partir do nome da conta demonstrativa. Ele não representa um perfil já salvo no backend e não deve ser confundido com o cadastro remoto `POST /perfis`.

## Teste rápido de compilação

```bash
npm run build
```

A compilação TypeScript deve terminar sem erros e preparar `dist/` com HTML, CSS, JavaScript e configuração de runtime.
