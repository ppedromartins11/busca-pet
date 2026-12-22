# Sprint 02 — Modelagem relacional (incremento 02.1)
Base: versão acadêmica PI II, branch desenvolvimento-v2. Status: SQL candidato em validação; não implantado.
Evidência de fundação: run 47947250222 — 146 testes JS, builds e replay das 16 migrations aprovados; 432 testes pgTAP aprovados. Lint amplo falhou em seis ocorrências de funções da extensão PostGIS, sem erros de funções da aplicação no relatório. A nova CI mantém falha obrigatória para public e buscapet_private; não altera extensão instalada.

## DER lógico alvo (núcleo + incremento 02.1)
```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : possui
    PROFILES ||--o{ USER_ROLES : recebe
    PROFILES ||--o{ PETS : possui
    PROFILES ||--o| PARTNER_PROFILES : solicita
    PROFILES ||--o{ OCCURRENCES : publica
    PETS o|--o{ OCCURRENCES : vincula
    PETS ||--o{ PET_PHOTOS : possui
    PETS ||--o| PET_CARDS : possui
    PETS ||--o{ CARE_EVENTS : agenda
    PROFILES ||--o{ FAVORITES : salva
    OCCURRENCES ||--o{ FAVORITES : recebe
    OCCURRENCES ||--o{ SIGHTINGS : recebe
    OCCURRENCES ||--o{ OCCURRENCE_PARTICIPANTS : permite
    OCCURRENCES ||--o| OCCURRENCE_PUBLIC_LOCATIONS : localiza
    SIGHTINGS ||--o| SIGHTING_PUBLIC_LOCATIONS : localiza
    PARTNER_PROFILES ||--o| PARTNER_PUBLIC_LOCATIONS : localiza
    OCCURRENCES o|--o{ OCCURRENCE_PHOTOS : ilustra
    SIGHTINGS o|--o{ OCCURRENCE_PHOTOS : ilustra
    PROFILES {
        uuid id PK
    }
    PETS {
        uuid id PK
        uuid owner_id FK
    }
    PET_CARDS {
        uuid pet_id PK, FK
        date birth_date
        numeric weight_kg
        text microchip
        text vaccines
        text allergies
        text medications
        text notes
    }
    CARE_EVENTS {
        uuid id PK
        uuid pet_id FK
        text title
        text category
        date date
        text notes
        timestamptz completed_at
    }
    FAVORITES {
        uuid owner_id PK, FK
        uuid occurrence_id PK, FK
        timestamptz created_at
    }
    OCCURRENCES {
        uuid id PK
        uuid reporter_id FK
        uuid pet_id FK
        enum type
        enum visibility
        enum status
    }
```
DER parcial: os nomes em maiúsculo representam as tabelas reais em minúsculo; o schema privado de auditoria/denúncias/limites consta no inventário. A relação de occurrence_photos é exclusiva (ocorrência ou avistamento). Ainda não representa o modelo definitivo de mídia, atributos de encontrado e contato.

## Dicionário e normalização — 02.1
- pet_cards: PK pet_id, relação 1:0..1 com pets, cascade. Dados da carteirinha existente, peso numérico opcional de 0,01 a 999,99 kg, nascimento como DATE. Vacinas, alergias e medicamentos permanecem texto de resumo conforme a UI; não equivalem a histórico clínico estruturado.
- care_events: UUID PK, FK pet_id, relação 1:N, cascade; categoria validada, título e notas limitados, data tipada, completed_at nulo indica pendente. Índice (pet_id,date).
- favorites: PK composta (owner_id,occurrence_id), relação N:N, cascade nos dois vínculos; impede duplicidade; índice reverso por ocorrência.
- Não duplicamos owner_id em carteirinha e agenda: o dono é determinado por pets.owner_id. A aplicação adaptará retornos do repositório ao contrato local quando necessário. Não armazenar idade derivada de data ou boolean de conclusão redundante.
- Todos os três objetos têm RLS, grants explícitos (anon sem acesso), vínculo com proprietário ativo e trigger de manutenção. Favoritos exibem apenas ocorrências públicas e só permitem inserção para a identidade autenticada. Os dados ocultos permanecem no banco até exclusão/retorno público; a UI não os exibe.
- Os testes cobrem o primeiro incremento com dois tutores e anon, incluindo isolamento, peso inválido, categorias inválidas, duplicidade e cascade. Não são ainda prova de integração do frontend, sessão real ou concorrência.

## Execução controlada
supabase/drafts/v2_tutor_domain.sql é candidato; o CI cria a migration no runner com a CLI instalada, copia o SQL e os testes, aplica do zero em ambiente descartável e publica a migration gerada como artefato para revisão. O arquivo definitivo só deve entrar em supabase/migrations após validação e comparação. Não executar contra projeto remoto.

## Incrementos seguintes
02.2: ocorrências perdidas/encontradas, contato consentido e regras de exclusão do animal. O modo local atual desvincula ocorrências ao excluir o pet: decidir preservação de snapshot/histórico antes de impor NOT NULL; não apagar alertas históricos silenciosamente.
02.3: regras de avistamento, região aproximada e operações transacionais.
02.4: capa e objetos compartilhados, empresas/perfis pessoais, contratos de leitura e RLS.
02.5: revisão integral DER/dicionário, teste de reset, pgTAP e isolamento. Nenhuma etapa substitui a homologação posterior do frontend conectado.
