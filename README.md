# BuscaPet

## Revisão acadêmica — 30/11/2026

A revisão de frontend acrescenta favoritos por conta, perfil pessoal com foto e telefone opcional, exclusão da conta criada pelo usuário mediante senha e confirmação, e destaque de recompensas. Mantém a identidade visual, o build `presentation`, a persistência local e as contas de demonstração. Consulte [a revisão acadêmica e os critérios de aceite](docs/REVISAO_ACADEMICA_2026-11-30.md). As evidências abaixo, datadas de 24/11, são da versão anterior.


Aplicação web de apoio à divulgação e ao acompanhamento de animais desaparecidos e encontrados, com recursos para tutores, empresas pet e administração.

## Entrega atual — Projeto Integrador II (24/11/2026)

- **Aplicação:** https://busca-pet-delta.vercel.app/
- **Branch de apresentação:** `apresentacao-contas-2026-11-19`
- **Baseline funcional confirmada:** `2507a68ec1dcaa3bd6b6f3ba4cd8e87f667e36e2`
- **Frontend:** SPA JavaScript/Vite, HTML e CSS
- **Persistência efetivamente publicada:** `localStorage` e `IndexedDB` do navegador — **sem Supabase ativo nessa versão**.

**Funcionalidades demonstráveis:** login/cadastro local; tutores, empresas e administradores; cadastro de animais e fotos; alertas de perda/encontro; mapa e avistamentos; cartaz PNG; correspondências por características; carteirinha; agenda; serviços veterinários/pet shops; vitrine de empresas após aprovação; moderação e denúncias. O administrador também pode cadastrar animais e publicar alertas próprios.

**Limites:** dados não são sincronizados entre aparelhos; não há chat interno compartilhado, autenticação segura de servidor, antispam robusto ou e-mail transacional. Os animais e alertas previamente preenchidos são registros de demonstração. Não use dados pessoais, fotos sem autorização nem senhas particulares nesse modo.

### Como executar e verificar

Requer Node.js 22 ou superior:

```bash
npm ci
npm run check
npm test
npm run build:presentation
npm run preview -- --host 127.0.0.1 --port 5186
```

Abra `http://127.0.0.1:5186/#home`. Para edição contínua em modo local, utilize `npm run preview:local`. O workflow de navegador usa Chromium com o build de apresentação na porta 5186. Os testes de integração com Supabase pertencem a outro modo e não podem ser usados como evidência de produção nesta versão.

**Contas de avaliação (somente modo local):** `tutor@buscapet.test` / `BuscaPet@2026`; `admin@buscapet.test` / `BuscaPet@2026`. Empresas criam conta comercial pelo site e dependem de aprovação administrativa no mesmo navegador. As credenciais de avaliação não aparecem mais no login.

### Documentação acadêmica principal

1. [Dossiê de entrega do Projeto Integrador II](docs/ENTREGA_PROJETO_INTEGRADOR_II_2026-11-24.md).
2. [Roteiro atualizado para apresentação](docs/ROTEIRO_APRESENTACAO_ATUAL.md).
3. [Perguntas e respostas de Engenharia de Software](docs/PERGUNTAS_ENGENHARIA_PI2.md).
4. [Matriz de requisitos e rastreabilidade](docs/MATRIZ_RASTREABILIDADE.md).
5. [Arquitetura e limites de implantação](docs/ARQUITETURA.md).
6. [Testes e resultados](docs/TESTES.md).

