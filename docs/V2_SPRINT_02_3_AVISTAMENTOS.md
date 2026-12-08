# Sprint 02.3 — Avistamentos e mapa
Candidato SQL. Base validada: run 47948709441, 476 testes pgTAP, builds e lint da aplicação aprovados.
- create_sighting_v2: autenticação ativa, perda pública ativa, data válida, consentimento explícito quando há região; lock da ocorrência e transação única de relato + região.
- review_sighting_v2: proprietário ativo, perda pública ativa; revisão e autorização na mesma transação; rejeitado não publica; erro por região ausente desfaz a revisão.
- save_occurrence_region_v2: proprietário ativo, região de perda pública ativa, consentimento, upsert.
- Grade de 0,005 grau e raio de 900 m calculados no banco; valores de 0,01 grau históricos continuam válidos. A coordenada precisa não é persistida pelas novas RPCs. Coordenadas ainda podem transitar na requisição: frontend deve enviar região já aproximada.
- A busca pública existente só mostra avistamento revisado e aprovado em ocorrência perdida pública. Mantém histórico de ocorrências encerradas conforme contrato anterior.
- 23 testes pgTAP novos. Não altera interface nem banco remoto.
- Limites obrigatórios antes de produção: contratos antigos e ingestão de visitante continuam disponíveis por compatibilidade; retirar/restringir entradas legadas, inclusive coordenadas exatas, adaptar revisão/revogação após encerramento e leitura pública sanitizada conforme UI, e homologar concorrência real e suspensão. O mapa remoto antigo não publica regiões de animais encontrados; alinhar em etapa posterior se requerido pela UI.
