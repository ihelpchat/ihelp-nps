// ClickUp 17tn9ea5f1t: o shell (ihelp-root) chama reactInitNPSWidget uma vez por carga e o widget buscava
// nps_campaigns três vezes: o constructor do widget temporário, a verificação explícita e o constructor do
// widget final. Roda com: NODE_PATH=<node_modules com jsdom> node --test tests/
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const WIDGET = fs.readFileSync(path.join(__dirname, '../src/widgets/nps-widget.js'), 'utf8');

test('reactInitNPSWidget busca nps_campaigns uma vez só', async () => {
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

  await window.reactInitNPSWidget({
    apiUrl: 'https://exemplo.supabase.co/rest/v1/nps_feedback',
    apiKey: 'chave-teste',
    userId: 1,
    email: 'usuario@example.invalid',
    businessId: 1,
    autoOpen: false,
  });
  await new Promise((resolve) => setTimeout(resolve, 50));

  const campanhas = calls.filter((url) => url.includes('nps_campaigns'));
  assert.strictEqual(campanhas.length, 1, `nps_campaigns buscado ${campanhas.length} vezes: ${campanhas.join(' | ')}`);
  window.close();
});
