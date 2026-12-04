// ClickUp 17tn9ea5f1t: o shell (ihelp-root) chama reactInitNPSWidget uma vez por carga e o widget buscava
// nps_campaigns três vezes: o constructor do widget temporário, a verificação explícita e o constructor do
// widget final. Roda com: NODE_PATH=<node_modules com jsdom> node --test tests/
const { test } = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const WIDGET = process.env.WIDGET_REVISION
  ? execFileSync('git', ['show', `${process.env.WIDGET_REVISION}:src/widgets/nps-widget.js`], { encoding: 'utf8' })
  : fs.readFileSync(path.join(__dirname, '../src/widgets/nps-widget.js'), 'utf8');

const CONFIG = {
  apiUrl: 'https://exemplo.supabase.co/rest/v1/nps_feedback',
  apiKey: 'chave-teste',
  userId: 1,
  email: 'usuario@example.invalid',
  businessId: 1,
};

test('reactInitNPSWidget com autoOpen busca nps_campaigns uma vez só', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://app.example.invalid/' });
  const { window } = dom;
  const calls = [];
  window.fetch = async (url) => {
    calls.push(String(url));
    const body = String(url).includes('nps_campaigns') ? [{ id: 7, is_active: true }] : [];
    return { ok: true, status: 200, json: async () => body };
  };
  window.console = { log() {}, warn() {}, error() {}, info() {} };
  // O shell chama o widget 7 s depois do boot, com o documento carregado.
  if (window.document.readyState !== 'complete')
    await new Promise((resolve) => window.addEventListener('load', resolve));
  window.eval(WIDGET);

  const widget = await window.reactInitNPSWidget({ ...CONFIG, autoOpen: true });
  await new Promise((resolve) => setTimeout(resolve, 3200));

  const campanhas = calls.filter((url) => url.includes('nps_campaigns'));
  assert.strictEqual(campanhas.length, 1, `nps_campaigns buscado ${campanhas.length} vezes: ${campanhas.join(' | ')}`);
  assert.strictEqual(widget.targetElement.style.display, 'block', 'widget deve estar visível após autoOpen');
  window.close();
});

test('resposta 503 de nps_campaigns permite nova tentativa e recupera sem reload', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://app.example.invalid/' });
  const { window } = dom;
  let campaignCalls = 0;
  let serviceHealthy = false;
  window.fetch = async (url) => {
    if (String(url).includes('nps_campaigns')) {
      campaignCalls += 1;
      if (!serviceHealthy)
        return { ok: false, status: 503, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => [{ id: 7, is_active: true }] };
    }
    return { ok: true, status: 200, json: async () => [] };
  };
  window.console = { log() {}, warn() {}, error() {}, info() {} };
  if (window.document.readyState !== 'complete')
    await new Promise((resolve) => window.addEventListener('load', resolve));
  window.eval(WIDGET);

  const skipped = await window.reactInitNPSWidget({ ...CONFIG, autoOpen: false });
  assert.strictEqual(skipped.state.shouldSkip, true, '503 deve pular a primeira inicialização');
  await new Promise((resolve) => setTimeout(resolve, 50));
  const callsAfterFailedInitialization = campaignCalls;
  serviceHealthy = true;

  const recovered = await window.reactInitNPSWidget({ ...CONFIG, autoOpen: false });
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert.strictEqual(
    campaignCalls,
    callsAfterFailedInitialization + 1,
    'a segunda inicialização deve refazer o GET somente depois que o serviço recuperar',
  );
  assert.strictEqual(recovered.state.shouldSkip, false, 'a resposta 200 deve recuperar o widget sem reload');
  window.close();
});

test('busca automática não compartilha cache com outro contexto de campanha', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://app.example.invalid/' });
  const { window } = dom;
  let tenantCalls = 0;
  let resolveExplicitCampaign;
  window.fetch = async (url) => {
    const value = String(url);
    if (value.includes('tenant=A')) {
      tenantCalls += 1;
      return { ok: true, status: 200, json: async () => [{ id: 7, is_active: true }] };
    }
    if (value.includes('nps_campaigns') && value.includes('id=eq.7')) {
      return new Promise((resolve) => {
        resolveExplicitCampaign = () => resolve({ ok: false, status: 503, json: async () => ({}) });
      });
    }
    return { ok: true, status: 200, json: async () => [] };
  };
  window.console = { log() {}, warn() {}, error() {}, info() {} };
  if (window.document.readyState !== 'complete')
    await new Promise((resolve) => window.addEventListener('load', resolve));
  window.eval(WIDGET);

  const explicitInitialization = window.reactInitNPSWidget({ ...CONFIG, campaignId: 7, autoOpen: false });
  while (!resolveExplicitCampaign)
    await new Promise((resolve) => setTimeout(resolve, 0));

  const automaticWidget = await window.reactInitNPSWidget({
    ...CONFIG,
    campaignsApiUrl: 'https://exemplo.supabase.co/rest/v1/nps_campaigns?tenant=A&',
    autoOpen: true,
  });
  resolveExplicitCampaign();
  await explicitInitialization;
  await new Promise((resolve) => setTimeout(resolve, 3200));

  assert.strictEqual(tenantCalls, 1, 'show deve reutilizar somente a busca automática do mesmo contexto');
  assert.strictEqual(automaticWidget.targetElement.style.display, 'block');
  window.close();
});

test('campaignId vazio e omitido compartilham a mesma busca automática', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://app.example.invalid/' });
  const { window } = dom;
  let campaignCalls = 0;
  window.fetch = async (url) => {
    if (String(url).includes('nps_campaigns')) {
      campaignCalls += 1;
      return { ok: true, status: 200, json: async () => [{ id: 7, is_active: true }] };
    }
    return { ok: true, status: 200, json: async () => [] };
  };
  window.console = { log() {}, warn() {}, error() {}, info() {} };
  if (window.document.readyState !== 'complete')
    await new Promise((resolve) => window.addEventListener('load', resolve));
  window.eval(WIDGET);

  await window.reactInitNPSWidget({ ...CONFIG, autoOpen: false });
  await window.reactInitNPSWidget({ ...CONFIG, campaignId: '', autoOpen: false });
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert.strictEqual(campaignCalls, 1);
  window.close();
});

test('credenciais distintas isolam buscas e campanhas no mesmo endpoint e modo', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://app.example.invalid/' });
  const { window } = dom;
  const campaignCalls = new Map();
  window.fetch = async (url, options = {}) => {
    if (String(url).includes('nps_campaigns')) {
      const apiKey = options.headers.apikey;
      campaignCalls.set(apiKey, (campaignCalls.get(apiKey) || 0) + 1);
      const id = apiKey === 'chave-a' ? 701 : 802;
      return { ok: true, status: 200, json: async () => [{ id, is_active: true }] };
    }
    return { ok: true, status: 200, json: async () => [] };
  };
  window.console = { log() {}, warn() {}, error() {}, info() {} };
  if (window.document.readyState !== 'complete')
    await new Promise((resolve) => window.addEventListener('load', resolve));
  window.eval(WIDGET);

  const widgetA = await window.reactInitNPSWidget({ ...CONFIG, apiKey: 'chave-a', autoOpen: false });
  const widgetB = await window.reactInitNPSWidget({ ...CONFIG, apiKey: 'chave-b', autoOpen: false });
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert.deepStrictEqual(Object.fromEntries(campaignCalls), { 'chave-a': 1, 'chave-b': 1 });
  assert.strictEqual(widgetA.config.campaignId, 701);
  assert.strictEqual(widgetB.config.campaignId, 802);
  window.close();
});
