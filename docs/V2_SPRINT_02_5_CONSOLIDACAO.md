# Sprint 02.5 — Consolidação e gates da V2
08/12/2026. Base: e010950b0b5af07ea40aa3af20d3d9b243daefd3.
Run 48110288371: 526 testes pgTAP, 18 arquivos de teste, 146 testes JS, builds e lint dos schemas public/buscapet_private aprovados.
As quatro migrations geradas pela CLI no run acima entram no histórico definitivo, com os timestamps observados nos logs e exatamente os mesmos blobs dos candidatos:
- 20261208164742_v2_tutor_domain.sql
- 20261208164744_v2_occurrence_domain.sql
- 20261208164746_v2_sighting_domain.sql
- 20261208164748_v2_media_business_profile.sql
Os quatro testes correspondentes passam a residir em supabase/tests. Não há cópia duplicada nem geração de migrations em cada execução. O workflow deve validar o histórico versionado sem seed em PostgreSQL descartável. A validação da consolidação depende do novo CI.

## DER lógico atualizado
```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : possui
    PROFILES ||--o{ USER_ROLES : recebe
    PROFILES ||--o| PERSONAL_PROFILES : complementa
    PROFILES ||--o| PARTNER_PROFILES : solicita
    PARTNER_PROFILES ||--o| BUSINESS_DETAILS : complementa
    PARTNER_PROFILES ||--o| PARTNER_PUBLIC_LOCATIONS : localiza
    PROFILES ||--o{ PETS : possui
    PROFILES ||--o{ OCCURRENCES : publica
    PETS o|--o{ OCCURRENCES : vincula
    PETS ||--o{ PET_PHOTOS : possui
    PETS ||--o| PET_CARDS : possui
    PETS ||--o{ CARE_EVENTS : agenda
    PROFILES ||--o{ FAVORITES : salva
    OCCURRENCES ||--o{ FAVORITES : recebe
    OCCURRENCES ||--o| OCCURRENCE_ANIMAL_DETAILS : descreve
    OCCURRENCES ||--o| OCCURRENCE_CONTACTS : autoriza
    OCCURRENCES ||--o{ SIGHTINGS : recebe
    OCCURRENCES ||--o{ OCCURRENCE_PARTICIPANTS : possui
    OCCURRENCES ||--o| OCCURRENCE_PUBLIC_LOCATIONS : localiza
    SIGHTINGS ||--o| SIGHTING_PUBLIC_LOCATIONS : localiza
    SIGHTINGS ||--o| SIGHTING_LOCATIONS : legado
    OCCURRENCES o|--o{ OCCURRENCE_PHOTOS : ilustra
    SIGHTINGS o|--o{ OCCURRENCE_PHOTOS : ilustra
```
Modelo lógico do histórico consolidado: contatos e business_details ficam no schema privado; detalhes do animal são opcionais para registros legados. Fotos têm XOR de FK entre ocorrência e avistamento. Entidades privadas de auditoria, denúncias e manutenção constam no inventário inicial. Foto de perfil não implementada. Vacinas e medicamentos são resumos textuais, não prontuário clínico.

## Gates de entrega
- Antes de ligar a aplicação ao banco remoto, completar retirada ou restrição das operações legadas de escrita de ocorrências e avistamentos; hoje as RPCs V2 são opcionais, não enforcement universal.
- Bloquear exclusão física de arquivos ainda referenciados; validar concorrência e compensação por upload órfão. Storage e PostgreSQL não compartilham uma transação.
- Completar CRUD remoto e paridade de campos/contratos, consentimento e revogação, privacidade de localização, vitrine empresarial anônima e mapa de encontrados, moderação e remoção de conta.
- Rodar testes reais de autenticação e HTTP/Storage com pelo menos duas contas, aprovação empresarial e staff; validar RLS no modo conectado, e regressão visual.
- Não aplicar migrations remotamente, não habilitar produção e não certificar backend completo enquanto os gates estiverem abertos.
