/* Termos e privacidade do modo conectado. O modo de apresentação usa os próprios textos. */
// Dados públicos: aparecem no site e neste repositório.
export const operator = { name: "Pedro Paulo Martins de Avila", contact: "ppedro.dev@hotmail.com" };
export const legalVersion = "22/12/2026";

export function connectedLegal(route, { name, contact } = operator) {
  if (route === "termos") return {
    title: "Termos de Uso",
    intro: "Regras para usar o BuscaPet.",
    sections: [
      ["O que é o BuscaPet", [
        "O BuscaPet ajuda a divulgar animais perdidos ou encontrados e a reunir avistamentos. É um projeto acadêmico, gratuito, sem garantia de reencontro nem de funcionamento contínuo.",
        `Responsável: ${name}. Contato: ${contact}.`,
        "Não use o BuscaPet em situações de emergência. Procure os serviços públicos ou veterinários da sua região.",
      ]],
      ["Sua conta", [
        "Informe dados verdadeiros, use um e-mail seu e mantenha a senha em segredo.",
        "Se você tem menos de 18 anos, use o BuscaPet com a autorização e o acompanhamento do seu responsável legal.",
      ]],
      ["O que você publica", [
        "Publique apenas informações de boa-fé e fotos que você pode divulgar. Você responde pelo que publica.",
        "Não exponha dados de outras pessoas, endereços residenciais ou documentos.",
        "São proibidos golpes, extorsão, ameaças, discriminação, maus-tratos, venda de animais, spam e denúncias falsas.",
        "Um alerta não comprova a propriedade ou a guarda de um animal.",
      ]],
      ["Contatos e recompensas", [
        "A recompensa é informada pelo autor do alerta. O BuscaPet não recebe, transfere nem garante valores.",
        "Desconfie de pedidos de pagamento antecipado. Confirme a identidade do animal e combine encontros em local público.",
      ]],
      ["Moderação", [
        "Contas autenticadas podem denunciar alertas. A moderação pode ocultar publicações e suspender contas que descumpram estes termos, com registro do motivo.",
        `Para pedir a revisão de uma decisão, escreva para ${contact}.`,
      ]],
      ["Encerramento e mudanças", [
        "Você pode excluir sua conta em Minha conta. Contas de moderação precisam ter essa permissão removida antes.",
        "Mudanças nestes termos serão publicadas nesta página, com nova data. Nada aqui reduz direitos garantidos por lei.",
      ]],
    ],
  };
  if (route === "privacidade") return {
    title: "Privacidade",
    intro: "Quais dados o BuscaPet usa, quem pode vê-los e como removê-los.",
    sections: [
      ["Quem responde pelos seus dados", [
        `Responsável: ${name}. Para dúvidas ou pedidos sobre seus dados: ${contact}.`,
      ]],
      ["Dados que usamos", [
        "Conta: nome, e-mail, senha (guardada de forma cifrada pelo serviço de autenticação) e data do aceite dos termos.",
        "Perfil: telefone e preferência de contato, se você informar.",
        "Animais: características, fotos, carteirinha e agenda de cuidados.",
        "Alertas, avistamentos, favoritos e denúncias que você registrar.",
        "Registros técnicos de acesso, como endereço IP e navegador, mantidos pelos serviços de hospedagem.",
      ]],
      ["Para que usamos", [
        "Para manter sua conta, divulgar os alertas que você publica, encaminhar avistamentos, moderar abusos e proteger o serviço. Não vendemos dados nem exibimos publicidade.",
      ]],
      ["Quem pode ver", [
        "Qualquer pessoa: alertas publicados, com fotos, características, descrição, cidade, referência, recompensa e região aproximada. Evite escrever dados pessoais na descrição.",
        "Contas autenticadas: o WhatsApp de um alerta ativo, somente enquanto você autorizar.",
        "Responsável pelo alerta: os avistamentos enviados para ele.",
        "Moderação: nome e e-mail das contas, alertas e denúncias, para analisar abusos.",
        "Somente você: perfil, carteirinha, agenda, favoritos e animais que não estão em um alerta.",
      ]],
      ["Serviços que participam", [
        "Supabase: contas, banco de dados e fotos. Vercel: hospedagem do site. Brevo: envio de e-mails da conta.",
        "OpenStreetMap: imagens do mapa e, se você tocar em Encontrar perto de mim, busca de serviços perto da sua localização, que o BuscaPet não armazena.",
        "VLibras: tradução em Libras, carregada somente se você ativar.",
        "Esses serviços podem tratar dados fora do Brasil, conforme as próprias políticas.",
      ]],
      ["No seu navegador", [
        "Guardamos a sessão e suas preferências de acessibilidade. Não usamos cookies de publicidade.",
      ]],
      ["Por quanto tempo", [
        "Mantemos os dados enquanto sua conta existir.",
        "Ao excluir a conta, removemos seu acesso, perfil, animais, alertas, avistamentos e favoritos. As fotos deixam de ser exibidas, mas os arquivos podem permanecer em armazenamento privado até a limpeza manual.",
        "Denúncias que você fez sobre alertas de outras pessoas e registros das decisões da moderação podem permanecer sem seu nome ou e-mail.",
      ]],
      ["Seus direitos", [
        "Pela LGPD, você pode pedir acesso, correção, cópia ou exclusão dos seus dados e revogar autorizações. Parte disso está em Minha conta; para o restante, use o contato acima.",
        "Se não ficar satisfeito com a resposta, você pode procurar a Autoridade Nacional de Proteção de Dados (ANPD).",
      ]],
    ],
  };
  return null;
}

export function legalMarkup(doc, esc, level = 2) {
  return `<div class="legal">${doc.sections.map(([heading, items]) =>
    `<h${level}>${esc(heading)}</h${level}><ul>${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`).join("")}<p>Versão de ${legalVersion}.</p></div>`;
}
