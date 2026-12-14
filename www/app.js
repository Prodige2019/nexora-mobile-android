// ============================================================
// NEXORA — Frontend SPA (vanilla JS, sans framework ni build).
// Choix volontaire : légèreté maximale pour tourner sur du
// matériel ancien (macOS 2011, Android entrée de gamme), et un
// seul fichier facile à embarquer dans un wrapper natif
// (Electron / Tauri / Capacitor) plus tard sans réécriture.
// ============================================================

// Desktop / navigateur : le serveur est celui qui sert la page (URL relative).
// Mobile (Capacitor) : pas de serveur intégré -> adresse du serveur NEXORA configurable.
const IS_NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
// Mode mobile hors-ligne (local-api.js chargé) : l'adresse du serveur ne sert qu'à l'IA et à l'import depuis le PC.
function getServerUrl() { return (IS_NATIVE || window.nexoraLocalApi) ? (localStorage.getItem('nexora_server_url') || '') : ''; }
function setServerUrl(url) { localStorage.setItem('nexora_server_url', url.replace(/\/$/, '')); }
const API = getServerUrl() + '/api';

const state = {
  projects: [],
  view: 'global', // 'global' | 'project' | 'about' | 'settings'
  currentProjectId: null,
  currentTab: 'dashboard', // dashboard | plan | finances | stock | ledger | needs | chat
  online: navigator.onLine,
};

const ICONS = ['🏢', '🚜', '🔩', '🚗', '🛢️', '🪵', '🛠️', '🏪', '🧱', '🐄', '✂️', '📦'];
const COLORS = ['#2E6BE6', '#C9A24B', '#3FBF7F', '#E5533D', '#8B5CF6', '#E8A33D'];

// ---------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------
async function apiCall(path, options = {}) {
  try {
    const res = await fetch(`${API}${path}`, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `Erreur serveur (${res.status})`);
    }
    if (res.status === 204) return null;
    return await res.json();
  } catch (err) {
    if (err instanceof TypeError) {
      toast("Impossible de joindre le serveur NEXORA. Vérifiez qu'il est démarré.", true);
    } else {
      toast(err.message, true);
    }
    throw err;
  }
}

const httpApi = {
  listProjects: () => apiCall('/projects'),
  createProject: (data) => apiCall('/projects', { method: 'POST', body: JSON.stringify(data) }),
  updateProject: (id, data) => apiCall(`/projects/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteProject: (id) => apiCall(`/projects/${id}`, { method: 'DELETE' }),
  dashboard: (id) => apiCall(`/projects/${id}/dashboard`),

  listTransactions: (id, qs = '') => apiCall(`/projects/${id}/transactions${qs}`),
  createTransaction: (id, data) => apiCall(`/projects/${id}/transactions`, { method: 'POST', body: JSON.stringify(data) }),
  deleteTransaction: (id, txId) => apiCall(`/projects/${id}/transactions/${txId}`, { method: 'DELETE' }),

  listStock: (id) => apiCall(`/projects/${id}/stock`),
  createStock: (id, data) => apiCall(`/projects/${id}/stock`, { method: 'POST', body: JSON.stringify(data) }),
  deleteStock: (id, itemId) => apiCall(`/projects/${id}/stock/${itemId}`, { method: 'DELETE' }),
  moveStock: (id, itemId, data) => apiCall(`/projects/${id}/stock/${itemId}/movements`, { method: 'POST', body: JSON.stringify(data) }),

  listNeeds: (id) => apiCall(`/projects/${id}/needs`),
  createNeed: (id, data) => apiCall(`/projects/${id}/needs`, { method: 'POST', body: JSON.stringify(data) }),
  updateNeed: (id, needId, data) => apiCall(`/projects/${id}/needs/${needId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteNeed: (id, needId) => apiCall(`/projects/${id}/needs/${needId}`, { method: 'DELETE' }),

  listChat: (id) => apiCall(`/projects/${id}/chat`),
  sendChat: (id, message) => apiCall(`/projects/${id}/chat`, { method: 'POST', body: JSON.stringify({ message }) }),

  stockSale: (id, itemId, data) => apiCall(`/projects/${id}/stock/${itemId}/sale`, { method: 'POST', body: JSON.stringify(data) }),
  restockNeeds: (id) => apiCall(`/projects/${id}/stock/restock-needs`, { method: 'POST', body: '{}' }),
  inventoryTemplate: (id) => apiCall(`/projects/${id}/inventory/template`),
  listInventories: (id) => apiCall(`/projects/${id}/inventory`),
  saveInventory: (id, data) => apiCall(`/projects/${id}/inventory`, { method: 'POST', body: JSON.stringify(data) }),

  listLedger: (id) => apiCall(`/projects/${id}/ledger`),
  createLedger: (id, data) => apiCall(`/projects/${id}/ledger`, { method: 'POST', body: JSON.stringify(data) }),
  payLedger: (id, lid, data) => apiCall(`/projects/${id}/ledger/${lid}/payments`, { method: 'POST', body: JSON.stringify(data) }),
  deleteLedger: (id, lid) => apiCall(`/projects/${id}/ledger/${lid}`, { method: 'DELETE' }),

  getPlan: (id) => apiCall(`/projects/${id}/plan`),
  savePlan: (id, plan) => apiCall(`/projects/${id}/plan`, { method: 'PUT', body: JSON.stringify({ plan }) }),
  deletePlan: (id) => apiCall(`/projects/${id}/plan`, { method: 'DELETE' }),
  planAiReview: (id) => apiCall(`/projects/${id}/plan/ai-review`, { method: 'POST', body: '{}' }),
  planApply: (id) => apiCall(`/projects/${id}/plan/apply`, { method: 'POST', body: '{}' }),

  briefing: () => apiCall('/briefing'),
  getSettings: () => apiCall('/settings'),
  saveSettings: (data) => apiCall('/settings', { method: 'PUT', body: JSON.stringify(data) }),
  autoBackups: () => apiCall('/backup/auto'),
  restoreBackup: (data) => apiCall('/backup/restore', { method: 'POST', body: JSON.stringify(data) }),

  health: () => apiCall('/health'),
};

// Mobile : les données vivent sur l'appareil (local-api.js) ; desktop : API du serveur.
const api = window.nexoraLocalApi || httpApi;

// ---------------------------------------------------------------
// UI utils
// ---------------------------------------------------------------
function toast(message, isError = false) {
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = message;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function fmt(amount, currency = 'FCFA') {
  const n = Number(amount || 0);
  return `${n.toLocaleString('fr-FR')} ${currency}`;
}

function openModal(html) {
  document.getElementById('modal-content').innerHTML = html;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}
function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
  document.getElementById('modal-content').innerHTML = '';
}
document.getElementById('modal-backdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modal-backdrop') closeModal();
});

