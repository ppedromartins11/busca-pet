# BuscaPet 2.0 — Inventário do banco e plano de compatibilização
07/12/2026. Complemento da Sprint 01. Inspeção estática da árvore 65f1fa671fa7775443f5d20815070b0bd0620f30; árvore não truncada. Nenhuma alteração em banco remoto.

## Migrações existentes (16, na ordem de aplicação)
| Arquivo em supabase/migrations/ | Responsabilidade |
|---|---|
| 20261020233414_initial_buscapet_schema.sql | Perfis, papéis, parceiros, animais, ocorrências, participantes, avistamentos, fotos, RLS e funções iniciais |
| 20261021203739_pet_photos.sql | Fotos privadas de animais, capa única e limite de fotos |
| 20261021224002_public_search_map.sql | Geografia PostGIS, localizações aproximadas e busca pública |
| 20261022103000_lock_down_pet_photos_privileges.sql | Restrição dos grants de fotos |
| 20261023003929_admin_dashboard_metrics.sql | Métricas administrativas |
| 20261023015027_admin_user_directory.sql | Diretório de usuários |
| 20261023164204_admin_account_status_audit.sql | Suspensão e auditoria |
| 20261023175326_admin_occurrence_moderation.sql | Moderação de ocorrências, fotos e auditoria |
| 20261023183210_occurrence_reports_triage.sql | Denúncias privadas e histórico |
| 20261023193840_occurrence_report_pt409_conflict.sql | Conflito na transição de denúncia |
| 20261023195139_admin_moderation_center.sql | Fila e métricas de moderação |
| 20261023200000_maintenance_gate_r4_4.sql | Bloqueio de escrita e histórico de manutenção |
| 20261023200001_guest_ingress_maintenance_status_r4_5.sql | Consulta de manutenção pelo ingress |
| 20261023213532_occurrences_read_contracts_r4_1.sql | View pública security_invoker, privilégios de coluna, RPCs do proprietário |
| 20261023214258_occurrences_policy_contract_compat_r4_1.sql | Compatibilidade de policies com restrição das colunas de ocorrência |
| 20261024150413_occurrence_public_locations_policy_contract_compat_r4_3_1.sql | Compatibilidade das policies de localização |

Preservar a sequência: migrations posteriores dependem das anteriores. Não reescrever histórico antes de verificar estado de implantação. Há 14 arquivos .test.sql em supabase/tests e testes HTTP/Storage adicionais em tests/. Inventário não equivale à execução.

## Modelo lógico existente (relação confirmada nas migrations)
- auth.users 1:0..1 profiles; profiles 1:N user_roles, pets e occurrences (reporter_id); profiles 1:0..1 partner_profiles.
- pets 1:N pet_photos e 1:N occurrences (pet_id opcional; ON DELETE SET NULL).
- occurrences 1:N sightings, occurrence_participants e occurrence_photos; fotos de avistamento usam sighting_id alternativo, com CHECK de exclusividade.
- occurrences 1:0..1 occurrence_public_locations; sightings 1:0..1 sighting_public_locations e sighting_locations; partner_profiles 1:0..1 partner_public_locations.
- occurrence_reports e occurrence_report_history no schema privado; admin_audit, controles de guest ingress e manutenção também privados.
- public_occurrences é uma view, não uma tabela; exposição limitada a campos explicitamente selecionados, sem reporter_id ou pet_id.

## Correções a preparar para Sprint 02
| Achado confirmado | Mudança proposta | Aceite |
|---|---|---|
| occurrences.pet_id aceita NULL inclusive lost; FK ON DELETE SET NULL | Definir política de exclusão de animal vinculado e restrição de perda com animal próprio; preservar histórico sem quebrar FK | Testar lost sem pet, pet alheio, exclusão e found independente |
| Contrato remoto não contém found_traits, contato consentido ou identificação do encontrado | Modelar atributos do encontrado e contato em campos/tabela apropriada; não publicar dados privados por SELECT amplo | Found sem pet, campos mínimos, contato somente consentido e alerta ativo |
| Política can_report_sighting permite active e public/proprietário/participante, sem filtro type lost | Restringir relato à perda ativa pública; coordenar RPC de criação e região | Rejeitar found, encerrado e oculto; impedir gravação parcial |
| CHECK de região usa duas casas decimais, frontend local usa grade 0,005° | Escolher regra única, preservar privacidade e validar coordenadas no banco; migrar sem expor ponto exato | Teste de fronteiras, consentimento, mapa e revisão de avistamento |
| occurrence_photos.storage_path é UNIQUE; não há is_cover na tabela inicial | Modelar capa única e referência compartilhada com estratégia de ciclo de vida de objeto, sem apagar arquivos ainda vinculados | Substituição concorrente e leitura no feed/detalhe/cartaz |
| public_occurrences limita campos por view/grants | Estender apenas projeção pública necessária; preservar identificadores e contato restrito | Testes anon/authenticated e isolamento entre usuários |
| partner_profiles antigo, UI empresarial local | Aproveitar identidade e aprovação; mapear catálogo/perfil e localização comercial | Só empresa aprovada aparece publicamente |
| Sem tabelas de favoritos, carteirinha e agenda no inventário | Modelar relações por usuário/animal, sem duplicar perfil | Isolamento e unicidade de favoritos; CRUD de cuidados |
| Auth e admin históricos | Verificar grants e RPCs, suspensão, concessão de papéis, remoção da própria conta | Duas identidades e administrador; não permitir escalada |
| db.seed habilitado, seed.sql ausente na árvore | Desabilitar seed padrão para ambiente vazio | Reset local reproduzível, sem dados acadêmicos |

## Dependências e estratégia
src/main.js registra módulos em ordem; src/events.js escolhe BPRealApp quando Supabase ou preview moderno está configurado, ou BPApp no dev legado. Não remover globais ou guardas localPreview em lote. Criar contratos de repositório por domínio à medida que cada sprint migra a funcionalidade. Manter UI aprovada e testes locais como referência comportamental. Os módulos pet-matching, pet-poster e public-region são candidatos a reaproveitamento puro; não confundir lógica de apresentação com autorização no servidor.

## Portas de qualidade
CI proposta para desenvolvimento-v2: npm ci, check, npm test, builds presentation e connected com chave fictícia exclusivamente estrutural; replay local das migrations, pgTAP e lint. Homologação visual e E2E conectado com duas contas são gates distintos. Nunca usar supabase link, db push ou reset remoto no CI de fundação. A aprovação da Sprint 01 depende das evidências de execução, não apenas da existência dos testes.
