# Conexão do WhatsApp Business no Lava Jato

A tela **WhatsApp → Conectar WhatsApp Business** usa o Embedded Signup v5 oficial da Meta. A janela da Meta controla a etapa de verificação. A documentação atual descreve um código digitado no WhatsApp Business; se aparecer QR, ele também é gerado pela Meta, não pelo Lava Jato. A sessão do WhatsApp Business continua no aparelho. Não usa sessão do WhatsApp Web, conexão de barbearia, Coolify ou Evolution.

## Configuração antes de habilitar
- App Meta elegível como Tech Provider ou parceiro, publicado/aprovado com permissões de gerenciamento e mensagens do WhatsApp. Em Facebook Login for Business configure Embedded Signup v5 com WhatsApp/Coexistence, domínio oficial HTTPS e webhook do mesmo app.
- Cadastre a confirmação do webhook **/api/webhooks/whatsapp**, inscreva o campo **messages** e revise os tópicos de Coexistence listados na documentação da Meta no painel da Meta e verifique o domínio e os requisitos de conta/pagamento diretamente na Meta.
- Configure apenas no cofre do projeto: `WHATSAPP_PROVIDER=meta`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_TOKEN_ENCRYPTION_KEY`, `META_EMBEDDED_SIGNUP_APP_ID` e `META_EMBEDDED_SIGNUP_CONFIG_ID`. Nenhum token deve ir para o GitHub. Use uma origem HTTPS registrada no app para teste. Abaixo do botão existe o modo manual, que não depende da Meta.
- Depois de autorizado, confirme na tela o número conectado. A aplicação valida o vínculo número/conta e coexistência, inscreve o webhook, e só então salva o token cifrado. Ela não importa histórico de conversas, não registra a conta para uma migração e não envia mensagens automaticamente ao conectar.
- Confirme primeiro em uma conta de teste/piloto. Validar entrega real e configurar modelos aprovados com clientes que autorizaram mensagens continua necessário para ligar automações. O webhook atual trata status e opt-outs, não transforma texto de conversa em agendamento: confirme os pedidos recebidos pelo link na Agenda.
- Desconectar no Lava Jato limpa o token local, cancela a fila e desliga automações. Para revogar o acesso da integração no provedor, faça também a remoção da conexão na Meta.

Referências: [Meta: Coexistence](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users) · [Meta: Embedded Signup](https://www.postman.com/meta/whatsapp-business-platform/documentation/du6gzjv/embedded-signup).
