// local-api.js — NEXORA mobile : API 100 % locale (IndexedDB), même contrat que le serveur.
// S'appuie sur storage-local.js (helpers getAll/getOne/put/remove/uid/nowIso) et sur le
// noyau partagé NexoraCore + NexoraPlan : exactement les mêmes calculs que sur le PC.
(function () {
  'use strict';
  const Core = window.NexoraCore, E = window.NexoraPlan, Rep = window.NexoraReport;
  const STORE_NAMES = ['projects', 'transactions', 'stockItems', 'stockMovements', 'needs', 'inventories', 'chatMessages', 'plans', 'ledger'];

  async function snapshot() {
    const out = {};
    for (const n of STORE_NAMES) out[n] = await getAll(n);
    out.settings = (await getOne('settings', 'main')) || {};
    if (!out.settings.countryCode) out.settings.countryCode = '242';
    return out;
  }
  const fail = (msg) => { throw new Error(msg); };
  const num = (v) => Number(v) || 0;

  async function reportData(projectId) {
    const d = await snapshot();
    const project = d.projects.find((p) => p.id === projectId);
    const rec = d.plans.find((p) => p.projectId === projectId);
    if (!project || !rec) fail('Aucun business plan pour ce projet.');
    const R = E.compute(rec.plan), scen = E.scenarios(rec.plan), sens = E.sensitivity(rec.plan), D = E.diagnose(R, scen);
    return { d, project, rec, R, scen, sens, D };
  }

  const impl = {
    // ---------- Projets ----------
    async listProjects() {
      const d = await snapshot();
      return d.projects.filter((p) => !p.archived).map((p) => Core.projectListItem(d, p));
    },
    async createProject(data) {
      if (!data.name || !data.name.trim()) fail('Le nom du projet est requis.');
      return put('projects', {
        id: uid(), name: data.name.trim(), category: data.category || 'Général', color: data.color || '#2E6BE6',
        icon: data.icon || '🏢', currency: data.currency || 'FCFA', template: data.template || 'autre',
        monthlyGoal: 0, createdAt: nowIso(), archived: false,
      });
    },
    async updateProject(id, data) {
      const p = await getOne('projects', id);
      if (!p) fail('Projet introuvable.');
      for (const k of ['name', 'category', 'color', 'icon', 'currency', 'archived', 'template']) if (data[k] !== undefined) p[k] = data[k];
      if (data.monthlyGoal !== undefined) p.monthlyGoal = Math.max(0, num(data.monthlyGoal));
      return put('projects', p);
    },
    async deleteProject(id) {
      await remove('projects', id);
      for (const s of STORE_NAMES.filter((n) => n !== 'projects')) await removeWhere(s, (x) => x.projectId === id);
    },
    async dashboard(id) {
      const out = Core.dashboardOf(await snapshot(), id);
      if (!out) fail('Projet introuvable.');
      return out;
    },

    // ---------- Finances ----------
    async listTransactions(id) {
      const transactions = (await getAll('transactions', (t) => t.projectId === id)).sort((a, b) => new Date(b.date) - new Date(a.date));
      return { transactions, summary: Core.computeFinancials(transactions) };
    },
    async createTransaction(id, data) {
      if (!['income', 'expense'].includes(data.type)) fail("Le type doit être 'income' ou 'expense'.");
      if (!data.label || !data.amount) fail('Le libellé et le montant sont requis.');
      const t = { id: uid(), projectId: id, type: data.type, label: data.label, category: data.category || 'Divers', amount: num(data.amount), date: data.date || nowIso().slice(0, 10), createdAt: nowIso() };
      if (data.cogs !== undefined && data.cogs !== null && data.cogs !== '') t.cogs = num(data.cogs);
      return put('transactions', t);
    },
    deleteTransaction: (id, txId) => remove('transactions', txId),

    // ---------- Stock ----------
    async listStock(id) {
      const items = await getAll('stockItems', (s) => s.projectId === id);
      const movements = await getAll('stockMovements', (m) => m.projectId === id);
      const forecast = Core.stockForecast(items, movements);
      const by = Object.fromEntries(forecast.map((f) => [f.itemId, f]));
      return {
        items: items.map((i) => ({ ...i, forecast: by[i.id] })),
        valuation: { ...Core.computeStockValuation(items), dormantValue: forecast.reduce((t, f) => t + f.dormantValue, 0) },
        restockCost: forecast.filter((f) => f.reorderQty > 0 && f.status !== 'ok').reduce((t, f) => t + f.reorderCost, 0),
      };
    },
    async createStock(id, data) {
      if (!data.name) fail("Le nom de l'article est requis.");
      return put('stockItems', { id: uid(), projectId: id, name: data.name, quantity: num(data.quantity), alertThreshold: num(data.alertThreshold), buyPrice: num(data.buyPrice), sellPrice: num(data.sellPrice), supplier: data.supplier || '', createdAt: nowIso() });
    },
    deleteStock: (id, itemId) => remove('stockItems', itemId),
    async moveStock(id, itemId, data) {
      if (!['in', 'out'].includes(data.type)) fail("Le type doit être 'in' ou 'out'.");
      if (!(num(data.quantity) > 0)) fail('La quantité doit être positive.');
      const item = await getOne('stockItems', itemId);
      if (!item) fail('Article introuvable.');
      if (data.type === 'out' && num(data.quantity) > item.quantity) fail('Quantité en stock insuffisante.');
      item.quantity += data.type === 'in' ? num(data.quantity) : -num(data.quantity);
      await put('stockItems', item);
      const movement = { id: uid(), projectId: id, itemId, type: data.type, quantity: num(data.quantity), reason: data.reason || '', date: nowIso(), createdAt: nowIso() };
      await put('stockMovements', movement);
      return { movement, item };
    },
    async stockSale(id, itemId, data) {
      const qty = num(data.quantity), unitPrice = num(data.unitPrice), paid = data.paid !== false;
      if (!(qty > 0)) fail('La quantité doit être positive.');
      if (!(unitPrice >= 0)) fail('Le prix de vente est invalide.');
      if (!paid && !(data.customer && String(data.customer).trim())) fail('Indiquez le nom du client pour une vente à crédit.');
      const item = await getOne('stockItems', itemId);
      if (!item || item.projectId !== id) fail('Article introuvable.');
      if (qty > item.quantity) fail(`Stock insuffisant : il reste ${item.quantity}.`);
      const now = nowIso(), total = Math.round(qty * unitPrice * 100) / 100, cogs = Math.round(qty * num(item.buyPrice) * 100) / 100;
      item.quantity -= qty;
      await put('stockItems', item);
      const movement = { id: uid(), projectId: id, itemId, type: 'out', quantity: qty, reason: paid ? 'Vente' : `Vente à crédit — ${String(data.customer).trim()}`, date: now, createdAt: now };
      await put('stockMovements', movement);
      let transaction = null, ledgerEntry = null;
      if (paid) {
        transaction = await put('transactions', { id: uid(), projectId: id, type: 'income', label: `Vente ${qty} × ${item.name}`, category: 'Ventes', amount: total, cogs, itemId, date: now.slice(0, 10), createdAt: now });
      } else {
        ledgerEntry = await put('ledger', { id: uid(), projectId: id, direction: 'receivable', party: String(data.customer).trim(), phone: data.phone || '', label: `${qty} × ${item.name}`, amount: total, cogs, itemId, dueDate: data.dueDate || '', payments: [], createdAt: now });
      }
      return { item, movement, transaction, ledgerEntry, total, margin: total - cogs };
    },
    async restockNeeds(id) {
      const items = await getAll('stockItems', (s) => s.projectId === id);
      const movements = await getAll('stockMovements', (m) => m.projectId === id);
      const needs = await getAll('needs', (n) => n.projectId === id);
      let created = 0, skipped = 0, total = 0;
      for (const f of Core.stockForecast(items, movements)) {
        if (f.status === 'ok' || f.reorderQty <= 0) continue;
        const item = items.find((i) => i.id === f.itemId);
        if (needs.some((n) => n.itemId === item.id && n.status !== 'received' && n.auto === 'restock')) { skipped++; continue; }
        await put('needs', { id: uid(), projectId: id, label: `Réapprovisionner : ${f.reorderQty} × ${item.name}`, estimatedCost: f.reorderCost, status: 'to_buy', itemId: item.id, auto: 'restock', createdAt: nowIso() });
        created++; total += f.reorderCost;
      }
      return { created, skipped, total };
    },

    // ---------- Besoins ----------
    async listNeeds(id) { return (await getAll('needs', (n) => n.projectId === id)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); },
    async createNeed(id, data) {
      if (!data.label) fail('Le libellé est requis.');
      return put('needs', { id: uid(), projectId: id, label: data.label, estimatedCost: num(data.estimatedCost), status: data.status || 'to_buy', createdAt: nowIso() });
    },
    async updateNeed(id, needId, data) {
      const n = await getOne('needs', needId);
      if (!n) fail('Élément introuvable.');
      Object.assign(n, data, { id: n.id, projectId: n.projectId });
      return put('needs', n);
    },
    deleteNeed: (id, needId) => remove('needs', needId),

    // ---------- Inventaire ----------
    async inventoryTemplate(id) {
      return (await getAll('stockItems', (s) => s.projectId === id)).map((it) => ({ stockItemId: it.id, itemName: it.name, expectedQty: it.quantity, countedQty: null, diff: null }));
    },
    async listInventories(id) { return (await getAll('inventories', (i) => i.projectId === id)).sort((a, b) => new Date(b.date) - new Date(a.date)); },
    async saveInventory(id, data) {
      if (!['monthly', 'quarterly', 'yearly'].includes(data.period)) fail('Période invalide.');
      if (!Array.isArray(data.lines) || !data.lines.length) fail('Au moins une ligne de comptage est requise.');
      const lines = data.lines.map((l) => ({ stockItemId: l.stockItemId || null, itemName: l.itemName, expectedQty: num(l.expectedQty), countedQty: num(l.countedQty), diff: num(l.countedQty) - num(l.expectedQty) }));
      const entry = await put('inventories', { id: uid(), projectId: id, period: data.period, date: data.date || nowIso(), lines, note: data.note || '', createdAt: nowIso() });
      if (data.applyAdjustments) for (const l of lines) { if (!l.stockItemId) continue; const it = await getOne('stockItems', l.stockItemId); if (it) { it.quantity = l.countedQty; await put('stockItems', it); } }
      return entry;
    },

    // ---------- Crédits & dettes ----------
    async listLedger(id) {
      const d = await snapshot();
      return { ...Core.ledgerView(d.ledger.filter((l) => l.projectId === id)), countryCode: d.settings.countryCode, ownerName: d.settings.ownerName || '' };
    },
    async createLedger(id, data) {
      if (!['receivable', 'payable'].includes(data.direction)) fail("Le type doit être 'receivable' ou 'payable'.");
      if (!data.party || !String(data.party).trim()) fail('Le nom du client / fournisseur est requis.');
      if (!(num(data.amount) > 0)) fail('Le montant doit être positif.');
      return put('ledger', { id: uid(), projectId: id, direction: data.direction, party: String(data.party).trim(), phone: data.phone || '', label: data.label || '', amount: num(data.amount), dueDate: data.dueDate || '', payments: [], createdAt: nowIso() });
    },
    async payLedger(id, lid, data) {
      const e = await getOne('ledger', lid);
      if (!e || e.projectId !== id) fail('Ligne introuvable.');
      const remaining = e.amount - e.payments.reduce((s, p) => s + p.amount, 0), amount = num(data.amount);
      if (!(amount > 0)) fail('Le montant doit être positif.');
      if (amount > remaining + 0.001) fail(`Le montant dépasse le reste dû (${remaining}).`);
      const date = data.date || nowIso().slice(0, 10), isIn = e.direction === 'receivable';
      const t = { id: uid(), projectId: id, type: isIn ? 'income' : 'expense', label: `${isIn ? 'Encaissement' : 'Règlement'} — ${e.party}${e.label ? ' (' + e.label + ')' : ''}`, category: isIn ? 'Ventes' : 'Fournisseurs', amount, date, createdAt: nowIso() };
      if (isIn && e.cogs != null) t.cogs = Math.round((e.cogs * amount / e.amount) * 100) / 100;
      await put('transactions', t);
      e.payments.push({ id: uid(), amount, date, transactionId: t.id });
      await put('ledger', e);
      return { entry: e, transaction: t };
    },
    deleteLedger: (id, lid) => remove('ledger', lid),

    // ---------- Business plan ----------
    async getPlan(id) {
      const d = await snapshot();
      const project = d.projects.find((p) => p.id === id);
      if (!project) fail('Projet introuvable.');
      const rec = d.plans.find((p) => p.projectId === id);
      if (!rec) return { exists: false, template: project.template || 'autre' };
      const R = E.compute(rec.plan), D = E.diagnose(R, E.scenarios(rec.plan));
      return { exists: true, plan: rec.plan, updatedAt: rec.updatedAt, applied: rec.applied || null, aiReview: rec.aiReview || null, score: D.score, verdict: D.verdict, vsActual: E.planVsActual(R, d.transactions.filter((t) => t.projectId === id)) };
    },
    async savePlan(id, planRaw) {
      const project = await getOne('projects', id);
      if (!project) fail('Projet introuvable.');
      const plan = E.normalizePlan(planRaw);
      const rec = (await getAll('plans', (p) => p.projectId === id))[0] || { id: uid(), projectId: id };
      Object.assign(rec, { plan, updatedAt: nowIso(), aiReview: null });
      await put('plans', rec);
      if (plan.template) { project.template = plan.template; await put('projects', project); }
      const D = E.diagnose(E.compute(plan), E.scenarios(plan));
      return { ok: true, plan, updatedAt: rec.updatedAt, score: D.score, verdict: D.verdict };
    },
    async deletePlan(id) { await removeWhere('plans', (p) => p.projectId === id); },
    async planAiReview(id) {
      const { project, rec, R, scen, D } = await reportData(id);
      const bad = D.findings.filter((f) => f.level === 'bad'), warn = D.findings.filter((f) => f.level === 'warn');
      const text = Rep.executiveSummary(project, R, D, project.currency) + '\n\n' +
        (bad.length ? 'Points bloquants :\n' + bad.map((f) => '• ' + f.title + ' — ' + f.text).join('\n') + '\n\n' : '') +
        (warn.length ? 'Points de vigilance :\n' + warn.map((f) => '• ' + f.title + ' — ' + f.text).join('\n') + '\n\n' : '') +
        '(Analyse automatique NEXORA, calculée sur le téléphone.)';
      rec.aiReview = text; await put('plans', rec);
      return { text, mode: 'local' };
    },
    async planApply(id) {
      const { d, project, rec, R } = await reportData(id);
      let created = 0;
      for (const inv of rec.plan.investments.filter((i) => i.amount > 0)) {
        const label = `Investissement : ${inv.label}`;
        if (d.needs.some((n) => n.projectId === id && n.label === label && n.auto === 'plan')) continue;
        await put('needs', { id: uid(), projectId: id, label, estimatedCost: inv.amount, status: 'to_buy', auto: 'plan', createdAt: nowIso() });
        created++;
      }
      project.monthlyGoal = Math.round(R.months[Math.min(2, R.months.length - 1)].rev);
      await put('projects', project);
      rec.applied = nowIso(); await put('plans', rec);
      return { needsCreated: created, monthlyGoal: project.monthlyGoal };
    },
    async reportHtml(id) {
      const { d, project, rec, R, scen, sens, D } = await reportData(id);
      return Rep.buildReportHtml({ project, R, scen, sens, D, aiText: rec.aiReview, owner: d.settings.ownerName, autoprint: false });
    },
    async reportCsv(id) { const { project, R } = await reportData(id); return Rep.buildCsv(project, R); },

    // ---------- Assistant ----------
    async listChat(id) { return (await getAll('chatMessages', (c) => c.projectId === id)).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)); },
    async sendChat(id, message) {
      if (!message || !message.trim()) fail('Le message ne peut pas être vide.');
      const d = await snapshot();
      const pd = Core.loadProjectFrom(d, id);
      if (!pd) fail('Projet introuvable.');
      const sm = Core.summarize(pd), planR = pd.planRec ? E.compute(pd.planRec.plan) : null;
      const userMessage = await put('chatMessages', { id: uid(), projectId: id, role: 'user', content: message, createdAt: nowIso() });
      let text = null, mode = 'local';
      const url = getServerUrl();
      if (url && navigator.onLine) {
        try {
          const history = d.chatMessages.filter((c) => c.projectId === id).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).slice(-10).map((c) => ({ role: c.role, content: c.content }));
          const ctx = Core.buildContextSummary(pd.project, sm.financials, sm.stock, pd.needs, pd, sm, planR);
          const r = await fetch(`${url}/api/ai/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectName: pd.project.name, currency: pd.project.currency, context: ctx, history, message }) }).then((x) => x.json());
          if (r.mode === 'live' && r.text) { text = r.text; mode = 'live'; }
        } catch { /* serveur injoignable : on retombe sur le conseiller local */ }
      }
      if (!text) text = Core.localAdvisor(message, pd.project, pd, sm, planR);
      const assistantMessage = await put('chatMessages', { id: uid(), projectId: id, role: 'assistant', content: text, createdAt: nowIso() });
      return { userMessage, assistantMessage, mode };
    },

    // ---------- Briefing, paramètres, sauvegarde ----------
    async briefing() { return Core.buildBriefingFrom(await snapshot()); },
    async getSettings() { return (await snapshot()).settings; },
    async saveSettings(data) {
      const s = (await getOne('settings', 'main')) || { id: 'main', countryCode: '242' };
      if (data.countryCode !== undefined) s.countryCode = String(data.countryCode).replace(/\D/g, '') || '242';
      if (data.ownerName !== undefined) s.ownerName = String(data.ownerName).slice(0, 80);
      return put('settings', s);
    },
    async autoBackups() { return []; },
    async exportAll() {
      const d = await snapshot();
      return { app: 'NEXORA', version: 2, exportedAt: nowIso(), ...d };
    },
    // Restauration « sans danger » : ajoute ce qui manque (par identifiant), ne supprime ni n'écrase rien.
    async restoreBackup(data) {
      if (!data || !Array.isArray(data.projects)) fail("Ce n'est pas une sauvegarde NEXORA.");
      const counts = {};
      for (const n of STORE_NAMES) {
        if (!Array.isArray(data[n])) continue;
        const have = new Set((await getAll(n)).map((x) => x.id));
        let added = 0;
        for (const x of data[n]) if (x && x.id && !have.has(x.id)) { await put(n, x); added++; }
        counts[n] = added;
      }
      if (data.settings && data.settings.ownerName && !(await getOne('settings', 'main'))) await put('settings', { id: 'main', ...data.settings });
      return { ok: true, projects: data.projects.length, added: counts };
    },
    async health() {
      const url = getServerUrl();
      let aiConfigured = false;
      if (url && navigator.onLine) {
        try { const r = await fetch(`${url}/api/health`).then((x) => x.json()); aiConfigured = Boolean(r.aiConfigured); } catch { /* hors ligne */ }
      }
      return { aiConfigured, version: '2.0.0 (mobile)' };
    },
  };

  // Même comportement d'erreur que l'API serveur : message à l'écran puis relance de l'erreur.
  const wrapped = {};
  for (const [k, fn] of Object.entries(impl)) {
    wrapped[k] = async (...args) => {
      try { return await fn(...args); } catch (err) { if (typeof toast === 'function' && !['health', 'autoBackups'].includes(k)) toast(err.message, true); throw err; }
    };
  }
  window.nexoraLocalApi = wrapped;
  window.__nexoraStorageMode = 'local';
})();
