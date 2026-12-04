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
```

`http://localhost:8080` é o endereço-base da API, não uma rota completa. O frontend acrescenta os caminhos, por exemplo `/perfis` e `/simulacoes/{id}`. O servidor do frontend continua em `http://localhost:5173`; são dois servidores diferentes. Se o backend estiver em outro computador, substitua `localhost` pelo IP desse computador na rede local e permita a origem do frontend na configuração de CORS.

Para usar o back-end (pasta `Back-end/`), defina `VITE_USE_MOCKS=false`. Login e cadastro continuam locais e demonstrativos.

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

O contrato completo está em `docs/backend-contract.md`, e a execução do back-end em `Back-end/readme_plataforma_vault.md`.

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

## Limitações conhecidas

1. Não há endpoints de autenticação, listagem, edição ou exclusão de perfis.
2. O servidor guarda totais; o detalhamento por item fica só neste navegador.
3. Os cenários de desvalorização da moeda e desastre natural existem apenas no modo Mock.

## Teste rápido de compilação

```bash
npm run build
```

A compilação TypeScript deve terminar sem erros e preparar `dist/` com HTML, CSS, JavaScript e configuração de runtime.
