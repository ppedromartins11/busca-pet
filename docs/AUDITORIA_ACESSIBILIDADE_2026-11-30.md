# Auditoria de acessibilidade e responsividade — 30/11/2026

## Escopo

BuscaPet pessoal, branch de apresentação, build estático Vite. Persistência local mantida. Nenhuma mudança no repositório do grupo ou no backend.

## Implementação

- VLibras oficial v7, carregado assíncronamente pela URL recomendada pelo fornecedor. O widget inicializa sozinho, à direita, sem abertura automática do tradutor; a aplicação não chama o construtor novamente. O botão permanece entre rotas da SPA. Se o serviço não carregar, há um link alternativo para informações oficiais e opção de tentar novamente no painel.
- Preferências independentes de tema, ampliação de texto (90–135%), contraste, links, foco e redução de animações. O formulário de acessibilidade não é reconstruído a cada ajuste, preservando o foco. Preferências antigas são normalizadas; a antiga preferência que escondia o VLibras não impede a exibição.
- Atalho para conteúdo mantém a rota atual, foca o título e não dispara a navegação por hash. Landmarks e foco de fechamento do diálogo revisados.
- Menu desktop flexível, navegação administrativa/comercial organizada em duas linhas em notebooks, largura máxima controlada em monitores grandes, espaço lateral para VLibras, formulários e componentes com limites de largura. Não foi feita uma mudança de identidade visual.
- A privacidade informa que VLibras é um serviço externo.

## Testes

A primeira execução ampliada constatou 12 resoluções aprovadas nos fluxos funcionais, mas falhou ao iniciar o segundo script de teste por incompatibilidade de executável Chromium. A configuração foi corrigida. Na revisão intermediária [46424522799](https://github.com/ppedromartins11/busca-pet/actions/runs/46424522799), houve 127 testes de regressão aprovados, 12 tamanhos de tela (320, 360, 390, 430, 768, 1024, 1280, 1366, 1440, 1920, 2560 e 3440 px), e testes adicionais de acessibilidade em oito larguras, incluindo 1200 px. As jornadas de tutor, administração e empresa, favoritos e conta também foram aprovadas. O botão oficial foi observado com 40 × 40 px dentro da viewport de 390 px; o mock permite verificar abertura e fechamento sem depender do fornecedor. Axe-core 4.10.3 não encontrou violações nas regras selecionadas nas dez combinações de tela/tema auditadas. Uma nova execução é obrigatória após os ajustes finais.

As capturas são artefatos temporários dos workflows de homologação. A evidência final é o resultado dos checks do Pull Request #12 e o commit associado à publicação.

## Limitações

Não é uma certificação WCAG, e não houve avaliação humana da qualidade da tradução em Libras, teste de leitor de tela real, dispositivo físico com Safari, todos os idiomas ou todos os estados possíveis. Os testes de contraste e semântica se limitam às regras e páginas verificadas. O funcionamento da tradução depende do fornecedor externo e da conexão. Mapas e geocodificação externos são isolados durante os testes determinísticos.

## Referência oficial

https://vlibras.gov.br/doc/widget/installation/webpageintegration.html
