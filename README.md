# BuscaPet

Aplicação web para divulgar animais desaparecidos e encontrados, reunir avistamentos e coordenar a busca com privacidade. Projeto acadêmico (Projeto Integrador II — ADS) e de portfólio, em JavaScript com Vite e Supabase.

A mesma interface funciona em dois modos:

| Modo | Dados | Uso |
|---|---|---|
| **Apresentação** | `localStorage` e `IndexedDB` do navegador | Demonstração acadêmica, sem servidor. Executada localmente, conforme abaixo |
| **Conectado** | Supabase Auth, PostgreSQL com RLS e Storage privado | Contas reais e dados compartilhados. É o modo gerado para a Vercel (`vercel.json`) |

A V2 é desenvolvida na branch `desenvolvimento-v2`. A produção, em https://busca-pet-delta.vercel.app/, usa a branch `apresentacao-contas-2026-11-19`. O merge nela gera apenas uma prévia na Vercel; o modo conectado só chega ao domínio com um deploy de produção a partir desse commit.

Quem usou a versão anterior mantém os registros no próprio navegador, mas eles não aparecem no modo conectado nem são migrados.

## Funcionalidades

| Recurso | Apresentação | Conectado |
|---|:-:|:-:|
| Cadastro, login e recuperação de acesso | ✓ | ✓ (com confirmação por e-mail) |
| Perfil com telefone, preferência e foto 256 × 256 | ✓ | ✓ |
| Exclusão da própria conta com senha e confirmação | ✓ | ✓ |
| Animais, até cinco fotos, carteirinha e agenda de cuidados | ✓ | ✓ |
| Alertas de perda e encontro, com recompensa opcional | ✓ | ✓ |
| Reutilização das fotos do animal e troca da foto principal | ✓ | ✓ |
| Busca, filtros, favoritos e mapa com região aproximada | ✓ | ✓ |
| Avistamentos revisados pelo responsável | ✓ | ✓ |
| Contato por WhatsApp, somente com consentimento | ✓ | ✓ (pode ser revogado) |
| Denúncias, moderação e histórico de decisões | ✓ | ✓ |
| Cartaz em PNG, correspondências e vitrine de empresas | ✓ | — |

## Demonstração local

Requer Node.js 22 ou superior. Os comandos funcionam em Bash e PowerShell (se o PowerShell bloquear scripts, use `npm.cmd`).

```bash
npm ci
npm run build:presentation
npm run preview -- --host 127.0.0.1 --port 5186
```

Abra http://127.0.0.1:5186/#home. Para editar o código com recarga automática, use `npm run preview:local`.

| Perfil | E-mail | Senha |
|---|---|---|
| Tutor | `tutor@buscapet.test` | `BuscaPet@2026` |
| Administrador | `admin@buscapet.test` | `BuscaPet@2026` |

Essas contas existem apenas no navegador e não podem ser excluídas individualmente. Empresas se cadastram pelo site e dependem da aprovação do administrador. Siga o [roteiro de apresentação](docs/ROTEIRO_APRESENTACAO_ATUAL.md) e não use dados pessoais reais.

## Modo conectado em ambiente descartável

Requer também Docker em execução. Nada aqui acessa um projeto remoto.

```bash
npm ci
npm exec -- supabase start
npm exec -- supabase db reset --local --no-seed
npm exec -- supabase status
```

Crie `.env.local` com a URL da API e a chave publicável (ou `anon`) exibidas pelo último comando:

```dotenv
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=cole-a-chave-publicavel-local
```

Inicie com `npm run dev -- --host 127.0.0.1` e abra http://127.0.0.1:5173. O e-mail de confirmação do cadastro chega à caixa local em http://127.0.0.1:54324; o link retorna ao BuscaPet já com a conta ativa.

Nenhuma conta nasce com permissão administrativa. Para testar a moderação, cadastre uma conta e conceda o papel direto no banco local:

