# Sprint 02.5 — Hardening de contratos
Base consolidada: 042bc79, run 48124689694 aprovado.
- Bloqueia INSERT direto de ocorrências e avistamentos por clientes e UPDATE de pet_id. Criação deve usar RPC V2, com identidade e regras de negócio no servidor.
- Revoga escrita direta de regiões de avistamento e execução das RPCs antigas de revisão e coordenada exata. Leitura histórica de coordenadas continua sob autorização existente; dados históricos não são apagados.
- Ingress de convidado continua server-only com nonce e quota, passa a aceitar apenas texto em alerta perdido público ativo e rejeita coordenadas; o cliente/worker antigo ainda precisa adaptação antes de habilitar esse fluxo.
- Política restritiva impede qualquer exclusão física pelo cliente no bucket pet-media, evitando remoções concorrentes e compartilhadas. Não modifica a tabela storage nem apaga objetos. Limpeza de órfãos requer mecanismo servidor/API Storage e teste de concorrência.
- Testes legados de inserção atualizados para RPC V2 e casos de negação. 14 casos de hardening adicionais. Os testes de criação V2 verificam as regras sem remover fixtures históricas.
- Ainda falta a integração frontend, edição completa de ocorrência/consentimento, compatibilidade de mapa, limpeza segura, testes HTTP/Storage e auditoria restante. A nova proteção deliberadamente torna clientes remotos legados incompatíveis com operações removidas. Não publicar nem usar banco remoto até integração e homologação. Migration candidata será gerada pela CLI no CI; promover somente após aprovação.
