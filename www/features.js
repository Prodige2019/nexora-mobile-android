// ============================================================
// NEXORA — features.js
// Briefing du jour, saisie rapide en français, caisse (vente rapide),
// stock prévisionnel, crédits & dettes (relance WhatsApp), inventaire,
// objectif mensuel, paramètres & sauvegarde.
// ============================================================

const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgoIso = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoLocal(d); };

// ---------------------------------------------------------------
// Briefing du jour + comparatif (vue d'ensemble)
// ---------------------------------------------------------------
function renderBriefing(b) {
  const z = document.getElementById('briefing-zone');
  if (!z) return;
  const cur = (state.projects[0] || {}).currency || 'FCFA';
  const k = b.kpi;
  const cmp = b.comparison;
  const active = cmp.filter((c) => c.revenue || c.expense).sort((a, c) => (c.revenue + c.expense) - (a.revenue + a.expense)).slice(0, 6);
  const chart = active.length
    ? NexoraPlan.svgBars(active.map((c) => (c.name.length > 11 ? c.name.slice(0, 10) + '…' : c.name)), [
        { name: 'Revenus du mois', color: '#3fbf7f', values: active.map((c) => c.revenue) },
        { name: 'Dépenses du mois', color: '#e5533d', values: active.map((c) => c.expense) },
      ], { h: 200 })
    : '<div style="color:var(--text-faint); font-size:13px; padding:18px 0;">Aucune opération ce mois-ci pour le moment.</div>';

  z.innerHTML = `
    <div class="grid grid-4">
      <div class="card card-metric"><div class="metric-label">Bénéfice cumulé</div><div class="metric-value ${k.balance >= 0 ? 'positive' : 'negative'}">${fmt(k.balance, cur)}</div><div class="metric-sub">Tous projets, toutes périodes</div></div>
      <div class="card card-metric"><div class="metric-label">Ventes du mois</div><div class="metric-value positive">${fmt(k.monthRevenue, cur)}</div><div class="metric-sub">Dépenses : ${fmt(k.monthExpense, cur)}</div></div>
      <div class="card card-metric"><div class="metric-label">À encaisser</div><div class="metric-value">${fmt(k.receivable, cur)}</div><div class="metric-sub">Crédits clients en cours</div></div>
      <div class="card card-metric"><div class="metric-label">À payer</div><div class="metric-value ${k.payable > 0 ? 'warn-text' : ''}">${fmt(k.payable, cur)}</div><div class="metric-sub">Dettes fournisseurs</div></div>
    </div>
    <div class="grid grid-2" style="margin-top:16px;">
      <div class="card">
        <div class="card-head"><div class="metric-label">☀️ Briefing du jour</div><span class="metric-sub">${b.items.length} point${b.items.length > 1 ? 's' : ''}</span></div>
        ${b.items.length === 0
          ? '<div class="brief-ok">✅ Tout est en ordre. Aucune alerte sur vos projets.</div>'
          : b.items.slice(0, 9).map((it) => `
            <div class="brief-item ${it.level}" data-pid="${it.projectId}" data-tab="${it.tab}">
              <span class="bi-icon">${it.icon}</span>
              <div><div class="bi-proj">${escapeHtml(it.projectName)}</div><div class="bi-text">${escapeHtml(it.text)}</div></div>
            </div>`).join('')}
      </div>
      <div class="card">
        <div class="metric-label" style="margin-bottom:6px;">Comparatif de vos projets — ce mois</div>
        ${chart}
        <div class="cmp-health">${cmp.slice(0, 8).map((c) => `<span class="cmp-chip" title="Score de santé"><i style="background:${c.color}"></i>${escapeHtml(c.name)} <b class="${healthClass(c.health)}-text">${c.health === null ? '—' : c.health}</b></span>`).join('')}${cmp.length > 8 ? `<span class="cmp-chip">+ ${cmp.length - 8} autres projets</span>` : ''}</div>
      </div>
    </div>`;
  z.querySelectorAll('.brief-item').forEach((el) => el.addEventListener('click', () => openProject(el.dataset.pid, el.dataset.tab)));
}

// ---------------------------------------------------------------
// Saisie rapide en langage naturel (100 % locale, sans IA)
// "vente ciment 25000" · "carburant 15k hier" · "3 sacs ciment à 7500" · "loyer 120 000"
// ---------------------------------------------------------------
const QE_CATEGORIES = [
  ['Ventes', /vente|vendu|client|encaiss|recette/i],
  ['Achat marchandises', /achat|achet|march|stock|fournisseur|approvision|pièce|piece/i],
  ['Loyer', /loyer/i],
  ['Salaires', /salaire|paie\b|ouvrier|employ|main[- ]d/i],
  ['Transport', /transport|carburant|essence|gasoil|gazole|taxi|livraison|fret|déplacement|deplacement/i],
  ['Énergie & eau', /électricité|electricite|\beau\b|snel|sne\b|courant|gaz\b/i],
  ['Communication', /internet|téléphone|telephone|unités|unites|forfait|pub\b|affiche|marketing|crédit tel/i],
  ['Réparation & entretien', /réparation|reparation|entretien|maintenance/i],
  ['Impôts & taxes', /imp[ôo]t|taxe|patente|douane/i],
];
const QE_INCOME = /\b(vente|ventes|vendu|vendus|vendue|encaiss\w*|re[cç]u|re[cç]us|rentr[ée]e|gagn\w*|revenu|recette)\b|^\s*\+/i;
const QE_EXPENSE = /\b(d[ée]pense|achat|achet\w*|pay[ée]s?|paiement|loyer|salaire|carburant|essence|transport|facture|sortie|r[ée]paration|taxe|imp[ôo]t)\b|^\s*-/i;