function updateNetworkStatus() {
  state.online = navigator.onLine;
  const el = document.getElementById('network-status');
  const text = document.getElementById('network-status-text');
  el.classList.toggle('offline', !state.online);
  el.classList.toggle('online', state.online);
  text.textContent = state.online
    ? 'En ligne'
    : 'Hors-ligne — saisie/consultation OK, IA & sync indisponibles';
}
window.addEventListener('online', updateNetworkStatus);
window.addEventListener('offline', updateNetworkStatus);

// ---------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------
function renderSidebarNav() {
  const list = document.getElementById('project-nav-list');
  if (state.projects.length === 0) {
    list.innerHTML = `<div style="color:var(--text-faint); font-size:12.5px; padding:6px 8px;">Aucun projet encore</div>`;
    return;
  }
  list.innerHTML = state.projects
    .map(
      (p) => `
      <button class="project-nav-item ${state.view === 'project' && state.currentProjectId === p.id ? 'active' : ''}" data-id="${p.id}">
        <span class="icon-badge" style="background:${p.color}22; color:${p.color}">${p.icon}</span>
        <span class="name">${escapeHtml(p.name)}</span>
        ${p.stockAlerts > 0 ? '<span class="alert-dot" title="Alerte stock"></span>' : ''}
      </button>`
    )
    .join('');
  list.querySelectorAll('.project-nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      openProject(btn.dataset.id);
      closeSidebar();
    });
  });
}

// ---------------------------------------------------------------
// Sidebar en tiroir (mobile) : ouverte/fermée via le bouton ☰ et l'overlay.
// Sur desktop/tablette (voir styles.css), la sidebar est toujours visible
// et ces fonctions n'ont simplement aucun effet visuel.
// ---------------------------------------------------------------
function openSidebar() {
  document.getElementById('sidebar').classList.add('open');
  document.getElementById('sidebar-backdrop').classList.add('visible');
}
function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebar-backdrop').classList.remove('visible');
}
function toggleSidebar() {
  document.getElementById('sidebar').classList.contains('open') ? closeSidebar() : openSidebar();
}
document.getElementById('menu-toggle').addEventListener('click', toggleSidebar);
document.getElementById('sidebar-backdrop').addEventListener('click', closeSidebar);

document.getElementById('btn-global-dashboard').addEventListener('click', () => {
  state.view = 'global';
  render();
  closeSidebar();
});
document.getElementById('btn-about').addEventListener('click', () => {
  state.view = 'about';
  render();
  closeSidebar();
});
document.getElementById('btn-settings').addEventListener('click', () => {
  state.view = 'settings';
  render();
  closeSidebar();
});
document.getElementById('btn-new-project').addEventListener('click', showNewProjectModal);

