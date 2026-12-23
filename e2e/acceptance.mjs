/**
 * Teste ponta a ponta pela interface (celular), contra um app rodando com
 * WHATSAPP_PROVIDER=simulator e SUPER_ADMIN_REQUIRE_MFA=false.
 *
 * Uso: BASE_URL=http://localhost:3000 ADMIN_EMAIL=... ADMIN_PASSWORD=... node e2e/acceptance.mjs
 * Requer Playwright/Chromium instalados. Gera capturas em e2e/screens/.
 */
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "root@plataforma.exemplo";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "senha-super-admin-1";
const SHOTS = process.env.SHOTS_DIR ?? "e2e/screens";
const run = Date.now().toString(36);
mkdirSync(SHOTS, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error("FALHOU: " + msg);
  console.log("✓", msg);
}

const browser = await chromium.launch();
try {
  // ---------------- Super Admin (desktop) ----------------
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const admin = await adminCtx.newPage();
  await admin.goto(`${BASE}/admin/entrar`);
  await admin.getByLabel("E-mail").fill(ADMIN_EMAIL);
  await admin.getByLabel("Senha").fill(ADMIN_PASSWORD);
  await admin.getByRole("button", { name: "Entrar no painel" }).click();
  await admin.waitForURL(`${BASE}/admin`);
  assert(true, "Super Admin entrou no painel");

  async function createCompany(name, slug, owner) {
    await admin.goto(`${BASE}/admin/empresas/nova`);
    await admin.getByLabel("Nome do lava-jato").fill(name);
    await admin.getByLabel("Slug (identificador)").fill(slug);
    await admin.getByRole("button", { name: "Cadastrar" }).click();
    await admin.waitForURL(/\/admin\/empresas\/[0-9a-f-]{36}$/);
    await admin.getByLabel("E-mail do dono").fill(owner);
    await admin.getByRole("button", { name: "Gerar convite" }).click();
    const link = await admin.locator("p.font-mono").first().textContent();
    assert(link?.includes("/convite/"), `convite gerado para ${name}`);
    return link.trim();
  }
  const inviteA = await createCompany(`Lava A ${run}`, `lava-a-${run}`, `dono-a-${run}@teste.exemplo`);
  await admin.screenshot({ path: `${SHOTS}/01-admin-empresa.png` });
  await createCompany(`Lava B ${run}`, `lava-b-${run}`, `dono-b-${run}@teste.exemplo`);

  // ---------------- Dono da A (celular) ----------------
  const ownerCtx = await browser.newContext({ ...devices["iPhone 13"] });
  const p = await ownerCtx.newPage();
  await p.goto(inviteA);
  await p.getByLabel("Seu nome").fill("Dono A");
  await p.getByLabel("Crie uma senha").fill("senha-dono-a-123");
  await p.getByLabel("Repita a senha").fill("senha-dono-a-123");
  await p.getByRole("button", { name: "Criar meu acesso" }).click();
  await p.waitForURL(`${BASE}/app/hoje`);
  await p.screenshot({ path: `${SHOTS}/02-hoje-vazio.png` });
  assert(await p.getByText("Nenhum carro na fila agora.").isVisible(), "dono ativou convite e vê Hoje vazio");

  // convite é de uso único
  const again = await (await browser.newContext()).newPage();
  await again.goto(inviteA);
  assert(await again.getByText("Este convite já foi usado.").isVisible(), "convite não pode ser reutilizado");

  // Serviço
  await p.goto(`${BASE}/app/servicos`);
  await p.getByLabel("Nome").last().fill("Lavagem completa");
  await p.locator("#new-dur").fill("60");
  await p.locator("#new-priceSmall").fill("40,00");
  await p.locator("#new-priceMedium").fill("50,00");
  await p.locator("#new-priceLarge").fill("70,00");
  await p.getByRole("button", { name: "Adicionar serviço" }).click();
  await p.getByText("Serviço criado.").waitFor();
  assert(true, "serviço cadastrado");

  // WhatsApp automático (simulador)
  await p.goto(`${BASE}/app/whatsapp`);
  await p.getByLabel("Phone Number ID").fill(`77${Date.now()}`.slice(0, 15));
  await p.getByLabel("ID da conta comercial (WABA)").fill("123456789");
  await p.getByLabel("Token de acesso").fill("SIMULADO-token-e2e-123");
  await p.getByRole("button", { name: "Salvar credenciais" }).click();
  await p.getByText("Credenciais salvas com segurança").waitFor();
  await p.getByRole("button", { name: "Validar conexão" }).click();
  await p.getByText("Conectado", { exact: true }).waitFor();
  assert(true, "integração simulada validada");
  const readyCard = p.locator("form", { has: p.getByRole("heading", { name: "Carro pronto" }) });
  await readyCard.getByLabel("Template aprovado pela Meta").selectOption("lavajato_carro_pronto|pt_BR");
  const selects = readyCard.locator('select[name="param"]');
  await selects.nth(0).selectOption("cliente");
  await selects.nth(1).selectOption("veiculo");
  await selects.nth(2).selectOption("lava_jato");
  await readyCard.getByLabel("Enviar automaticamente").check();
  await readyCard.getByRole("button", { name: "Salvar automação" }).click();
  const readyCard2 = readyCard;
  await readyCard2.getByText("Ligada").waitFor();
  assert(true, "automação 'carro pronto' ligada com template aprovado");

  // Novo atendimento: cliente novo + agendamento hoje
  await p.goto(`${BASE}/app/hoje`);
  await p.getByRole("link", { name: "+ Novo atendimento" }).first().click();
  await p.getByLabel("Nome", { exact: true }).fill("Maria Teste");
  await p.getByLabel("WhatsApp", { exact: true }).fill("(11) 98765-4321");
  await p.getByLabel("Modelo do veículo").fill("Onix");
  await p.getByLabel("Placa (opcional)").fill("ABC1D23");
  await p.getByLabel(/autorizou receber mensagens/).check();
  await p.getByRole("button", { name: "Continuar" }).click();
  await p.waitForURL(/cliente=/);
  await p.getByText("Lavagem completa").click();
  await p.getByText("Agendar horário").click();
  const firstSlot = p.locator('[role="radio"]').first();
  const hasSlot = await firstSlot.waitFor({ timeout: 5000 }).then(() => true, () => false);
  if (hasSlot) {
    await firstSlot.click();
    await p.screenshot({ path: `${SHOTS}/03-novo-atendimento.png` });
    await p.getByRole("button", { name: "Agendar" }).click();
  } else {
    await p.getByText("Chegou agora").click();
    await p.getByRole("button", { name: "Registrar chegada" }).click();
  }
  await p.waitForURL(/\/app\/atendimentos\/[0-9a-f-]{36}/);
  const apptUrl = p.url().split("?")[0];
  assert(await p.getByText("R$ 50,00").first().isVisible(), "preço do porte médio guardado (R$ 50,00)");

  // Fluxo: Chegou → Em lavagem → Pronto
  for (const label of ["Registrar chegada", "Iniciar lavagem", "Marcar como pronto"]) {
    const btn = p.getByRole("button", { name: label });
    if (await btn.count()) {
      await btn.click();
      await p.waitForTimeout(600);
    }
  }
  await p.getByRole("link", { name: "Avisar cliente" }).waitFor();
  await p.screenshot({ path: `${SHOTS}/04-pronto.png`, fullPage: true });
  assert(await p.getByText("Pronto", { exact: true }).first().isVisible(), "atendimento chegou a Pronto");

  // Abrir WhatsApp: o redirecionamento leva ao wa.me com o texto correto
  const href = await p.getByRole("link", { name: "Avisar cliente" }).getAttribute("href");
  const res = await p.request.get(`${BASE}${href}`, { maxRedirects: 0 });
  const loc = res.headers()["location"];
  assert(res.status() === 302 && loc.startsWith("https://wa.me/5511987654321?text="), "link wa.me com telefone em E.164");
  const text = decodeURIComponent(loc.split("text=")[1]);
  assert(text === `Oi, Maria! Seu Onix (ABC1D23) está pronto para retirada no Lava A ${run}. 🚗✨`, `texto: "${text}"`);

  // Processa a fila (simulador) e confere o histórico
  execSync("npm run -s worker -- --once", { stdio: "inherit" });
  await p.reload();
  await p.getByText("Enviada", { exact: true }).waitFor();
  assert(true, "mensagem automática aceita (simulador)");
  await p.getByRole("button", { name: "Simular entregue" }).click();
  await p.getByText("Entregue", { exact: true }).first().waitFor();
  assert(true, "status de entrega atualizado via webhook simulado");

  // Entrega e Pix
  await p.getByRole("button", { name: "Entregar" }).click();
  await p.getByText("Entregue, mas ainda não pago totalmente.").waitFor();
  assert(true, "entregue ≠ pago");
  await p.getByLabel("Valor recebido (R$)").fill("50,00");
  await p.getByText("Pix", { exact: true }).click();
  await p.getByRole("button", { name: "Registrar pagamento" }).click();
  await p.getByText("✓ Pago integralmente").waitFor();
  assert(true, "Pix registrado e atendimento quitado");
  await p.screenshot({ path: `${SHOTS}/05-pago.png`, fullPage: true });

  await p.goto(`${BASE}/app/caixa`);
  await p.screenshot({ path: `${SHOTS}/06-caixa.png`, fullPage: true });
  const saldo = (await p.getByTestId("saldo-caixa").textContent()).replace(/\s/g, " ");
  const pix = (await p.getByTestId("caixa-pix").textContent()).replace(/\s/g, " ");
  assert(saldo.includes("R$ 50,00") && pix.includes("R$ 50,00"), `caixa do dia bate com o recebido (saldo ${saldo}, ${pix})`);

  // Acesso cruzado pela URL: dono da B não abre atendimento da A
  await admin.goto(`${BASE}/admin`);
  await admin.getByRole("link", { name: `Lava B ${run}` }).click();
  await admin.getByRole("button", { name: "Reenviar (novo link)" }).first().click();
  const inviteB = (await admin.locator("p.font-mono").first().textContent()).trim();
  const bCtx = await browser.newContext({ ...devices["iPhone 13"] });
  const b = await bCtx.newPage();
  await b.goto(inviteB);
  await b.getByLabel("Seu nome").fill("Dono B");
  await b.getByLabel("Crie uma senha").fill("senha-dono-b-123");
  await b.getByLabel("Repita a senha").fill("senha-dono-b-123");
  await b.getByRole("button", { name: "Criar meu acesso" }).click();
  await b.waitForURL(`${BASE}/app/hoje`);
  const cross = await b.goto(apptUrl);
  console.log("status cruzado:", cross.status(), await b.locator("h1").first().textContent());
  await b.screenshot({ path: `${SHOTS}/08-acesso-cruzado.png` });
  assert(cross.status() === 404 || (await b.getByText("Página não encontrada").isVisible()), "dono da B não vê o atendimento da A (página não encontrada)");
  const crossWa = await b.request.get(`${apptUrl}/whatsapp?evento=ready`, { maxRedirects: 0 });
  assert(crossWa.status() === 404, "dono da B não gera link de WhatsApp de cliente da A");

  // Suspensão
  await admin.goto(`${BASE}/admin`);
  await admin.getByRole("link", { name: `Lava A ${run}` }).click();
  admin.once("dialog", (d) => d.accept());
  await admin.getByLabel("Motivo").fill("Teste E2E");
  await admin.getByRole("button", { name: "Suspender" }).click();
  await admin.getByText("Empresa suspensa.").waitFor();
  await p.goto(`${BASE}/app/hoje`);
  await p.waitForURL(/sem-acesso/);
  assert(await p.getByText("Lava-jato suspenso").isVisible(), "equipe da empresa suspensa é bloqueada");
  await p.screenshot({ path: `${SHOTS}/07-suspenso.png` });
  await admin.getByRole("button", { name: "Reativar" }).click();
  await admin.getByText("Empresa reativada.").waitFor();
  await p.goto(`${BASE}/app/hoje`);
  assert(p.url().endsWith("/app/hoje"), "reativação devolve o acesso");

  console.log("\nE2E concluído com sucesso.");
} finally {
  await browser.close();
}
