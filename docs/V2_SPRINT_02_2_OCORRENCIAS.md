# Sprint 02.2 — Ocorrências V2
Candidato SQL; não implantado. A estrutura existente é preservada enquanto os contratos novos são testados.

- occurrence_animal_details (PK/FK occurrence_id): snapshot público mínimo; perda usa dados do animal próprio no momento da publicação, encontrado usa características independentes. Excluir o pet conserva a ocorrência e o snapshot.
- buscapet_private.occurrence_contacts (PK/FK occurrence_id): WhatsApp consentido e instante do consentimento. Sem SELECT direto por cliente; RPC restrita a conta ativa. Outros usuários autenticados só consultam contato de alerta público ativo; proprietário pode consultar próprio contato. Decisão de privacidade: visitante anônimo não obtém telefone; integração de contato e mitigação de abuso ainda pendentes.
- create_occurrence_v2: transação única de alerta, detalhes e contato. Identidade derivada de auth.uid; perda requer pet próprio, encontrado não vincula pet e não recebe recompensa, publicação inicial pública, data não futura (tolerância de 1 minuto). Constraints validam atributos; erro desfaz todas as inserções.
- RLS de leitura, grants explícitos, funções privilegiadas no schema privado, manutenção e guard de atualização de registros V2.
- O endpoint legado e seus testes permanecem por compatibilidade; ainda não existe enforcement universal para todas as inserções diretas. A retirada do contrato legado e migração de dados preexistentes, edição de características/contato, revogação de consentimento, publicação de privados e integração UI são gates obrigatórios antes da produção. Não apresentar como backend completo.
- 20 casos pgTAP novos: acesso, atomicidade, propriedade, perda/encontro, contato e preservação do histórico.
- As migrations candidatas são geradas pela CLI no CI; não foram promovidas para supabase/migrations nem aplicadas remotamente.