```bash
npm exec -- supabase db query --local "with alvo as (select id from auth.users where email = 'moderacao@example.test'), papel as (insert into public.user_roles(user_id, role) select id, 'administrador' from alvo) update public.profiles set active_role = 'administrador' where id in (select id from alvo)"
```

Ao terminar, `npm exec -- supabase stop --no-backup` descarta o ambiente e os dados.

## Testes

```bash
npm run check      # sintaxe
npm test           # unidade e regressão
```

| Escopo | Como executar |
|---|---|
| Navegador, modo apresentação | Prévia na porta 5186, `BASE_URL=http://127.0.0.1:5186`: `node tests/presentation-homologation.browser.cjs` e `npm run test:browser:modern-preview` |
| Banco: migrations, RLS e RPCs | `npm exec -- supabase test db --local` |
| Auth, Storage e regras via HTTP | `node tests/v2-*.local.cjs`, um arquivo por vez |
| Navegador, modo conectado | `npm run test:browser:v2-journey:local` e as suítes `admin-*:local`, com o Vite conectado na porta 5177 |

As variáveis exigidas e a cobertura de cada suíte estão em [docs/TESTES.md](docs/TESTES.md). As suítes `*.local.cjs` recusam qualquer endereço que não seja local. A CI repete tudo a cada push: [fundação V2](https://github.com/ppedromartins11/busca-pet/actions/workflows/v2-foundation.yml) (código, banco e modo conectado) e [homologação visual](https://github.com/ppedromartins11/busca-pet/actions/workflows/homologacao-apresentacao.yml) (modo apresentação).

## Arquitetura

```mermaid
flowchart LR
    UI[BPRealApp<br>telas e rotas] --> C{Modo}
    C -->|apresentação| L[local-preview.js<br>localStorage e IndexedDB]
    C -->|conectado| R[auth.js e remote-store.js]
    R --> A[Supabase Auth]
    R --> P[(PostgreSQL<br>RLS e RPCs)]
    R --> S[Storage privado]
```

- A interface usa os mesmos contratos (`BPAuth` e `BPRemoteStore`) nos dois modos.
- No modo conectado, a autorização é do banco. Regras sensíveis ficam em funções do schema privado, com RLS em todas as tabelas expostas.
- O mapa publica apenas regiões aproximadas. O telefone nunca aparece no alerta: é entregue a contas autenticadas enquanto o consentimento existir.
- O navegador nunca apaga arquivos do Storage, porque uma foto pode ilustrar vários registros. Remover uma foto desfaz o vínculo.

Detalhes em [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

## Limites conhecidos

- O modo conectado foi testado em prévia com o projeto Supabase real em 22/12/2026: cadastro com confirmação, recuperação de senha, alertas, avistamentos e acesso ao painel. Outra instalação precisa configurar SMTP, URLs de retorno e o primeiro administrador.
- Cartaz, correspondências e vitrine de empresas ainda não existem no modo conectado.
- Os textos de Termos e Privacidade (`src/connected-legal.js`) não passaram por revisão jurídica. O responsável e o contato ficam no início do arquivo.
- Fotos sem vínculo continuam no Storage privado até existir uma rotina de limpeza no servidor. Isso inclui as fotos de contas excluídas.
- O avistamento sem conta depende do Worker e da Edge Function em `cloudflare/` e `supabase/functions/`, que não foram implantados.
- Não houve teste físico em Safari/iPhone nem com leitor de tela.
- As permissões do modo apresentação demonstram as regras, mas não protegem contra quem controla o navegador.

## Documentação

- [Revisão acadêmica e seis requisitos](docs/REVISAO_ACADEMICA_2026-11-30.md)
- [Dossiê do Projeto Integrador II](docs/ENTREGA_PROJETO_INTEGRADOR_II_2026-11-24.md)
- [Matriz de rastreabilidade](docs/MATRIZ_RASTREABILIDADE.md)
- [Perguntas de Engenharia de Software](docs/PERGUNTAS_ENGENHARIA_PI2.md)

Os demais arquivos em `docs/` registram etapas anteriores e valem para a data indicada em cada um. O protótipo antigo ainda abre com `npm run demo`.
