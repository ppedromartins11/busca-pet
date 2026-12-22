# Revisão acadêmica do BuscaPet — 30/11/2026

**Curso:** Análise e Desenvolvimento de Sistemas — Projeto Integrador II  
**Professor avaliador informado:** Odirley Franco de Oliveira  
**Repositório pessoal:** https://github.com/ppedromartins11/busca-pet  
**Aplicação:** https://busca-pet-delta.vercel.app/  
**Escopo:** frontend funcional com persistência local, sem ativar banco remoto ou backend.

## Objetivo

Evoluir o produto sem substituir o projeto acadêmico, a identidade visual ou as funcionalidades existentes. A versão de 24/11 é preservada no histórico Git. Os requisitos acadêmicos originais mantêm sua numeração, sem criar enunciados atribuídos ao professor.

## Melhorias e critérios de aceite

| Melhoria | Critério de aceite | Módulos |
|---|---|---|
| Favoritos | Salvar e remover alertas públicos; cada conta consulta sua lista; sem duplicatas; sobreviver à recarga | local-account-domain.js, local-preview.js, account-views.js |
| Perfil | Editar nome, telefone opcional e preferência; não publicar telefone automaticamente | local-account-domain.js, local-preview.js, account-views.js |
| Fotografia | JPEG/PNG/WebP de até 5 MiB; recorte central para JPEG 256 × 256; opção de remover; armazenamento local limitado | account-views.js, local-account-domain.js |
| Exclusão individual | Senha correta e confirmação; remoção de vínculos e encerramento de sessão; outras contas mantidas; exemplos protegidos | local-preview.js, local-account-domain.js, drafts.js |
| Recompensas | Valor positivo em centavos exibido em reais nos cartões e detalhes; zero não exibe selo | account-views.js |
| Refatoração | Separar regras, renderização de cartões e carregamento de capas; reduzir responsabilidades do controlador | local-account-domain.js, account-views.js, alert-photo-loader.js |

## Engenharia de software

A separação entre domínio, persistência e apresentação melhora coesão e reduz o acoplamento. O carregador de capas recebe dependências explícitas e encerra observadores quando a rota muda. A base de testes local preserva os exemplos e dados existentes por extensão aditiva do estado. A refatoração é incremental: não se afirma arquitetura perfeitamente desacoplada, SOLID integral ou que todo arquivo grande foi dividido.

A exclusão remove da coleção JSON a conta, perfis, animais, alertas, avistamentos/denúncias ligados, favoritos, agenda, carteirinha, dados comerciais e histórico que referencia registros removidos. Fotos compartilhadas entre registros sobreviventes são preservadas; blobs órfãos são removidos posteriormente com fila de limpeza. Não existe transação distribuída entre localStorage e IndexedDB. O mecanismo de rascunhos impede uma gravação pendente de recriar dados após limpeza.

## Validação

Os testes existentes de regressão e homologação Chromium devem continuar passando. A nova suíte testa favoritos, isolamento, foto, senha e confirmação para exclusão, preservação de outras contas e formatação monetária. A homologação do navegador cobre os fluxos novos e os existentes nas larguras 320, 390, 768 e 1440 px. Os resultados efetivos serão associados aos checks da revisão no GitHub; não se deve afirmar homologação sem execução aprovada.

## Equivalência no modo conectado (V2)

A versão publicada continua local. Na branch `desenvolvimento-v2`, os requisitos também funcionam com Supabase em ambiente descartável:

| Requisito | Implementação conectada | Evidência automatizada |
|---|---|---|
| Favoritos | Tabela `favorites` com RLS por titular | `tests/v2-favorites.local.cjs`, `tests/v2-journey.local.cjs` |
| Perfil | `profiles` e `personal_profiles`, visíveis somente ao titular | `supabase/tests/v2_account.test.sql`, `tests/v2-journey.local.cjs` |
| Fotografia 256 × 256 | Mesmo recorte no navegador; formato e tamanho conferidos no banco | `supabase/tests/v2_account.test.sql`, `tests/v2-journey.local.cjs` |
| Exclusão individual | RPC `delete_my_account_v2`: exige entrada com senha nos últimos cinco minutos e recusa contas de moderação | `supabase/tests/v2_account.test.sql`, `tests/auth-real.test.cjs`, `tests/v2-journey.local.cjs` |
| Recompensas | `reward_cents` validado no banco e exibido enquanto o alerta está ativo | `supabase/tests/v2_occurrence_domain.test.sql`, `tests/v2-journey.local.cjs` |
| Refatoração | `account-views.js` e `local-account-domain.js` atendem aos dois modos | `npm test` |

A exclusão conectada remove também avistamentos enviados e denúncias recebidas nos alertas da conta. Denúncias feitas sobre alertas de terceiros permanecem sem o autor. Os arquivos de foto perdem o vínculo e deixam de ser acessíveis, mas aguardam limpeza no servidor.

## Limites e demonstração

Vercel utiliza `npm run build:presentation`. Supabase permanece desativado no build. Todas as permissões e dados são locais, manipuláveis por quem controla o navegador. A preferência de contato não gera envio de mensagem, e a recompensa não representa pagamento intermediado. As contas de demonstração são protegidas de exclusão individual; não use a limpeza integral de dados durante a apresentação. A exclusão não se estende a dispositivos externos. Não há teste físico de Safari ou garantia de comportamento concorrente em múltiplas abas.

## Referências

- [Arquitetura](ARQUITETURA.md)
- [Testes](TESTES.md)
- [Matriz de rastreabilidade](MATRIZ_RASTREABILIDADE.md)
- [Roteiro](ROTEIRO_APRESENTACAO_ATUAL.md)
- [Dossiê anterior](ENTREGA_PROJETO_INTEGRADOR_II_2026-11-24.md)