**Evidências:** [check, testes e build](https://github.com/ppedromartins11/busca-pet/actions/runs/44581445999) · [homologação em Chromium](https://github.com/ppedromartins11/busca-pet/actions/runs/44581445883). Execuções de 19/11/2026, antes da revisão de documentação. A publicação foi confirmada em 24/11/2026.

---

## Registro histórico de desenvolvimento e integração

O conteúdo abaixo foi preservado como registro das versões anteriores. **Não é a instrução operacional para a apresentação atual**: pode mencionar rotas, ambientes, métricas, credenciais de protótipo antigo ou integrações remotas sem homologação. Os documentos acadêmicos acima são a referência vigente.


SPA em JavaScript e Vite para publicar e acompanhar buscas por animais. O modo conectado usa Supabase Auth, PostgreSQL com RLS e o bucket privado `pet-media`. A homologação online isolada ainda não está configurada. **Não copie valores de `.env` para uma demonstração nem aponte testes para produção.** Em build de produção sem as duas variáveis do Supabase, a aplicação mostra uma mensagem de configuração e não abre o protótipo local.

## Iniciar o modo conectado

Requer Node.js 22 ou superior. Em PowerShell:

```powershell
npm.cmd ci
# Só depois de criar e autorizar um projeto Supabase isolado:
Copy-Item .env.example .env.local
npm.cmd run dev -- --host 127.0.0.1
```

Abra a URL impressa pelo Vite. Substitua os dois valores de exemplo em `.env.local` por URL e chave publicável do projeto de homologação isolado. `.env.local` e `.env` são ignorados pelo Git. Jamais coloque `service_role`, secret key, senha de banco ou segredo de Worker em variáveis `VITE_` ou arquivos do frontend. Reinicie o servidor após mudar o ambiente.

Configure manualmente **Authentication → URL Configuration** no projeto isolado para o host e a porta usados pelo Vite. O cadastro retorna para `/#login` e a recuperação de senha usa `/?auth=reset`. A confirmação de e-mail e o envio de mensagens dependem da configuração de Auth/SMTP hospedada. Consulte o [estado e roteiro da homologação](docs/DEMO_HOMOLOGACAO.md) antes de cadastrar uma conta de teste.

## O que funciona no modo conectado

- Cadastro, login, sessão persistente, logout, pedido de recuperação e redefinição por Supabase Auth, conforme a configuração de e-mail do projeto.
- Feed público e detalhe de ocorrências, com pesquisa por texto e filtros.
- Animais próprios: cadastro, listagem, detalhe, edição e exclusão confirmada.
- Ocorrências: publicação, detalhe, edição e alteração de situação pelo responsável.
- Fotografias: validação até 5 MiB, upload para bucket privado e leitura autorizada, sem URL pública permanente.
- Fotos privadas do animal, tema claro/escuro/automático e painel de acessibilidade estão implementados localmente. A persistência de fotos de animais requer a migration incremental descrita em [FINALIZACAO_MVP_20261021.md](docs/FINALIZACAO_MVP_20261021.md), ainda não aplicada remotamente.
- Avistamento por usuário autenticado e leitura pelo responsável autorizado.

A autorização efetiva depende dos grants, das políticas RLS e das RPCs da migration. O frontend nunca recebe chave privilegiada. Os testes locais não substituem a homologação de escrita e isolamento com duas identidades no projeto remoto.

O relato de visitante **sem conta** ainda depende de Cloudflare Worker, Turnstile e Edge Function, que não foram publicados. Denúncias e moderação têm código e migrations locais, mas dependem da aplicação dos contratos e de homologação no ambiente conectado; favoritos e tarefas continuam indisponíveis nesse modo. Nenhum dado fictício do protótipo é exibido como ocorrência remota.

## Prévia da interface moderna para apresentação

Execute `npm.cmd run preview:local` e abra `http://127.0.0.1:5173/#home`. O comando isola o `.env` e abre a `BPRealApp` com dados somente neste navegador, sem conta real ou senha. Para outra porta: `npm.cmd run preview:local -- 5186`.

Antes da apresentação, entre em **Minha conta → Limpar dados desta prévia** e confirme a exclusão. Na tela de entrada, escolha **Tutor Local**. Cadastre um animal com foto; publique um alerta de animal desaparecido e use **Marcar centro do mapa** com consentimento. Demonstre feed, busca, filtros, detalhe, mapa e avistamento. No detalhe do alerta, crie uma **denúncia de teste**. Saia, escolha **Administrador Local**, abra **Denúncias**, registre a decisão e confira o reflexo no feed e no mapa. Em **Ocorrências**, restaure a publicação e consulte o histórico. A lista textual do mapa continua disponível quando os blocos do OpenStreetMap não carregam. Use somente dados e fotos autorizados. A limpeza remove também denúncias, decisões e rascunhos locais; preferências de acessibilidade permanecem no dispositivo. Os perfis locais não são contas ou permissões do Supabase.

Para gerar os mesmos fluxos como arquivos estáticos, execute `npm.cmd run build:presentation` e `npm.cmd run preview`. A Vercel usa esse build pelo `vercel.json`. O modo `presentation` ignora a configuração Supabase mesmo quando variáveis `VITE_SUPABASE_*` existem no ambiente; `npm.cmd run build` preserva o modo conectado para evolução posterior.

## Modo local de contingência legado

Para uma demonstração isolada, mesmo quando existe `.env` no checkout, execute `npm.cmd run demo`. O comando inicia o Vite em `127.0.0.1:5173` sem carregar o arquivo de ambiente do projeto; para outra porta, use `npm.cmd run demo -- 5180`. Confira o aviso de **protótipo local** antes de apresentar. As credenciais e os registros abaixo são fictícios e ficam somente no navegador.

Sem `.env` e `.env.local` com as variáveis `VITE_SUPABASE_*`, reinicie o Vite. O aviso visual identifica o **protótipo local**, cujos dados ficam neste navegador. As contas fictícias abaixo usam somente a senha de demonstração `BuscaPetDemo!`:

| Papel | E-mail |
|---|---|
| Tutor | `tutor@demo.buscapet` |
| Colaborador | `colaborador@demo.buscapet` |
| Moderador | `moderador@demo.buscapet` |

Esse modo simula cadastro, login, pistas, tarefas, denúncias e moderação. Não oferece autenticação ou colaboração segura entre dispositivos. Não use dados pessoais nem senhas reais nele.

## Verificações

```powershell
npm.cmd run check
npm.cmd test
npm.cmd run build
```

Com Vite conectado já iniciado e Chrome/Edge disponível, `npm.cmd run test:browser:real` testa rotas públicas, guarda de rota privada, ausência de seeds, teclado e larguras de 360 a 1440 px. Ele faz uma tentativa de login inválido, sem criar contas ou dados. Para repetir o teste de navegador do protótipo local, inicie um servidor sem as variáveis Supabase e execute `npm.cmd run test:browser` com `BASE_URL` apontando para ele. Os resultados remotos e os limites de Auth estão em [MVP_HOMOLOGACAO_20261021.md](docs/MVP_HOMOLOGACAO_20261021.md).

## Código e documentação

`src/auth.js` preserva a API `BPAuth`; `src/remote-store.js` reúne as operações de Data API e Storage; `src/real-app.js` apresenta o modo conectado; `src/store.js` e `src/app.js` preservam o protótipo offline; `src/events.js` escolhe o modo. A migration inicial está em `supabase/migrations/20261020233414_initial_buscapet_schema.sql`; o checkout contém migrations incrementais posteriores.

Veja [DEMO_HOMOLOGACAO.md](docs/DEMO_HOMOLOGACAO.md), [ARQUITETURA.md](docs/ARQUITETURA.md), [HOMOLOGACAO_MIGRATION.md](docs/HOMOLOGACAO_MIGRATION.md) e [SPRINT2_2_INGRESS.md](docs/SPRINT2_2_INGRESS.md). Parte da documentação anterior descreve o estado histórico da Sprint 2; confirme sempre a data dos relatórios antes de tratar resultados antigos como atuais.

O estado acadêmico atual, resultados e limites estão em [VERIFICACAO_ACADEMICA_2026-11-16.md](docs/VERIFICACAO_ACADEMICA_2026-11-16.md), com a [matriz de rastreabilidade](docs/MATRIZ_RASTREABILIDADE.md). [FINALIZACAO_MVP_20261021.md](docs/FINALIZACAO_MVP_20261021.md) permanece como registro histórico.

### Acessibilidade e layout — revisão de 30/11/2026

VLibras oficial carregado automaticamente na lateral direita, fechado até interação. Preferências visuais, navegação por teclado e persistência local preservadas. Consulte a [auditoria de acessibilidade e responsividade](docs/AUDITORIA_ACESSIBILIDADE_2026-11-30.md).