function qeEvalToken(m) {
  const g1 = m[1], suf = (m[2] || '').toLowerCase();
  let val;
  if (/[ .\u00a0\u202f]\d{3}/.test(g1) && /^\d{1,3}([ .\u00a0\u202f]\d{3})+(,\d+)?$/.test(g1)) val = parseFloat(g1.replace(/[ .\u00a0\u202f]/g, '').replace(',', '.'));
  else val = parseFloat(g1.replace(',', '.'));
  if (suf === 'k' || suf === 'mille') val *= 1000;
  else if (suf === 'm' || suf.startsWith('million')) val *= 1e6;
  return val;
}

function parseQuick(input) {
  let t = ' ' + input.trim() + ' ';
  let date = isoLocal(new Date());
  if (/\bavant[- ]hier\b/i.test(t)) { date = daysAgoIso(2); t = t.replace(/\bavant[- ]hier\b/i, ' '); }
  else if (/\bhier\b/i.test(t)) { date = daysAgoIso(1); t = t.replace(/\bhier\b/i, ' '); }
  else if (/\baujourd['’]?hui\b/i.test(t)) t = t.replace(/\baujourd['’]?hui\b/i, ' ');
  const dm = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (dm) {
    const y = dm[3] ? (dm[3].length === 2 ? 2000 + Number(dm[3]) : Number(dm[3])) : new Date().getFullYear();
    const d = new Date(y, Number(dm[2]) - 1, Number(dm[1]));
    if (!isNaN(d)) date = isoLocal(d);
    t = t.replace(dm[0], ' ');
  }
  t = t.replace(/\b(fcfa|f\s?cfa|xaf|francs?|frs?)\b/gi, ' ');

  const re = /(\d{1,3}(?:[ .\u00a0\u202f]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)\s*(k\b|mille\b|millions?\b|m\b)?/gi;
  const toks = [];
  let m;
  while ((m = re.exec(t))) toks.push({ i: m.index, end: m.index + m[0].length, val: qeEvalToken(m), raw: m[0], suffix: m[2] });

  let amount = 0, label = t;
  let used = null;
  for (let k = 0; k < toks.length - 1; k++) {
    const a = toks[k], b = toks[k + 1];
    const mm = t.slice(a.end, b.i).match(/^\s*(?:([\p{L}'’ -]+?)\s+)?(?:à|a|@|x|×)\s*$/iu);
    if (mm && Number.isInteger(a.val) && !a.suffix && a.val < 10000) {
      amount = a.val * b.val;
      const words = (mm[1] || '').trim();
      label = words ? `${t.slice(0, a.i)} ${a.val} ${words} ${t.slice(b.end)}` : `${t.slice(0, a.i)} ${t.slice(b.end)} (×${a.val})`;
      used = true; break;
    }
  }
  if (!used && toks.length) {
    const big = toks.reduce((x, y) => (y.val > x.val ? y : x));
    amount = big.val;
    label = t.slice(0, big.i) + ' ' + t.slice(big.end);
  }
  label = label.replace(/^[\s+\-–:,;]+|[\s+\-–:,;]+$/g, '').replace(/\s+/g, ' ').replace(/\s+(le|du|au|à|de|d['’])$/i, '');
  if (!label) label = input.trim();
  label = label.charAt(0).toUpperCase() + label.slice(1);

  const type = QE_INCOME.test(input) ? 'income' : 'expense';
  let category = type === 'income' ? 'Ventes' : 'Divers';
  for (const [cat, rx] of QE_CATEGORIES) if (rx.test(input)) { category = cat; if (!(type === 'expense' && cat === 'Ventes')) break; }
  if (type === 'expense' && category === 'Ventes') category = 'Divers';
  return { type, label, category, amount: Math.round(amount * 100) / 100, date };
}

function initQuickEntry(project) {
  const input = document.getElementById('qe-input');
  const go = () => {
    const text = input.value.trim();
    if (!text) return;
    showQuickConfirm(project, parseQuick(text));
  };
  document.getElementById('qe-go').addEventListener('click', go);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
}

function showQuickConfirm(project, r) {
  openModal(`
    <h3>⚡ Confirmer l'opération</h3>
    <p style="color:var(--text-muted); font-size:13px; margin-top:-6px;">NEXORA a compris ceci — corrigez si besoin :</p>
    <div class="form-row">
      <div class="form-group"><label>Type</label>
        <select id="qc-type"><option value="income" ${r.type === 'income' ? 'selected' : ''}>Revenu (entrée)</option><option value="expense" ${r.type === 'expense' ? 'selected' : ''}>Dépense (sortie)</option></select></div>
      <div class="form-group"><label>Montant (${escapeHtml(project.currency)})</label><input type="number" id="qc-amount" min="0" step="any" value="${r.amount || ''}" placeholder="0" /></div>
    </div>
    <div class="form-group"><label>Libellé</label><input type="text" id="qc-label" value="${escapeAttr(r.label)}" /></div>
    <div class="form-row">
      <div class="form-group"><label>Catégorie</label><input type="text" id="qc-cat" value="${escapeAttr(r.category)}" list="qc-cats" /><datalist id="qc-cats">${[...QE_CATEGORIES.map((c) => c[0]), 'Divers'].map((c) => `<option value="${c}">`).join('')}</datalist></div>
      <div class="form-group"><label>Date</label><input type="date" id="qc-date" value="${r.date}" /></div>
    </div>
    <div class="modal-actions"><button class="btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-gold" id="qc-ok">Enregistrer</button></div>`);
  document.getElementById('qc-ok').addEventListener('click', async () => {
    const amount = Number(document.getElementById('qc-amount').value);
    const label = document.getElementById('qc-label').value.trim();
    if (!(amount > 0)) return toast('Indiquez un montant.', true);
    if (!label) return toast('Indiquez un libellé.', true);
    try {
      await api.createTransaction(project.id, { type: document.getElementById('qc-type').value, label, category: document.getElementById('qc-cat').value.trim() || 'Divers', amount, date: document.getElementById('qc-date').value });
      closeModal(); toast('Opération enregistrée.');
      const qe = document.getElementById('qe-input'); if (qe) qe.value = '';
      await refreshProjects(); renderSidebarNav(); renderProjectTab();
    } catch {}
  });
  setTimeout(() => document.getElementById('qc-amount')?.focus(), 50);
}

// ---------------------------------------------------------------
// Objectif mensuel
// ---------------------------------------------------------------
window.showGoalModal = (projectId, current) => {
  openModal(`
    <h3>🎯 Objectif de ventes mensuel</h3>
    <p style="color:var(--text-muted); font-size:13px; margin-top:-6px;">Combien voulez-vous encaisser par mois ? NEXORA suivra votre avancement et prévoira votre fin de mois.</p>
    <div class="form-group"><label>Objectif (${escapeHtml(currentProject().currency)} / mois)</label><input type="number" id="goal-v" min="0" step="any" value="${current || ''}" /></div>
    <div class="modal-actions"><button class="btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-gold" id="goal-ok">Enregistrer</button></div>`);
  document.getElementById('goal-ok').addEventListener('click', async () => {
    try { await api.updateProject(projectId, { monthlyGoal: Number(document.getElementById('goal-v').value) || 0 }); closeModal(); await refreshProjects(); renderProjectTab(); } catch {}
  });
};

// ---------------------------------------------------------------
// Onglet Stock : prévision de rupture, caisse, réapprovisionnement, inventaire
// ---------------------------------------------------------------
async function renderTabStock(project, container) {
  const [data, inv] = await Promise.all([api.listStock(project.id), api.listInventories(project.id).catch(() => [])]);
  const cur = project.currency;
  const v = data.valuation;
  const needRestock = data.items.some((i) => i.forecast && i.forecast.status !== 'ok' && i.forecast.reorderQty > 0);
  const autonomy = (i) => {
    const f = i.forecast || {};
    if (f.status === 'rupture') return '<span class="row-danger-text">Rupture</span>';
    if (f.daysLeft === null || f.daysLeft === undefined) return '<span style="color:var(--text-faint)">— <small>pas de ventes</small></span>';
    const cls = f.status === 'critique' ? 'row-danger-text' : f.status === 'attention' ? 'warn-text' : '';
    return `<span class="${cls}">~${f.daysLeft} j</span>`;
  };
  container.innerHTML = `
    <div class="grid grid-4" style="margin-bottom:16px;">
      <div class="card card-metric"><div class="metric-label">Valeur d'achat</div><div class="metric-value">${fmt(v.buyValue, cur)}</div></div>
      <div class="card card-metric"><div class="metric-label">Valeur de vente</div><div class="metric-value">${fmt(v.sellValue, cur)}</div></div>
      <div class="card card-metric"><div class="metric-label">💤 Capital dormant</div><div class="metric-value ${v.dormantValue > 0 ? 'warn-text' : ''}">${fmt(v.dormantValue, cur)}</div><div class="metric-sub">Invendu depuis 60 jours</div></div>
      <div class="card card-metric"><div class="metric-label">Réapprovisionnement</div><div class="metric-value">${fmt(data.restockCost, cur)}</div><div class="metric-sub">pour éviter les ruptures</div></div>
    </div>
    <div style="display:flex; justify-content:flex-end; gap:10px; flex-wrap:wrap; margin-bottom:16px;">
      ${data.items.length ? `<button class="btn-ghost" onclick="showInventoryModal('${project.id}')">📋 Faire un inventaire</button>` : ''}
      ${needRestock ? `<button class="btn-ghost" onclick="restockAll('${project.id}')">🛒 Générer les achats</button>` : ''}
      <button class="btn btn-gold" onclick="showNewStockModal('${project.id}')">+ Ajouter un article</button>
    </div>
    ${data.items.length === 0
      ? `<div class="empty-state"><div class="empty-icon">📦</div><h3>Stock vide</h3><p>Ajoutez vos articles : NEXORA calculera pour chacun combien de jours il vous reste et quand recommander.</p></div>`
      : `<div class="table-scroll"><table><thead><tr><th>Article</th><th>Qté</th><th>Autonomie</th><th>Seuil</th><th>Prix achat</th><th>Prix vente</th><th>Marge</th><th></th></tr></thead><tbody>
      ${data.items.map((i) => {
        const marge = i.sellPrice > 0 ? Math.round(((i.sellPrice - i.buyPrice) / i.sellPrice) * 100) : null;
        return `<tr>
          <td>${escapeHtml(i.name)}${i.forecast && i.forecast.dormant ? ' <span class="tag tag-dormant" title="Aucune sortie depuis plus de 60 jours">💤 dormant</span>' : ''}${i.supplier ? `<div class="sub-line">${escapeHtml(i.supplier)}</div>` : ''}</td>
          <td class="${i.quantity <= i.alertThreshold ? 'row-danger-text' : ''}">${i.quantity}${i.quantity <= i.alertThreshold ? ' ⚠' : ''}</td>
          <td>${autonomy(i)}${i.forecast && i.forecast.reorderQty > 0 && i.forecast.status !== 'ok' ? `<div class="sub-line">commander ~${i.forecast.reorderQty}</div>` : ''}</td>
          <td>${i.alertThreshold}</td>
          <td>${fmt(i.buyPrice, cur)}</td>
          <td>${fmt(i.sellPrice, cur)}</td>
          <td>${marge === null ? '—' : `<span class="${marge >= 25 ? '' : marge >= 10 ? 'warn-text' : 'row-danger-text'}">${marge}%</span>`}</td>
          <td style="text-align:right; white-space:nowrap;">
            <button class="btn btn-gold btn-sm" ${i.quantity <= 0 ? 'disabled' : ''} onclick="showSaleModal('${project.id}', '${i.id}')">💰 Vendre</button>
            <button class="btn-ghost btn-sm" onclick="showStockMovementModal('${project.id}', '${i.id}', 'in')">+ Entrée</button>
            <button class="btn-ghost btn-sm" onclick="showStockMovementModal('${project.id}', '${i.id}', 'out')">− Sortie</button>
            <button class="btn-ghost btn-sm" onclick="deleteStockItem('${project.id}', '${i.id}')">✕</button>
          </td></tr>`;
      }).join('')}
      </tbody></table></div>`}
    ${inv.length ? `<div class="section-title">Derniers inventaires</div>
      <div class="table-scroll"><table><thead><tr><th>Date</th><th>Période</th><th>Articles comptés</th><th>Écarts</th><th>Note</th></tr></thead><tbody>
      ${inv.slice(0, 5).map((x) => { const gaps = x.lines.filter((l) => l.diff !== 0); return `<tr><td>${new Date(x.date).toLocaleDateString('fr-FR')}</td><td>${{ monthly: 'Mensuel', quarterly: 'Trimestriel', yearly: 'Annuel' }[x.period]}</td><td>${x.lines.length}</td><td class="${gaps.length ? 'row-danger-text' : ''}">${gaps.length ? gaps.map((l) => `${escapeHtml(l.itemName)} (${l.diff > 0 ? '+' : ''}${l.diff})`).join(', ') : 'Aucun écart ✓'}</td><td>${escapeHtml(x.note || '—')}</td></tr>`; }).join('')}
      </tbody></table></div>` : ''}
  `;
}

window.restockAll = async (projectId) => {
  try {
    const r = await api.restockNeeds(projectId);
    toast(r.created ? `${r.created} achat(s) ajouté(s) aux états de besoin (≈ ${fmt(r.total, currentProject().currency)}).` : 'Rien de nouveau à ajouter : vos besoins de réapprovisionnement sont déjà listés.');
    if (r.created) { state.currentTab = 'needs'; renderProjectTab(); }
  } catch {}
};

// --- Caisse : vente rapide (stock + trésorerie + marge réelle) ---
window.showSaleModal = async (projectId, itemId) => {
  const project = currentProject();
  const data = await api.listStock(projectId);
  const it = data.items.find((x) => x.id === itemId);
  if (!it) return;
  const cur = project.currency;
  openModal(`
    <h3>💰 Vendre — ${escapeHtml(it.name)}</h3>
    <p style="color:var(--text-muted); font-size:13px; margin-top:-6px;">En stock : <b>${it.quantity}</b> · coût d'achat ${fmt(it.buyPrice, cur)}</p>
    <div class="form-row">
      <div class="form-group"><label>Quantité</label><input type="number" id="sl-qty" min="1" max="${it.quantity}" step="any" value="1" /></div>
      <div class="form-group"><label>Prix unitaire (${escapeHtml(cur)})</label><input type="number" id="sl-price" min="0" step="any" value="${it.sellPrice}" /></div>
    </div>
    <div class="sale-total" id="sl-total"></div>
    <div class="form-group"><label>Paiement</label>
      <div class="seg" id="sl-pay"><button type="button" class="selected" data-v="paid">Payé comptant</button><button type="button" data-v="credit">À crédit</button></div>
    </div>
    <div id="sl-credit" class="hidden">
      <div class="form-row">
        <div class="form-group"><label>Nom du client</label><input type="text" id="sl-cust" placeholder="Ex : Jean M." /></div>
        <div class="form-group"><label>Téléphone (WhatsApp)</label><input type="tel" id="sl-phone" placeholder="06 123 45 67" /></div>
      </div>
      <div class="form-group"><label>Date limite de paiement</label><input type="date" id="sl-due" /></div>
    </div>
    <div class="modal-actions"><button class="btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-gold" id="sl-ok">Valider la vente</button></div>`);
  let paid = true;
  const upd = () => {
    const q = Number(document.getElementById('sl-qty').value) || 0, p = Number(document.getElementById('sl-price').value) || 0;
    const total = q * p, margin = total - q * it.buyPrice;
    document.getElementById('sl-total').innerHTML = `Total <b>${fmt(total, cur)}</b> · marge <b style="color:${margin >= 0 ? 'var(--success)' : 'var(--danger)'}">${fmt(margin, cur)}</b>${total > 0 ? ` (${Math.round((margin / total) * 100)}%)` : ''}`;
  };
  ['sl-qty', 'sl-price'].forEach((id) => document.getElementById(id).addEventListener('input', upd));
  upd();
  document.querySelectorAll('#sl-pay button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#sl-pay button').forEach((x) => x.classList.remove('selected'));
    b.classList.add('selected'); paid = b.dataset.v === 'paid';
    document.getElementById('sl-credit').classList.toggle('hidden', paid);
  }));
  document.getElementById('sl-ok').addEventListener('click', async () => {
    try {
      const r = await api.stockSale(projectId, itemId, {
        quantity: Number(document.getElementById('sl-qty').value), unitPrice: Number(document.getElementById('sl-price').value), paid,
        customer: document.getElementById('sl-cust').value, phone: document.getElementById('sl-phone').value, dueDate: document.getElementById('sl-due').value,
      });
      closeModal();
      toast(paid ? `Vente enregistrée : +${fmt(r.total, cur)} (marge ${fmt(r.margin, cur)}).` : `Vente à crédit enregistrée : ${fmt(r.total, cur)} à encaisser.`);
      await refreshProjects(); renderSidebarNav(); renderProjectTab();
    } catch {}
  });
};

// --- Inventaire ---
window.showInventoryModal = async (projectId) => {
  const lines = await api.inventoryTemplate(projectId);
  if (!lines.length) return toast('Aucun article à inventorier.', true);
  openModal(`
    <h3>📋 Inventaire</h3>
    <p style="color:var(--text-muted); font-size:13px; margin-top:-6px;">Comptez physiquement chaque article et saisissez la quantité réelle. Les écarts sont calculés automatiquement.</p>
    <div class="form-group"><label>Type d'inventaire</label>
      <select id="inv-period"><option value="monthly">Mensuel</option><option value="quarterly">Trimestriel</option><option value="yearly">Annuel</option></select></div>
    <div class="inv-lines">
      ${lines.map((l, i) => `<div class="inv-line"><span class="inv-name">${escapeHtml(l.itemName)}<small>théorique : ${l.expectedQty}</small></span>
        <input type="number" min="0" step="any" data-i="${i}" value="${l.expectedQty}" /><span class="inv-diff" id="inv-d-${i}">0</span></div>`).join('')}
    </div>
    <div class="form-group" style="margin-top:12px;"><label>Note (facultatif)</label><input type="text" id="inv-note" placeholder="Ex : casse constatée sur 2 sacs" /></div>
    <label class="check-row"><input type="checkbox" id="inv-apply" checked /> Corriger automatiquement les quantités du stock <span>selon mon comptage</span></label>
    <div class="modal-actions"><button class="btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-gold" id="inv-ok">Enregistrer l'inventaire</button></div>`);
  document.querySelectorAll('.inv-line input').forEach((inp) => inp.addEventListener('input', () => {
    const i = Number(inp.dataset.i), d = (Number(inp.value) || 0) - lines[i].expectedQty, el = document.getElementById('inv-d-' + i);
    el.textContent = (d > 0 ? '+' : '') + d; el.className = 'inv-diff ' + (d < 0 ? 'neg' : d > 0 ? 'pos' : '');
  }));
  document.getElementById('inv-ok').addEventListener('click', async () => {
    const payload = lines.map((l, i) => ({ stockItemId: l.stockItemId, itemName: l.itemName, expectedQty: l.expectedQty, countedQty: Number(document.querySelector(`.inv-line input[data-i="${i}"]`).value) || 0 }));
    try {
      await api.saveInventory(projectId, { period: document.getElementById('inv-period').value, lines: payload, note: document.getElementById('inv-note').value, applyAdjustments: document.getElementById('inv-apply').checked });
      closeModal(); toast('Inventaire enregistré.'); renderProjectTab();
    } catch {}
  });
};

// ---------------------------------------------------------------
// Crédits & dettes + relance WhatsApp
// ---------------------------------------------------------------
function waLink(phone, countryCode, text) {
  let d = String(phone || '').trim();
  const intl = d.startsWith('+') || d.startsWith('00');
  d = d.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (!d) return '';
  if (!intl) {
    if (!(d.startsWith(countryCode) && d.length >= 11)) {
      // Congo-Brazzaville (242) : le 0 initial fait partie du numéro (ex. 06 xxx xx xx). Ailleurs, on le retire.
      d = countryCode + (countryCode === '242' ? d : d.replace(/^0+/, ''));
    }
  }
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

function reminderText(e, cur, owner) {
  const due = e.dueDate ? ` (échéance du ${new Date(e.dueDate).toLocaleDateString('fr-FR')})` : '';
  return `Bonjour ${e.party}, je me permets de vous rappeler le règlement de ${Math.round(e.remaining).toLocaleString('fr-FR')} ${cur}${e.label ? ' pour « ' + e.label + ' »' : ''}${due}. Pouvez-vous me confirmer la date de paiement ? Merci d'avance.${owner ? ' — ' + owner : ''}`;
}

async function renderTabLedger(project, container) {
  const data = await api.listLedger(project.id);
  const cur = project.currency, T = data.totals;
  window.__ledger = { data, project };
  const row = (e) => {
    const isIn = e.direction === 'receivable';
    const badge = e.status === 'settled' ? '<span class="tag tag-income">Soldé</span>' : e.status === 'overdue' ? `<span class="tag tag-expense">${e.daysLate} j de retard</span>` : '<span class="tag tag-open">En cours</span>';
    return `<tr class="${e.status === 'settled' ? 'row-settled' : ''}">
      <td><b>${escapeHtml(e.party)}</b>${e.label ? `<div class="sub-line">${escapeHtml(e.label)}</div>` : ''}${e.phone ? `<div class="sub-line">📞 ${escapeHtml(e.phone)}</div>` : ''}</td>
      <td><span class="tag ${isIn ? 'tag-income' : 'tag-expense'}">${isIn ? 'Client me doit' : 'Je dois'}</span></td>
      <td>${fmt(e.amount, cur)}</td>
      <td>${fmt(e.paid, cur)}</td>
      <td><b>${fmt(e.remaining, cur)}</b></td>
      <td>${e.dueDate ? new Date(e.dueDate).toLocaleDateString('fr-FR') : '—'} ${badge}</td>
      <td style="text-align:right; white-space:nowrap;">
        ${e.status !== 'settled' ? `<button class="btn btn-gold btn-sm" onclick="showPayModal('${e.id}')">${isIn ? '💰 Encaisser' : '💸 Payer'}</button>` : ''}
        ${isIn && e.status !== 'settled' ? `<button class="btn-ghost btn-sm" onclick="remindLedger('${e.id}')">📲 Relancer</button>` : ''}
        <button class="btn-ghost btn-sm" onclick="deleteLedgerEntry('${e.id}')">✕</button>
      </td></tr>`;
  };
  container.innerHTML = `
    <div class="grid grid-4" style="margin-bottom:16px;">
      <div class="card card-metric"><div class="metric-label">À encaisser</div><div class="metric-value positive">${fmt(T.receivable, cur)}</div><div class="metric-sub">Ce que vos clients vous doivent</div></div>
      <div class="card card-metric"><div class="metric-label">En retard</div><div class="metric-value ${T.receivableOverdue > 0 ? 'negative' : ''}">${fmt(T.receivableOverdue, cur)}</div><div class="metric-sub">Créances échues</div></div>
      <div class="card card-metric"><div class="metric-label">À payer</div><div class="metric-value warn-text">${fmt(T.payable, cur)}</div><div class="metric-sub">Ce que vous devez</div></div>
      <div class="card card-metric"><div class="metric-label">Solde net</div><div class="metric-value ${T.receivable - T.payable >= 0 ? 'positive' : 'negative'}">${fmt(T.receivable - T.payable, cur)}</div><div class="metric-sub">À encaisser − à payer</div></div>
    </div>
    <div style="display:flex; justify-content:flex-end; margin-bottom:16px;"><button class="btn btn-gold" onclick="showLedgerModal('${project.id}')">+ Nouveau crédit / dette</button></div>
    ${data.entries.length === 0
      ? `<div class="empty-state"><div class="empty-icon">🤝</div><h3>Aucun crédit ni dette</h3><p>Notez ici qui vous doit de l'argent (crédits clients) et ce que vous devez à vos fournisseurs. NEXORA vous prévient des retards et prépare vos messages de relance WhatsApp.</p></div>`
      : `<div class="table-scroll"><table><thead><tr><th>Qui</th><th>Type</th><th>Montant</th><th>Déjà réglé</th><th>Reste</th><th>Échéance</th><th></th></tr></thead><tbody>${data.entries.map(row).join('')}</tbody></table></div>`}`;
}

window.showLedgerModal = (projectId) => {
  openModal(`
    <h3>Nouveau crédit / dette</h3>
    <div class="form-group"><label>Type</label>
      <div class="seg" id="lg-dir"><button type="button" class="selected" data-v="receivable">Un client me doit</button><button type="button" data-v="payable">Je dois à un fournisseur</button></div></div>
    <div class="form-row">
      <div class="form-group"><label>Nom</label><input type="text" id="lg-party" placeholder="Ex : Jean M." /></div>
      <div class="form-group"><label>Téléphone (WhatsApp)</label><input type="tel" id="lg-phone" placeholder="06 123 45 67" /></div>
    </div>
    <div class="form-group"><label>Objet (facultatif)</label><input type="text" id="lg-label" placeholder="Ex : 10 sacs de ciment" /></div>
    <div class="form-row">
      <div class="form-group"><label>Montant (${escapeHtml(currentProject().currency)})</label><input type="number" id="lg-amount" min="0" step="any" /></div>
      <div class="form-group"><label>Date limite</label><input type="date" id="lg-due" /></div>
    </div>
    <div class="modal-actions"><button class="btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-gold" id="lg-ok">Enregistrer</button></div>`);
  let dir = 'receivable';
  document.querySelectorAll('#lg-dir button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#lg-dir button').forEach((x) => x.classList.remove('selected')); b.classList.add('selected'); dir = b.dataset.v;
  }));
  document.getElementById('lg-ok').addEventListener('click', async () => {
    try {
      await api.createLedger(projectId, { direction: dir, party: document.getElementById('lg-party').value, phone: document.getElementById('lg-phone').value, label: document.getElementById('lg-label').value, amount: Number(document.getElementById('lg-amount').value), dueDate: document.getElementById('lg-due').value });
      closeModal(); toast('Enregistré.'); await refreshProjects(); renderSidebarNav(); renderProjectTab();
    } catch {}
  });
};

window.showPayModal = (lid) => {
  const { data, project } = window.__ledger;
  const e = data.entries.find((x) => x.id === lid);
  const isIn = e.direction === 'receivable';
  openModal(`
    <h3>${isIn ? '💰 Encaisser' : '💸 Régler'} — ${escapeHtml(e.party)}</h3>
    <p style="color:var(--text-muted); font-size:13px; margin-top:-6px;">Reste dû : <b>${fmt(e.remaining, project.currency)}</b>. Le paiement sera ajouté automatiquement à vos ${isIn ? 'revenus' : 'dépenses'}.</p>
    <div class="form-row">
      <div class="form-group"><label>Montant</label><input type="number" id="py-amount" min="0" max="${e.remaining}" step="any" value="${e.remaining}" /></div>
      <div class="form-group"><label>Date</label><input type="date" id="py-date" value="${isoLocal(new Date())}" /></div>
    </div>
    <div class="modal-actions"><button class="btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-gold" id="py-ok">Valider</button></div>`);
  document.getElementById('py-ok').addEventListener('click', async () => {
    try {
      await api.payLedger(project.id, lid, { amount: Number(document.getElementById('py-amount').value), date: document.getElementById('py-date').value });
      closeModal(); toast('Paiement enregistré.'); await refreshProjects(); renderSidebarNav(); renderProjectTab();
    } catch {}
  });
};

window.remindLedger = (lid) => {
  const { data, project } = window.__ledger;
  const e = data.entries.find((x) => x.id === lid);
  const text = reminderText(e, project.currency, data.ownerName);
  const link = waLink(e.phone, data.countryCode, text);
  openModal(`
    <h3>📲 Relancer ${escapeHtml(e.party)}</h3>
    <p style="color:var(--text-muted); font-size:13px; margin-top:-6px;">Vous pouvez modifier le message avant l'envoi.</p>
    <div class="form-group"><textarea id="rm-text" rows="5">${escapeHtml(text)}</textarea></div>
    <div class="modal-actions">
      <button class="btn-ghost" onclick="closeModal()">Fermer</button>
      <button class="btn-ghost" id="rm-copy">📋 Copier</button>
      ${link ? '<button class="btn btn-gold" id="rm-wa">Ouvrir WhatsApp</button>' : '<span style="color:var(--text-faint); font-size:12px; align-self:center;">Ajoutez un téléphone pour WhatsApp</span>'}
    </div>`);
  document.getElementById('rm-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(document.getElementById('rm-text').value); toast('Message copié.'); } catch { document.getElementById('rm-text').select(); toast('Sélectionné : faites Ctrl+C.'); }
  });
  const wa = document.getElementById('rm-wa');
  if (wa) wa.addEventListener('click', () => window.open(waLink(e.phone, data.countryCode, document.getElementById('rm-text').value), '_blank'));
};

window.deleteLedgerEntry = async (lid) => {
  const { project } = window.__ledger;
  if (!confirm('Supprimer cette ligne ? (Les paiements déjà enregistrés dans vos finances sont conservés.)')) return;
  try { await api.deleteLedger(project.id, lid); await refreshProjects(); renderSidebarNav(); renderProjectTab(); } catch {}
};

// ---------------------------------------------------------------
// Paramètres : profil, sauvegarde / restauration, serveur (mobile)
// ---------------------------------------------------------------
async function renderSettingsView() {
  const main = document.getElementById('main-content');
  main.innerHTML = '<div style="color:var(--text-faint); padding:30px 0;">Chargement…</div>';
  const [settings, backups, health] = await Promise.all([api.getSettings().catch(() => ({})), api.autoBackups().catch(() => []), api.health().catch(() => ({}))]);
  main.innerHTML = `
    <div class="page-header"><div><h1 class="page-title">Paramètres</h1><div class="page-subtitle">Profil, sauvegarde de vos données et connexion</div></div></div>
    <div class="grid grid-2">
      <div class="card">
        <div class="metric-label" style="margin-bottom:10px;">Mon profil</div>
        <div class="form-group"><label>Nom (apparaît sur le business plan et les relances)</label><input type="text" id="st-owner" value="${escapeAttr(settings.ownerName || '')}" placeholder="Ex : Brice Sam" /></div>
        <div class="form-group"><label>Indicatif pays (pour WhatsApp)</label><input type="text" id="st-cc" value="${escapeAttr(settings.countryCode || '242')}" /></div>
        <button class="btn btn-gold" id="st-save">Enregistrer</button>
      </div>
      <div class="card">
        <div class="metric-label" style="margin-bottom:10px;">💾 Sauvegarde de mes données</div>
        <p class="hint-text">Exportez tous vos projets, finances, stocks et business plans dans un fichier. Gardez-le sur une clé USB ou envoyez-le-vous par e-mail.</p>
        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:12px;">
          <button class="btn btn-gold" id="st-export">⬇ Exporter mes données</button>
          <button class="btn-ghost" id="st-import">⬆ Importer / restaurer un fichier</button>
          <input type="file" id="st-file" accept=".json,application/json" class="hidden" />
        </div>
        <div class="hint-text"><b>Sauvegarde automatique :</b> une copie par jour est gardée sur cet ordinateur (14 derniers jours)${backups.length ? ' — dernière : ' + escapeHtml(backups[0].name.replace('nexora-', '').replace('.json', '')) : ''}.</div>
      </div>
    </div>
    <div class="card" style="margin-top:16px;">
      <div class="metric-label" style="margin-bottom:10px;">Informations</div>
      <div class="kv"><span>Version</span><span>${escapeHtml(health.version || '2.0')}</span></div>
      <div class="kv"><span>Assistant IA</span><span>${health.aiConfigured ? 'Connecté (clé API détectée)' : 'Conseiller local actif (aucune clé API)'}</span></div>
      ${IS_NATIVE ? `<div class="kv"><span>Serveur</span><span>${escapeHtml(getServerUrl())}</span></div><button class="btn-ghost btn-sm" style="margin-top:10px;" onclick="showServerSetupModal(false)">Changer l'adresse du serveur</button>` : ''}
    </div>`;
  document.getElementById('st-save').addEventListener('click', async () => {
    try { await api.saveSettings({ ownerName: document.getElementById('st-owner').value, countryCode: document.getElementById('st-cc').value }); toast('Paramètres enregistrés.'); } catch {}
  });
  document.getElementById('st-export').addEventListener('click', () => {
    const a = document.createElement('a'); a.href = `${API}/backup`; a.download = ''; document.body.appendChild(a); a.click(); a.remove();
  });
  document.getElementById('st-import').addEventListener('click', () => document.getElementById('st-file').click());
  document.getElementById('st-file').addEventListener('change', async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch { return toast('Ce fichier n\'est pas une sauvegarde valide.', true); }
    if (!Array.isArray(data.projects)) return toast('Ce fichier n\'est pas une sauvegarde NEXORA.', true);
    if (!confirm(`Ajouter le contenu de ce fichier (${data.projects.length} projet(s)) à vos données actuelles ?\n\nRien n'est supprimé ni écrasé : seuls les éléments qui manquent sont ajoutés (une copie de sécurité est faite automatiquement).`)) return;
    try {
      const r = await api.restoreBackup(data);
      const n = Object.values(r.added || {}).reduce((a, b) => a + b, 0);
      toast(n ? `Import terminé : ${n} élément(s) ajouté(s).` : 'Rien de nouveau : tout était déjà présent.');
      await refreshProjects(); state.view = 'global'; render();
    } catch {}
  });
}

window.renderBriefing = renderBriefing;
