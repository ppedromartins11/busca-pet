# BuscaPet 2.0 — Sprint 01: auditoria e fundação
Data: 07/12/2026 | Base: ef55559e661ded228ab2fd15536618cf797e8dec (PI II).
Status: iniciada; auditoria estática parcial. Backend ainda não homologado.

## Decisão de arquitetura
Preservar a SPA Vite/JavaScript e a interface aprovada. Evoluir a integração existente (Supabase Auth, PostgreSQL/Data API, Storage e RPCs) antes de cogitar reescrita. Se a disciplina exigir API própria ou linguagem específica, rever a decisão antes da Sprint 02. Branch de trabalho: desenvolvimento-v2. Não alterar main, repositório do grupo, branch de apresentação ou domínio publicado. Não vincular ou aplicar migrations a projeto remoto nesta sprint.

## Evidências inspecionadas na base
- package.json: @supabase/supabase-js 2.118.0, CLI supabase 2.121.0, Vite 8.3.4, Node >=22; scripts check, test, build e build:presentation.
- src/main.js: ordem de imports com contratos globais window; migrar gradualmente, sem ruptura.
- src/supabase-client.js: modo presentation ignora credenciais; modo conectado usa URL e chave publicável.
- src/auth.js: autenticação remota, hidratação de profiles/user_roles/partner_profiles e troca de função; também existe modo legado.
- src/remote-store.js (810 linhas) e src/local-preview.js (1107 linhas): contratos divergentes; src/real-app.js (2521 linhas) contém guardas localPreview.
- supabase/migrations/20261020233414_initial_buscapet_schema.sql: tabelas, RLS, funções, schemas privados e storage já existem; migrations posteriores ainda precisam ser inventariadas e executadas em banco descartável.
- supabase/config.toml: configuração de desenvolvimento local com senha mínima 6, confirmação de e-mail desativada e URL 127.0.0.1:3000. Não copiar para implantação real.
- vercel.json: build:presentation. .gitignore exclui .env e arquivos sensíveis; .env.example contém placeholders de chave publicável. Não é prova de ausência de segredos no histórico.

## Matriz de compatibilidade (inspeção de código, não teste remoto)
| Domínio | Evidência / lacuna | Prioridade |
|---|---|---|
| Autenticação e perfis | Auth remoto existente; onboarding, aceitação de termos, recuperação, suspensão, remoção de conta e dados pessoais precisam homologação e paridade | P0 |
| Animais | CRUD e fotos remotos existem; carteirinha e agenda condicionadas ao localPreview | P1 |
| Ocorrências | cleanOccurrence aceita private e não inclui found_traits; versão local publica novos alertas e permite encontrado sem animal vinculado | P0 |
| Contato de encontrado | UI só libera no modo local; modelar consentimento, dados mínimos e acesso | P0 |
| Mapa | remote-store approximatePoint arredonda a 2 casas; revisar contra regra de 0,005°/900m da apresentação, privacidade e cálculo no servidor | P0 |
| Avistamentos | local cria relato + região numa operação; remoto separa operações; revisar atomicidade, aprovação e visibilidade | P0 |
| Fotos | replaceOccurrencePhoto e galeria admin no local; remoto ordena fotos por criação, possui upload e remoção separados; revisão de capa única, referências compartilhadas, compensação e privacidade | P0 |
| Favoritos, carteirinha, agenda, cartazes e correspondências | Guardas localPreview e métodos de domínio local; implementar contratos remotos e testes | P1 |
| Empresas | partner_profiles e fluxo antigo de concessão; cadastro e vitrine moderna bloqueados no modo conectado | P1 |
| Administração | RPCs de usuários, ocorrências, relatórios e denúncias existentes; validar paridade com painel apresentado e auditoria | P0 |
| Visitantes | ingress antigo depende de Worker/Turnstile; não habilitar até decidir necessidade e validar controle de abuso | P2 |

P0: segurança/integridade e bloqueios do fluxo central; P1: paridade funcional; P2: extensão. Nada nesta matriz certifica permissões remotas.

## Regras obrigatórias do domínio para a próxima etapa
- Autenticação real e autorização no banco; papéis administrativos não podem ser concedidos pelo cliente.
- Animal privado acessível ao proprietário autorizado; alerta de perda vinculado a animal próprio; alerta encontrado independente com características e contato consentido.
- Novos alertas públicos; moderação pode ocultar, sem divulgar registros privados históricos automaticamente.
- Avistamento somente de perda pública e ativa; publicar região aproximada apenas após aprovação; impedir acesso a dados sensíveis de terceiros.
- Fotos privadas por padrão; acesso público condicionado ao anúncio publicado; substituir capa preservando demais fotos; não excluir objeto ainda referenciado.
- Dados de agenda e favoritos privados; empresas exibidas somente após aprovação; decisões administrativas auditáveis.
- Não importar contas locais, senhas, seeds ou fotos acadêmicas automaticamente. Dados reais somente com autorização e base de tratamento adequada.

## Fundação e portas de qualidade
1. Base preservada e branch criada.
2. Guardar a configuração conectada em .env.local; nunca expor segredo/ service_role em VITE_*.
3. Inventariar migrations em ordem, mapear schema atual/contratos e produzir DER da Sprint 02.
4. Reexecutar check, testes Node, build:presentation e regressões do navegador na base; testar build conectado em ambiente isolado.
5. PostgreSQL local descartável: aplicar migrations do zero, testar RLS/grants/RPCs e storage com anônimo, dois tutores, empresa e administrador. Nunca executar reset contra ambiente remoto.
6. Homologação online somente após autorização e validação de isolamento. Sem alteração de produção até gate aprovado.
7. Cada sprint entrega código, critérios de aceite, testes e evidências; dados de teste não são dados de usuários.

## Critérios para encerrar Sprint 01
- Inventário integral de migrations e módulos; divergências registradas.
- Configuração de build conectado validada (sem fallback local inadvertido).
- Baseline de testes repetida com resultados registrados.
- Decisão sobre exigência acadêmica de backend próprio e ambiente de desenvolvimento.
- Plano de modelagem e migração aprovado; nenhum banco de produção alterado.