// ---------------------------------------------------------------
// Global dashboard
// ---------------------------------------------------------------
async function renderGlobalDashboard() {
  const main = document.getElementById('main-content');

  if (state.projects.length === 0) {
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Vue d'ensemble</h1>
          <div class="page-subtitle">Pilotez tous vos business, un seul endroit.</div>
        </div>
      </div>
      <div class="empty-state">
        <div class="empty-icon">🗂️</div>
        <h3>Aucun projet pour le moment</h3>
        <p>Créez votre premier projet : NEXORA vous guide pour monter le business plan complet (coûts, bénéfices, seuil de rentabilité…).</p>
        <button class="btn btn-gold" onclick="showNewProjectModal()">+ Créer un projet</button>
      </div>`;
    return;
  }

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Vue d'ensemble</h1>
        <div class="page-subtitle">${state.projects.length} projet${state.projects.length > 1 ? 's' : ''} actif${state.projects.length > 1 ? 's' : ''}</div>
      </div>
      <button class="btn btn-gold" onclick="showNewProjectModal()">+ Nouveau projet</button>
    </div>
    <div id="briefing-zone"><div style="color:var(--text-faint); padding:20px 0;">Chargement du briefing…</div></div>
    <div class="section-title">Vos projets</div>
    <div class="grid grid-3" id="project-cards"></div>
  `;

  const grid = document.getElementById('project-cards');
  grid.innerHTML = state.projects
    .map(
      (p) => `
    <div class="project-card" data-id="${p.id}">
      <div class="pc-top">
        <div class="pc-icon" style="background:${p.color}22; color:${p.color}">${p.icon}</div>
        <div style="flex:1; min-width:0;">
          <div class="pc-name">${escapeHtml(p.name)}</div>
          <div class="pc-category">${escapeHtml(p.category)}</div>
        </div>
        <span class="health-pill ${healthClass(p.healthScore)}" title="${p.healthScore === null ? 'Projet en préparation (aucune opération)' : 'Score de santé du projet'}">${p.healthScore === null ? '—' : p.healthScore}</span>
      </div>
      <div class="pc-balance ${p.balance >= 0 ? 'positive' : 'negative'}">${fmt(p.balance, p.currency)}</div>
      <div class="pc-footer">
        <span>Ce mois : ${fmt(p.monthRevenue, p.currency)}</span>
        ${p.stockAlerts > 0 ? `<span class="pc-alert">⚠ ${p.stockAlerts} alerte(s)</span>` : p.receivable > 0 ? `<span>À encaisser ${fmt(p.receivable, p.currency)}</span>` : '<span>Tout est OK</span>'}
      </div>
    </div>`
    )
    .join('');
  grid.querySelectorAll('.project-card').forEach((c) => c.addEventListener('click', () => openProject(c.dataset.id)));

  try {
    const b = await api.briefing();
    if (state.view !== 'global') return;
    renderBriefing(b);
  } catch { const z = document.getElementById('briefing-zone'); if (z) z.innerHTML = ''; }
}

// ---------------------------------------------------------------
// Project view
// ---------------------------------------------------------------
async function openProject(id, tab) {
  state.view = 'project';
  state.currentProjectId = id;
  state.currentTab = tab || 'dashboard';
  render();
}

function currentProject() {
  return state.projects.find((p) => p.id === state.currentProjectId);
}

async function renderProjectView() {
  const project = currentProject();
  const main = document.getElementById('main-content');
  if (!project) {
    state.view = 'global';
    render();
    return;
  }

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${project.icon} ${escapeHtml(project.name)}</h1>
        <div class="page-subtitle">${escapeHtml(project.category)} · devise ${project.currency}</div>
      </div>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button class="btn-ghost" onclick="showEditProjectModal('${project.id}')">Modifier</button>
        <button class="btn-ghost" onclick="archiveProject('${project.id}')">Archiver</button>
        <button class="btn btn-danger" onclick="confirmDeleteProject('${project.id}')">Supprimer</button>
      </div>
    </div>

    <div class="quick-entry">
      <span class="qe-icon">⚡</span>
      <input type="text" id="qe-input" placeholder="Saisie rapide : « vente ciment 25000 », « carburant 15k hier », « loyer 120 000 »…" autocomplete="off" />
      <button class="btn btn-gold btn-sm" id="qe-go">Ajouter</button>
    </div>

    <div class="tabs">
      <button class="tab-btn ${tabActive('dashboard')}" data-tab="dashboard">Tableau de bord</button>
      <button class="tab-btn ${tabActive('plan')}" data-tab="plan">🧭 Business plan</button>
      <button class="tab-btn ${tabActive('finances')}" data-tab="finances">Finances</button>
      <button class="tab-btn ${tabActive('stock')}" data-tab="stock">Stock</button>
      <button class="tab-btn ${tabActive('ledger')}" data-tab="ledger">Crédits & dettes</button>
      <button class="tab-btn ${tabActive('needs')}" data-tab="needs">États de besoin</button>
      <button class="tab-btn ${tabActive('chat')}" data-tab="chat">Assistant IA</button>
    </div>

    <div id="tab-content"></div>
  `;

  main.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.currentTab = btn.dataset.tab;
      renderProjectTab();
    });
  });
  initQuickEntry(project);

  await renderProjectTab();
}

function tabActive(tab) {
  return state.currentTab === tab ? 'active' : '';
}

async function renderProjectTab() {
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.currentTab));
  const container = document.getElementById('tab-content');
  container.innerHTML = `<div style="color:var(--text-faint); padding:30px 0;">Chargement…</div>`;

  const project = currentProject();
  try {
    if (state.currentTab === 'dashboard') await renderTabDashboard(project, container);
    else if (state.currentTab === 'plan') await renderTabPlan(project, container);
    else if (state.currentTab === 'finances') await renderTabFinances(project, container);
    else if (state.currentTab === 'stock') await renderTabStock(project, container);
    else if (state.currentTab === 'ledger') await renderTabLedger(project, container);
    else if (state.currentTab === 'needs') await renderTabNeeds(project, container);
    else if (state.currentTab === 'chat') await renderTabChat(project, container);
  } catch (err) {
    console.error(err);
    container.innerHTML = `<div class="empty-state">Impossible de charger ces données.</div>`;
  }
}

// --- Tab: Dashboard ---
async function renderTabDashboard(project, container) {
  const data = await api.dashboard(project.id);
  const f = data.financials;
  const s = data.stock;
  const cur = project.currency;
  const h = data.health;
  const g = data.goal;
  const L = data.ledger;
  const series = data.series;

  const chart = window.NexoraPlan && series.some((m) => m.income || m.expense)
    ? NexoraPlan.svgBars(series.map((m) => m.label), [
        { name: 'Revenus', color: '#3fbf7f', values: series.map((m) => m.income) },
        { name: 'Dépenses', color: '#e5533d', values: series.map((m) => m.expense) },
      ], { h: 210 })
    : '';

  container.innerHTML = `
    ${!data.hasPlan ? `
    <div class="card cta-card">
      <div>
        <div class="cta-title">🧭 Construisez le business plan de ce projet</div>
        <div class="cta-text">NEXORA vous pose les bonnes questions (offre, investissements, charges, financement) puis calcule coûts, bénéfices, seuil de rentabilité, trésorerie, VAN et scénarios — avec un document prêt à imprimer.</div>
      </div>
      <button class="btn btn-gold" onclick="state.currentTab='plan'; renderProjectTab();">Commencer</button>
    </div>` : ''}

    <div class="grid grid-4">
      <div class="card card-metric">
        <div class="metric-label">Revenus</div>
        <div class="metric-value positive">${fmt(f.totalIncome, cur)}</div>
      </div>
      <div class="card card-metric">
        <div class="metric-label">Dépenses</div>
        <div class="metric-value negative">${fmt(f.totalExpense, cur)}</div>
      </div>
      <div class="card card-metric">
        <div class="metric-label">Bénéfice / Marge brute</div>
        <div class="metric-value ${f.profit >= 0 ? 'positive' : 'negative'}">${fmt(f.profit, cur)}</div>
      </div>
      <div class="card card-metric">
        <div class="metric-label">${f.salesMarginPct !== null ? 'Marge réelle sur ventes' : 'Marge nette'}</div>
        <div class="metric-value">${f.salesMarginPct !== null ? f.salesMarginPct + '%' : f.netMarginPct + '%'}</div>
        ${f.salesMarginPct !== null ? `<div class="metric-sub">${fmt(f.salesMargin, cur)} gagnés sur vos ventes de produits</div>` : ''}
      </div>
    </div>

    <div class="grid grid-2" style="margin-top:16px;">
      <div class="card">
        <div class="card-head"><div class="metric-label">Santé du projet</div><span class="health-pill big ${h.noData ? 'none' : healthClass(h.score)}">${h.noData ? 'En préparation' : h.score + '/100 · ' + h.label}</span></div>
        ${h.noData ? `<p style="color:var(--text-muted); font-size:13.5px; line-height:1.6;">Aucune opération n'est encore saisie. Dès vos premières ventes, dépenses ou articles de stock, NEXORA calculera ici un score de santé détaillé (rentabilité, trésorerie, stock, crédits, régularité).</p>` : h.factors.map((x) => `
          <div class="factor" title="${escapeAttr(x.note)}">
            <div class="factor-top"><span>${x.label}</span><span class="factor-pts">${x.points}/${x.max}</span></div>
            <div class="bar"><i style="width:${(x.points / x.max) * 100}%; background:${x.points / x.max >= 0.7 ? 'var(--success)' : x.points / x.max >= 0.4 ? 'var(--warning)' : 'var(--danger)'}"></i></div>
            <div class="factor-note">${escapeHtml(x.note)}</div>
          </div>`).join('')}
      </div>
      <div class="card">
        <div class="card-head"><div class="metric-label">🎯 Objectif de ventes du mois</div><button class="btn-ghost btn-sm" onclick="showGoalModal('${project.id}', ${g.target})">${g.target > 0 ? 'Modifier' : 'Définir'}</button></div>
        ${g.target > 0 ? `
          <div class="goal-big">${fmt(g.revenue, cur)} <span>/ ${fmt(g.target, cur)}</span></div>
          <div class="bar tall"><i style="width:${Math.min(100, g.pct)}%; background:var(--blue-bright)"></i></div>
          <div class="goal-line">${g.pct}% réalisé · ${g.daysLeft} jour(s) restant(s)</div>
          <div class="goal-proj ${g.projectedPct >= 100 ? 'ok' : g.projectedPct >= 80 ? 'mid' : 'low'}">
            Au rythme actuel : <b>${fmt(g.projected, cur)}</b> en fin de mois (${g.projectedPct}% de l'objectif)
          </div>` : `<p style="color:var(--text-muted); font-size:13.5px; line-height:1.6;">Fixez un objectif de chiffre d'affaires mensuel : NEXORA suivra votre avancement et prévoira où vous finirez le mois.</p>`}
      </div>
    </div>

    ${chart ? `<div class="card" style="margin-top:16px;"><div class="metric-label" style="margin-bottom:6px;">Revenus et dépenses — 6 derniers mois</div>${chart}</div>` : ''}

    <div class="grid grid-2" style="margin-top:16px;">
      <div class="card">
        <div class="metric-label" style="margin-bottom:10px;">Valorisation du stock</div>
        <div class="kv"><span>Valeur d'achat</span><span>${fmt(s.buyValue, cur)}</span></div>
        <div class="kv"><span>Valeur de vente potentielle</span><span>${fmt(s.sellValue, cur)}</span></div>
        <div class="kv strong"><span>Marge potentielle</span><span style="color:${s.potentialMargin >= 0 ? 'var(--success)' : 'var(--danger)'}">${fmt(s.potentialMargin, cur)}</span></div>
        ${data.dormantValue > 0 ? `<div class="warn-line">💤 ${fmt(data.dormantValue, cur)} immobilisés dans des articles invendus depuis 60 jours</div>` : ''}
        ${data.forecastAlerts.length ? `<div class="forecast-list"><div class="metric-label" style="margin:12px 0 6px;">Prévision de rupture</div>${data.forecastAlerts.map((a) => `
          <div class="kv"><span>${escapeHtml(a.name)}</span><span class="${a.status === 'attention' ? 'warn-text' : 'row-danger-text'}">${a.status === 'rupture' ? 'En rupture' : a.daysLeft !== null ? '~' + a.daysLeft + ' j restants' : 'Sous le seuil'}</span></div>`).join('')}
          <button class="btn-ghost btn-sm" style="margin-top:8px;" onclick="state.currentTab='stock'; renderProjectTab();">Voir le stock →</button></div>` : ''}
      </div>
      <div class="card">
        <div class="metric-label" style="margin-bottom:10px;">Crédits & dettes</div>
        <div class="kv"><span>À encaisser (clients)</span><span style="color:var(--success)">${fmt(L.receivable, cur)}</span></div>
        <div class="kv"><span>dont en retard</span><span class="${L.receivableOverdue > 0 ? 'row-danger-text' : ''}">${fmt(L.receivableOverdue, cur)}</span></div>
        <div class="kv strong"><span>À payer (fournisseurs)</span><span style="color:var(--warning)">${fmt(L.payable, cur)}</span></div>
        <button class="btn-ghost btn-sm" style="margin-top:10px;" onclick="state.currentTab='ledger'; renderProjectTab();">Gérer mes crédits →</button>
        <div class="metric-label" style="margin:16px 0 8px;">États de besoin</div>
        <div class="kv"><span>À acheter</span><span>${data.needsCount.toBuy}</span></div>
        <div class="kv"><span>Commandé</span><span>${data.needsCount.ordered}</span></div>
        <div class="kv"><span>Reçu</span><span>${data.needsCount.received}</span></div>
      </div>
    </div>

    <div class="section-title">Transactions récentes</div>
    ${
      data.recentTransactions.length === 0
        ? `<div class="empty-state" style="padding:30px;">Aucune transaction encore. Essayez la saisie rapide ⚡ ci-dessus.</div>`
        : `<div class="table-scroll"><table><thead><tr><th>Date</th><th>Libellé</th><th>Catégorie</th><th>Type</th><th style="text-align:right;">Montant</th></tr></thead><tbody>
      ${data.recentTransactions
        .map(
          (t) => `<tr>
        <td>${new Date(t.date).toLocaleDateString('fr-FR')}</td>
        <td>${escapeHtml(t.label)}</td>
        <td>${escapeHtml(t.category)}</td>
        <td><span class="tag tag-${t.type}">${t.type === 'income' ? 'Revenu' : 'Dépense'}</span></td>
        <td style="text-align:right;">${fmt(t.amount, cur)}</td>
      </tr>`
        )
        .join('')}
      </tbody></table></div>`
    }
  `;
}

// --- Tab: Finances ---
async function renderTabFinances(project, container) {
  const data = await api.listTransactions(project.id);
  container.innerHTML = `
    <div style="display:flex; justify-content:flex-end; margin-bottom:16px;">
      <button class="btn btn-gold" onclick="showNewTransactionModal('${project.id}')">+ Enregistrer une transaction</button>
    </div>
    ${
      data.transactions.length === 0
        ? `<div class="empty-state"><div class="empty-icon">💰</div><h3>Aucune transaction</h3><p>Enregistrez vos premières dépenses et revenus.</p></div>`
        : `<div class="table-scroll"><table><thead><tr><th>Date</th><th>Libellé</th><th>Catégorie</th><th>Type</th><th style="text-align:right;">Montant</th><th></th></tr></thead><tbody>
        ${data.transactions
          .map(
            (t) => `<tr>
          <td>${new Date(t.date).toLocaleDateString('fr-FR')}</td>
          <td>${escapeHtml(t.label)}</td>
          <td>${escapeHtml(t.category)}</td>
          <td><span class="tag tag-${t.type}">${t.type === 'income' ? 'Revenu' : 'Dépense'}</span></td>
          <td style="text-align:right;">${fmt(t.amount, project.currency)}</td>
          <td style="text-align:right;"><button class="btn-ghost btn-sm" onclick="deleteTransaction('${project.id}', '${t.id}')">✕</button></td>
        </tr>`
          )
          .join('')}
        </tbody></table></div>`
    }
  `;
}


// --- Tab: Needs ---
async function renderTabNeeds(project, container) {
  const needs = await api.listNeeds(project.id);
  const statusLabel = { to_buy: 'À acheter', ordered: 'Commandé', received: 'Reçu' };
  container.innerHTML = `
    <div style="display:flex; justify-content:flex-end; margin-bottom:16px;">
      <button class="btn btn-gold" onclick="showNewNeedModal('${project.id}')">+ Ajouter un besoin</button>
    </div>
    ${
      needs.length === 0
        ? `<div class="empty-state"><div class="empty-icon">📋</div><h3>Aucun état de besoin</h3><p>Listez ce dont votre activité a besoin.</p></div>`
        : `<div class="table-scroll"><table><thead><tr><th>Élément</th><th>Coût estimé</th><th>Statut</th><th></th></tr></thead><tbody>
        ${needs
          .map(
            (n) => `<tr>
          <td>${escapeHtml(n.label)}</td>
          <td>${fmt(n.estimatedCost, project.currency)}</td>
          <td>
            <select onchange="updateNeedStatus('${project.id}', '${n.id}', this.value)" style="width:auto; padding:5px 8px; font-size:12px;">
              <option value="to_buy" ${n.status === 'to_buy' ? 'selected' : ''}>À acheter</option>
              <option value="ordered" ${n.status === 'ordered' ? 'selected' : ''}>Commandé</option>
              <option value="received" ${n.status === 'received' ? 'selected' : ''}>Reçu</option>
            </select>
          </td>
          <td style="text-align:right;"><button class="btn-ghost btn-sm" onclick="deleteNeed('${project.id}', '${n.id}')">✕</button></td>
        </tr>`
          )
          .join('')}
        </tbody></table></div>`
    }
  `;
}

// --- Tab: AI Chat ---
async function renderTabChat(project, container) {
  const messages = await api.listChat(project.id);
  const health = await api.health().catch(() => ({ aiConfigured: false }));

  container.innerHTML = `
    <div class="chat-wrap">
      <div style="margin-bottom:6px;">
        <span class="ai-mode-badge">${health.aiConfigured ? '● IA connectée' : '● Conseiller local (sans internet)'}</span>
      </div>
      <div class="chat-messages" id="chat-messages">
        ${
          messages.length === 0
            ? `<div class="empty-state" style="padding:30px;"><div class="empty-icon">🤖</div><h3>Assistant IA de ${escapeHtml(project.name)}</h3><p>Posez une question sur vos finances, votre stock ou votre stratégie.</p></div>`
            : messages.map((m) => `<div class="chat-bubble ${m.role}">${escapeHtml(m.content)}</div>`).join('')
        }
      </div>
      <div class="chat-suggestions">
        <span class="chat-suggestion-chip" onclick="sendSuggestion('Que dois-je faire en priorité aujourd\\'hui ?')">Mes priorités</span>
        <span class="chat-suggestion-chip" onclick="sendSuggestion('Quels articles vont bientôt manquer ?')">Risques de rupture</span>
        <span class="chat-suggestion-chip" onclick="sendSuggestion('Qui me doit de l\\'argent ?')">Qui me doit ?</span>
        <span class="chat-suggestion-chip" onclick="sendSuggestion('Analyse mon business plan.')">Mon business plan</span>
        <span class="chat-suggestion-chip" onclick="sendSuggestion('Quelle est ma marge actuelle ?')">Ma marge</span>
      </div>
      <div class="chat-input-row">
        <input type="text" id="chat-input" placeholder="${chatAvailable() ? 'Écrivez votre question…' : "Assistant IA indisponible hors-ligne"}" ${chatAvailable() ? '' : 'disabled'} />
        <button class="btn btn-gold" id="chat-send" ${chatAvailable() ? '' : 'disabled'}>Envoyer</button>
      </div>
    </div>
  `;

  const msgBox = document.getElementById('chat-messages');
  msgBox.scrollTop = msgBox.scrollHeight;

  document.getElementById('chat-send').addEventListener('click', () => sendChatMessage(project.id));
  document.getElementById('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChatMessage(project.id);
  });
}

window.sendSuggestion = (text) => {
  const input = document.getElementById('chat-input');
  if (!input) return;
  input.value = text;
  sendChatMessage(currentProject().id);
};

async function sendChatMessage(projectId) {
  const input = document.getElementById('chat-input');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  input.disabled = true;
  document.getElementById('chat-send').disabled = true;

  const msgBox = document.getElementById('chat-messages');
  msgBox.insertAdjacentHTML('beforeend', `<div class="chat-bubble user">${escapeHtml(text)}</div>`);
  msgBox.insertAdjacentHTML('beforeend', `<div class="chat-bubble assistant" id="chat-typing">…</div>`);
  msgBox.scrollTop = msgBox.scrollHeight;

  try {
    const res = await api.sendChat(projectId, text);
    document.getElementById('chat-typing').outerHTML = `<div class="chat-bubble assistant">${escapeHtml(res.assistantMessage.content)}</div>`;
  } catch {
    document.getElementById('chat-typing')?.remove();
  } finally {
    msgBox.scrollTop = msgBox.scrollHeight;
    if (chatAvailable()) {
      input.disabled = false;
      document.getElementById('chat-send').disabled = false;
      input.focus();
    }
  }
}

// ---------------------------------------------------------------
// About view
// ---------------------------------------------------------------
function renderAboutView() {
  const main = document.getElementById('main-content');
  main.innerHTML = `
    <div class="about-hero">
      <img src="assets/logo.png" alt="NEXORA" />
      <div>
        <h1 class="page-title">NEXORA</h1>
        <div class="page-subtitle">Pilotez tous vos business, un seul endroit.</div>
      </div>
    </div>
    <div class="card" style="max-width:640px;">
      <p style="color:var(--text-muted); line-height:1.7; font-size:14px;">
        NEXORA est une application de gestion multi-entreprises assistée par IA,
        conçue pour l'entrepreneur qui pilote plusieurs activités indépendantes en parallèle :
        finances, marges, stock, états de besoin et stratégie, projet par projet.
      </p>
      <p style="color:var(--text-muted); line-height:1.7; font-size:14px;">
        Fonctionnement hors-ligne pour la saisie et la consultation ; synchronisation
        cloud et assistant IA disponibles en ligne.
      </p>
    </div>
    <div class="legal-footer">
      Développé par Sam Digital Pro Creator © Août 2026 — Tous droits réservés.<br/>
      +242 06 635-5053 — bricesam10@gmail.com
    </div>
  `;
}

// ---------------------------------------------------------------
// Modals: project CRUD
// ---------------------------------------------------------------
function showNewProjectModal() {
  openModal(`
    <h3>Nouveau projet</h3>
    <div class="form-group">
      <label>Nom du projet</label>
      <input type="text" id="np-name" placeholder="Ex : Quincaillerie Centrale" />
    </div>
    <div class="form-group">
      <label>Type d'activité <span style="color:var(--text-faint); font-weight:400;">(adapte les questions du business plan)</span></label>
      <select id="np-template">
        ${Object.entries(NexoraPlan.TEMPLATES).map(([k, t]) => `<option value="${k}">${t.icon} ${t.label}</option>`).join('')}
      </select>
    </div>
    <div class="form-group">
      <label>Catégorie (libre)</label>
      <input type="text" id="np-category" placeholder="Ex : Commerce, Agriculture, Mécanique…" />
    </div>
    <div class="form-group">
      <label>Devise</label>
      <input type="text" id="np-currency" value="FCFA" />
    </div>
    <div class="form-group">
      <label>Icône</label>
      <div class="icon-picker" id="np-icon-picker">
        ${ICONS.map((ic, idx) => `<button type="button" data-icon="${ic}" class="${idx === 0 ? 'selected' : ''}">${ic}</button>`).join('')}
      </div>
    </div>
    <div class="form-group">
      <label>Couleur</label>
      <div class="icon-picker" id="np-color-picker">
        ${COLORS.map((c, idx) => `<button type="button" data-color="${c}" style="background:${c}${idx === 0 ? '; outline:2px solid #fff' : ''}"></button>`).join('')}
      </div>
    </div>
    <label class="check-row"><input type="checkbox" id="np-wizard" checked /> Lancer l'assistant business plan maintenant <span>(recommandé)</span></label>
    <div class="modal-actions">
      <button class="btn-ghost" onclick="closeModal()">Annuler</button>
      <button class="btn btn-gold" id="np-submit">Créer le projet</button>
    </div>
  `);

  let selectedIcon = ICONS[0];
  let selectedColor = COLORS[0];
  document.querySelectorAll('#np-icon-picker button').forEach((b) =>
    b.addEventListener('click', () => {
      document.querySelectorAll('#np-icon-picker button').forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
      selectedIcon = b.dataset.icon;
    })
  );
  document.querySelectorAll('#np-color-picker button').forEach((b) =>
    b.addEventListener('click', () => {
      document.querySelectorAll('#np-color-picker button').forEach((x) => (x.style.outline = 'none'));
      b.style.outline = '2px solid #fff';
      selectedColor = b.dataset.color;
    })
  );

  document.getElementById('np-submit').addEventListener('click', async () => {
    const name = document.getElementById('np-name').value.trim();
    if (!name) return toast('Le nom du projet est requis.', true);
    try {
      const tpl = document.getElementById('np-template').value;
      const wantWizard = document.getElementById('np-wizard').checked;
      const created = await api.createProject({
        name,
        template: tpl,
        category: document.getElementById('np-category').value.trim() || NexoraPlan.TEMPLATES[tpl].label.split(' / ')[0],
        currency: document.getElementById('np-currency').value.trim() || 'FCFA',
        icon: selectedIcon,
        color: selectedColor,
      });
      closeModal();
      toast('Projet créé.');
      await refreshProjects();
      if (wantWizard && created) { startPlanWizardFor(created.id); return; }
      render();
    } catch {}
  });
}

function showEditProjectModal(id) {
  const p = state.projects.find((x) => x.id === id);
  openModal(`
    <h3>Modifier le projet</h3>
    <div class="form-group"><label>Nom</label><input type="text" id="ep-name" value="${escapeAttr(p.name)}" /></div>
    <div class="form-group"><label>Catégorie</label><input type="text" id="ep-category" value="${escapeAttr(p.category)}" /></div>
    <div class="form-group"><label>Devise</label><input type="text" id="ep-currency" value="${escapeAttr(p.currency)}" /></div>
    <div class="modal-actions">
      <button class="btn-ghost" onclick="closeModal()">Annuler</button>
      <button class="btn btn-gold" id="ep-submit">Enregistrer</button>
    </div>
  `);
  document.getElementById('ep-submit').addEventListener('click', async () => {
    try {
      await api.updateProject(id, {
        name: document.getElementById('ep-name').value.trim(),
        category: document.getElementById('ep-category').value.trim(),
        currency: document.getElementById('ep-currency').value.trim(),
      });
      closeModal();
      toast('Projet mis à jour.');
      await refreshProjects();
      render();
    } catch {}
  });
}

window.archiveProject = async (id) => {
  try {
    await api.updateProject(id, { archived: true });
    toast('Projet archivé.');
    state.view = 'global';
    await refreshProjects();
    render();
  } catch {}
};

window.confirmDeleteProject = (id) => {
  const p = state.projects.find((x) => x.id === id);
  openModal(`
    <h3>Supprimer "${escapeHtml(p.name)}" ?</h3>
    <p style="color:var(--text-muted); font-size:13.5px;">Cette action supprime définitivement toutes les données du projet (finances, stock, besoins, historique IA). Elle est irréversible.</p>
    <div class="modal-actions">
      <button class="btn-ghost" onclick="closeModal()">Annuler</button>
      <button class="btn btn-danger" id="del-submit">Supprimer définitivement</button>
    </div>
  `);
  document.getElementById('del-submit').addEventListener('click', async () => {
    try {
      await api.deleteProject(id);
      closeModal();
      toast('Projet supprimé.');
      state.view = 'global';
      await refreshProjects();
      render();
    } catch {}
  });
};

// ---------------------------------------------------------------
// Modals: transactions / stock / needs
// ---------------------------------------------------------------
function showNewTransactionModal(projectId) {
  openModal(`
    <h3>Nouvelle transaction</h3>
    <div class="form-group">
      <label>Type</label>
      <select id="tx-type"><option value="income">Revenu</option><option value="expense">Dépense</option></select>
    </div>
    <div class="form-group"><label>Libellé</label><input type="text" id="tx-label" placeholder="Ex : Vente de pièces détachées" /></div>
    <div class="form-row">
      <div class="form-group"><label>Montant</label><input type="number" id="tx-amount" placeholder="0" /></div>
      <div class="form-group"><label>Catégorie</label><input type="text" id="tx-category" placeholder="Ex : Vente, Achat, Transport…" /></div>
    </div>
    <div class="form-group"><label>Date</label><input type="date" id="tx-date" value="${new Date().toISOString().slice(0, 10)}" /></div>
    <div class="modal-actions">
      <button class="btn-ghost" onclick="closeModal()">Annuler</button>
      <button class="btn btn-gold" id="tx-submit">Enregistrer</button>
    </div>
  `);
  document.getElementById('tx-submit').addEventListener('click', async () => {
    const amount = Number(document.getElementById('tx-amount').value);
    const label = document.getElementById('tx-label').value.trim();
    if (!label || !amount) return toast('Libellé et montant sont requis.', true);
    try {
      await api.createTransaction(projectId, {
        type: document.getElementById('tx-type').value,
        label,
        amount,
        category: document.getElementById('tx-category').value.trim() || 'Divers',
        date: document.getElementById('tx-date').value,
      });
      closeModal();
      toast('Transaction enregistrée.');
      await refreshProjects();
      renderProjectTab();
    } catch {}
  });
}

window.deleteTransaction = async (projectId, txId) => {
  try {
    await api.deleteTransaction(projectId, txId);
    toast('Transaction supprimée.');
    await refreshProjects();
    renderProjectTab();
  } catch {}
};

function showNewStockModal(projectId) {
  openModal(`
    <h3>Nouvel article de stock</h3>
    <div class="form-group"><label>Nom de l'article</label><input type="text" id="st-name" placeholder="Ex : Huile moteur 5W30" /></div>
    <div class="form-row">
      <div class="form-group"><label>Quantité initiale</label><input type="number" id="st-qty" value="0" /></div>
      <div class="form-group"><label>Seuil d'alerte</label><input type="number" id="st-threshold" value="0" /></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label>Prix d'achat (unitaire)</label><input type="number" id="st-buy" value="0" /></div>
      <div class="form-group"><label>Prix de vente (unitaire)</label><input type="number" id="st-sell" value="0" /></div>
    </div>
    <div class="form-group"><label>Fournisseur (optionnel)</label><input type="text" id="st-supplier" /></div>
    <div class="modal-actions">
      <button class="btn-ghost" onclick="closeModal()">Annuler</button>
      <button class="btn btn-gold" id="st-submit">Ajouter</button>
    </div>
  `);
  document.getElementById('st-submit').addEventListener('click', async () => {
    const name = document.getElementById('st-name').value.trim();
    if (!name) return toast("Le nom de l'article est requis.", true);
    try {
      await api.createStock(projectId, {
        name,
        quantity: document.getElementById('st-qty').value,
        alertThreshold: document.getElementById('st-threshold').value,
        buyPrice: document.getElementById('st-buy').value,
        sellPrice: document.getElementById('st-sell').value,
        supplier: document.getElementById('st-supplier').value.trim(),
      });
      closeModal();
      toast('Article ajouté.');
      await refreshProjects();
      renderProjectTab();
    } catch {}
  });
}

window.deleteStockItem = async (projectId, itemId) => {
  try {
    await api.deleteStock(projectId, itemId);
    toast('Article supprimé.');
    await refreshProjects();
    renderProjectTab();
  } catch {}
};

window.showStockMovementModal = (projectId, itemId, type) => {
  openModal(`
    <h3>${type === 'in' ? 'Entrée de stock' : 'Sortie de stock'}</h3>
    <div class="form-group"><label>Quantité</label><input type="number" id="mv-qty" placeholder="0" /></div>
    <div class="form-group"><label>Motif (optionnel)</label><input type="text" id="mv-reason" placeholder="Ex : Réapprovisionnement, Vente comptoir…" /></div>
    <div class="modal-actions">
      <button class="btn-ghost" onclick="closeModal()">Annuler</button>
      <button class="btn btn-gold" id="mv-submit">Valider</button>
    </div>
  `);
  document.getElementById('mv-submit').addEventListener('click', async () => {
    const qty = Number(document.getElementById('mv-qty').value);
    if (!qty || qty <= 0) return toast('Quantité invalide.', true);
    try {
      await api.moveStock(projectId, itemId, { type, quantity: qty, reason: document.getElementById('mv-reason').value.trim() });
      closeModal();
      toast('Mouvement de stock enregistré.');
      await refreshProjects();
      renderProjectTab();
    } catch {}
  });
};

function showNewNeedModal(projectId) {
  openModal(`
    <h3>Nouvel état de besoin</h3>
    <div class="form-group"><label>Élément nécessaire</label><input type="text" id="nd-label" placeholder="Ex : Pièce moteur, palette de bois…" /></div>
    <div class="form-group"><label>Coût estimé</label><input type="number" id="nd-cost" value="0" /></div>
    <div class="modal-actions">
      <button class="btn-ghost" onclick="closeModal()">Annuler</button>
      <button class="btn btn-gold" id="nd-submit">Ajouter</button>
    </div>
  `);
  document.getElementById('nd-submit').addEventListener('click', async () => {
    const label = document.getElementById('nd-label').value.trim();
    if (!label) return toast('Le libellé est requis.', true);
    try {
      await api.createNeed(projectId, { label, estimatedCost: document.getElementById('nd-cost').value });
      closeModal();
      toast('Besoin ajouté.');
      renderProjectTab();
    } catch {}
  });
}

window.updateNeedStatus = async (projectId, needId, status) => {
  try {
    await api.updateNeed(projectId, needId, { status });
    toast('Statut mis à jour.');
  } catch {}
};

window.deleteNeed = async (projectId, needId) => {
  try {
    await api.deleteNeed(projectId, needId);
    toast('Besoin supprimé.');
    renderProjectTab();
  } catch {}
};

// ---------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = String(str ?? '');
  return div.innerHTML;
}
function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

// Expose functions used inline in generated HTML
window.showNewProjectModal = showNewProjectModal;
window.showEditProjectModal = showEditProjectModal;
window.showNewTransactionModal = showNewTransactionModal;
window.showNewStockModal = showNewStockModal;
window.showNewNeedModal = showNewNeedModal;
window.closeModal = closeModal;
window.openProject = openProject;
window.state = state;
window.renderProjectTab = renderProjectTab;

// ---------------------------------------------------------------
// Render dispatcher + bootstrap
// ---------------------------------------------------------------
async function refreshProjects() {
  try {
    state.projects = await api.listProjects();
  } catch {
    state.projects = state.projects || [];
  }
}

function render() {
  renderSidebarNav();
  if (state.view === 'global') renderGlobalDashboard();
  else if (state.view === 'project') renderProjectView();
  else if (state.view === 'about') renderAboutView();
  else if (state.view === 'settings') renderSettingsView();
}

async function bootstrap() {
  updateNetworkStatus();
  if (IS_NATIVE && !window.nexoraLocalApi && !getServerUrl()) {
    showServerSetupModal(true);
    return;
  }
  await refreshProjects();
  render();
}

function showServerSetupModal(isFirstRun = false) {
  openModal(`
    <h3>${isFirstRun ? 'Bienvenue sur NEXORA' : 'Adresse du serveur'}</h3>
    <p style="color:var(--text-muted); font-size:13px; line-height:1.6;">
      Sur mobile, NEXORA se connecte à votre serveur NEXORA (celui lancé sur votre PC avec l'application,
      sur le même Wi-Fi, ou déployé dans le cloud). Entrez son adresse ci-dessous.
    </p>
    <div class="form-group">
      <label>Adresse du serveur</label>
      <input type="text" id="srv-url" placeholder="http://192.168.1.20:4287" value="${escapeAttr(getServerUrl())}" />
    </div>
    <div class="modal-actions">
      ${isFirstRun ? '' : '<button class="btn-ghost" onclick="closeModal()">Annuler</button>'}
      <button class="btn btn-gold" id="srv-submit">Se connecter</button>
    </div>
  `);
  document.getElementById('srv-submit').addEventListener('click', () => {
    const url = document.getElementById('srv-url').value.trim();
    if (!url) return toast('Adresse requise.', true);
    setServerUrl(url);
    location.reload();
  });
}
window.showServerSetupModal = showServerSetupModal;

// Le conseiller local (mobile) fonctionne sans internet ; sur PC, le chat a besoin du serveur joignable.
function chatAvailable() { return state.online || Boolean(window.nexoraLocalApi); }

function healthClass(score) { return score === null || score === undefined ? 'none' : score >= 70 ? 'good' : score >= 45 ? 'mid' : 'low'; }

// Attend que tous les scripts (plan-ui.js, features.js) soient chargés avant de démarrer
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
else bootstrap();
