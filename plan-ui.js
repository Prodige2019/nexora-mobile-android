// ============================================================
// NEXORA — plan-ui.js
// Assistant de montage de projet (questions guidées) + bilan "business plan"
// Les calculs viennent de shared/planEngine.js (NexoraPlan), identiques au rapport PDF.
// ============================================================

const PlanUI = { wiz: null, pendingWizard: null };
const WIZ_STEPS = [
  { id: 'project', title: 'Le projet', icon: '📝' },
  { id: 'offers', title: 'Ce que vous vendez', icon: '🛍️' },
  { id: 'invest', title: 'Investissements', icon: '🏗️' },
  { id: 'costs', title: 'Charges', icon: '🧾' },
  { id: 'financing', title: 'Financement', icon: '🏦' },
  { id: 'assump', title: 'Hypothèses', icon: '📈' },
];
const MONTHS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
const LIFESPANS = [[0, 'Non amorti (stock, caution…)'], [1, '1 an'], [2, '2 ans'], [3, '3 ans'], [5, '5 ans'], [7, '7 ans'], [10, '10 ans'], [15, '15 ans'], [20, '20 ans']];

function getByPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
function setByPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
  o[keys[keys.length - 1]] = value;
}
const nv = (n) => (n ? n : '');

// ---------------------------------------------------------------
// Point d'entrée de l'onglet
// ---------------------------------------------------------------
window.startPlanWizardFor = (projectId) => {
  PlanUI.pendingWizard = projectId;
  state.view = 'project';
  state.currentProjectId = projectId;
  state.currentTab = 'plan';
  render();
};

async function renderTabPlan(project, container) {
  if (PlanUI.wiz && PlanUI.wiz.projectId === project.id) return renderWizard(project, container);
  const r = await api.getPlan(project.id);
  if (PlanUI.pendingWizard === project.id) {
    PlanUI.pendingWizard = null;
    if (!r.exists) return beginWizard(project, container, null, r.template);
  }
  if (!r.exists) return renderPlanIntro(project, container, r.template);
  const R = NexoraPlan.compute(r.plan);
  if (R.totals.rev <= 0) return renderPlanIncomplete(project, container, r);
  renderPlanBilan(project, container, r, R);
}

function renderPlanIntro(project, container, template) {
  const T = NexoraPlan.TEMPLATES;
  container.innerHTML = `
    <div class="card plan-hero">
      <div class="plan-hero-icon">🧭</div>
      <h2>Montez le business plan de « ${escapeHtml(project.name)} »</h2>
      <p>NEXORA vous pose, étape par étape, <b>toutes les questions utiles</b> : ce que vous vendez, ce qu'il faut investir, vos charges, votre financement. Il calcule ensuite votre <b>bilan complet</b> :</p>
      <div class="plan-hero-list">
        <span>💰 Coûts et bénéfices sur 1 à 5 ans</span><span>⚖️ Seuil de rentabilité</span><span>🏦 Trésorerie mois par mois</span>
        <span>⏱️ Délai de récupération, VAN, TRI</span><span>🌦️ Scénarios pessimiste / optimiste</span><span>📄 Document PDF prêt pour une banque</span>
      </div>
      <div class="form-group" style="max-width:420px; margin:18px auto 0; text-align:left;">
        <label>Quel type d'activité ?</label>
        <select id="plan-tpl">${Object.entries(T).map(([k, t]) => `<option value="${k}" ${k === template ? 'selected' : ''}>${t.icon} ${t.label}</option>`).join('')}</select>
      </div>
      <button class="btn btn-gold" id="plan-start" style="margin-top:14px;">Commencer l'assistant (≈ 10 minutes)</button>
      <div class="hint-text" style="margin-top:10px;">Vos réponses sont enregistrées au fur et à mesure : vous pouvez arrêter et reprendre quand vous voulez.</div>
    </div>`;
  document.getElementById('plan-start').addEventListener('click', () => beginWizard(project, container, null, document.getElementById('plan-tpl').value));
}

function renderPlanIncomplete(project, container, r) {
  container.innerHTML = `
    <div class="card plan-hero">
      <div class="plan-hero-icon">📝</div>
      <h2>Votre business plan est en cours</h2>
      <p>Il manque encore l'essentiel pour calculer le bilan : <b>au moins une offre avec un prix de vente et un volume mensuel</b>.</p>
      <button class="btn btn-gold" id="plan-resume">Reprendre l'assistant</button>
    </div>`;
  document.getElementById('plan-resume').addEventListener('click', () => beginWizard(project, container, r.plan, r.plan.template, 1));
}

// ---------------------------------------------------------------
// Assistant (wizard)
// ---------------------------------------------------------------
function beginWizard(project, container, plan, template, step) {
  PlanUI.wiz = { projectId: project.id, plan: plan ? JSON.parse(JSON.stringify(plan)) : NexoraPlan.defaultPlan(template || project.template || 'autre', project.name), step: step || 0, seasonOn: !!(plan && plan.assumptions && plan.assumptions.seasonality) };
  renderWizard(project, container);
}

function wizPlanIsBlank(plan) {
  return plan.offers.every((o) => !o.price && !o.monthlyVolume) && plan.investments.every((i) => !i.amount) && plan.fixedCosts.every((c) => !c.monthly);
}

function renderWizard(project, container) {
  const W = PlanUI.wiz, P = W.plan, cur = project.currency, step = W.step;
  const sid = WIZ_STEPS[step].id;
  container.innerHTML = `
    <div class="wiz">
      <div class="wiz-steps">${WIZ_STEPS.map((s, i) => `<button class="wiz-step ${i === step ? 'active' : ''} ${i < step ? 'done' : ''}" data-step="${i}"><span class="ws-n">${i < step ? '✓' : i + 1}</span><span class="ws-t">${s.title}</span></button>`).join('')}</div>
      <div class="wiz-body">
        <div class="wiz-form card" id="wiz-form">${wizStepHtml(sid, P, cur)}</div>
        <aside class="wiz-live card" id="wiz-live"></aside>
      </div>
      <div class="wiz-nav">
        <button class="btn-ghost" data-act="wiz-back" ${step === 0 ? 'disabled' : ''}>← Précédent</button>
        <button class="btn-ghost" data-act="wiz-quit">Enregistrer et quitter</button>
        ${step < WIZ_STEPS.length - 1 ? '<button class="btn btn-gold" data-act="wiz-next">Suivant →</button>' : '<button class="btn btn-gold" data-act="wiz-finish">✨ Calculer mon business plan</button>'}
      </div>
    </div>`;
  wizRefresh();
  container.querySelectorAll('.wiz-step').forEach((b) => b.addEventListener('click', () => { W.step = Number(b.dataset.step); renderWizard(project, container); }));
}

const tip = (t) => `<div class="tip">💡 ${t}</div>`;
const numInput = (path, val, opts = {}) => `<input type="number" inputmode="decimal" min="${opts.min ?? 0}" ${opts.max !== undefined ? `max="${opts.max}"` : ''} step="${opts.step || 'any'}" data-path="${path}" value="${nv(val)}" placeholder="${opts.ph || '0'}" class="${opts.need && !val ? 'need' : ''}" />`;

function wizStepHtml(sid, P, cur) {
  const T = NexoraPlan.TEMPLATES[P.template] || NexoraPlan.TEMPLATES.autre;
  if (sid === 'project') return `
    <h3>📝 Parlons de votre projet</h3>
    <p class="step-intro">Ces informations apparaîtront dans votre document final. Prenez le temps de bien les formuler : une banque ou un partenaire les lira en premier.</p>
    <div class="form-group"><label>Type d'activité</label>
      <select id="wiz-template">${Object.entries(NexoraPlan.TEMPLATES).map(([k, t]) => `<option value="${k}" ${k === P.template ? 'selected' : ''}>${t.icon} ${t.label}</option>`).join('')}</select></div>
    <div class="form-group"><label>En une ou deux phrases, que fait votre entreprise ?</label><textarea rows="3" data-path="identity.description" data-t="text" placeholder="Ex : Vente de matériaux de construction (ciment, fer, peinture) aux particuliers et aux maçons du quartier.">${escapeHtml(P.identity.description)}</textarea></div>
    <div class="form-row">
      <div class="form-group"><label>Lieu d'implantation</label><input type="text" data-path="identity.location" data-t="text" value="${escapeAttr(P.identity.location)}" placeholder="Ex : Brazzaville, Talangaï" /></div>
      <div class="form-group"><label>Forme juridique</label><select data-path="identity.legalForm" data-t="text">${['Entreprise individuelle', 'SARL', 'SA', 'Coopérative / Association', 'Pas encore décidé'].map((x) => `<option ${x === P.identity.legalForm ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label>Mois de démarrage</label><input type="month" data-path="identity.startDate" data-t="text" value="${P.identity.startDate}" /></div>
      <div class="form-group"><label>Durée du plan</label><select data-path="identity.horizonYears" data-t="int">${[1, 2, 3, 4, 5].map((y) => `<option value="${y}" ${y === P.identity.horizonYears ? 'selected' : ''}>${y} an${y > 1 ? 's' : ''}</option>`).join('')}</select></div>
    </div>
    <div class="form-group"><label>Qui sont vos clients ?</label><input type="text" data-path="identity.customers" data-t="text" value="${escapeAttr(P.identity.customers)}" placeholder="Ex : particuliers, maçons, petites entreprises du quartier" /></div>
    <div class="form-group"><label>Qui sont vos concurrents ?</label><input type="text" data-path="identity.competitors" data-t="text" value="${escapeAttr(P.identity.competitors)}" placeholder="Ex : 3 quincailleries à moins de 1 km" /></div>
    <div class="form-group"><label>Qu'est-ce qui vous rend meilleur ou différent ?</label><input type="text" data-path="identity.advantage" data-t="text" value="${escapeAttr(P.identity.advantage)}" placeholder="Ex : livraison gratuite, prix plus bas, crédit aux clients fidèles" /></div>`;

  if (sid === 'offers') return `
    <h3>🛍️ Ce que vous vendez</h3>
    <p class="step-intro">${escapeHtml(T.offerHint)}. Pour chaque produit ou service, indiquez le prix, ce qu'il vous coûte, et combien vous espérez en vendre <b>par mois</b> quand l'activité tourne bien.</p>
    ${tip('Le <b>coût unitaire</b> est tout ce que vous coûte UNE unité vendue : achat + transport + emballage. Ne mettez pas le loyer ici (il va dans les charges).')}
    <div class="rows">
      ${P.offers.map((o, i) => `
      <div class="row-card">
        <div class="row-top"><input type="text" class="row-title" data-path="offers.${i}.name" data-t="text" value="${escapeAttr(o.name)}" placeholder="Nom du produit / service" />
          <button class="btn-ghost btn-sm" data-act="wiz-del" data-list="offers" data-i="${i}" title="Retirer">✕</button></div>
        <div class="form-row3">
          <div class="form-group"><label>Unité</label><input type="text" data-path="offers.${i}.unit" data-t="text" value="${escapeAttr(o.unit)}" placeholder="sac, kg, course…" /></div>
          <div class="form-group"><label>Prix de vente (${escapeHtml(cur)})</label>${numInput(`offers.${i}.price`, o.price, { need: true })}</div>
          <div class="form-group"><label>Coût unitaire (${escapeHtml(cur)})</label>${numInput(`offers.${i}.unitCost`, o.unitCost, { need: true })}</div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Ventes par mois (en ${escapeHtml(o.unit || 'unités')})</label>${numInput(`offers.${i}.monthlyVolume`, o.monthlyVolume, { need: true })}</div>
          <div class="calc-box" data-calc="offer:${i}"></div>
        </div>
      </div>`).join('')}
    </div>
    <button class="btn-ghost" data-act="wiz-add" data-list="offers">+ Ajouter un produit / service</button>`;

  if (sid === 'invest') return `
    <h3>🏗️ Investissements de départ</h3>
    <p class="step-intro">Tout ce qu'il faut payer <b>avant ou au lancement</b> pour démarrer. Laissez à 0 ce qui ne vous concerne pas.</p>
    ${tip('La <b>durée d\'amortissement</b> est le nombre d\'années pendant lesquelles ce bien vous sert (ex : un congélateur 5 ans). Le stock et les cautions ne s\'amortissent pas : choisissez « Non amorti ».')}
    <div class="rows">
      ${P.investments.map((x, i) => `
      <div class="row-line">
        <input type="text" data-path="investments.${i}.label" data-t="text" value="${escapeAttr(x.label)}" class="grow" />
        ${numInput(`investments.${i}.amount`, x.amount, { ph: 'Montant' })}
        <select data-path="investments.${i}.lifespanYears" data-t="num">${LIFESPANS.map(([v, l]) => `<option value="${v}" ${v === x.lifespanYears ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn-ghost btn-sm" data-act="wiz-del" data-list="investments" data-i="${i}">✕</button>
      </div>`).join('')}
    </div>
    <button class="btn-ghost" data-act="wiz-add" data-list="investments">+ Ajouter un investissement</button>
    <div class="calc-total" data-calc="invest-total"></div>`;

  if (sid === 'costs') return `
    <h3>🧾 Vos charges mensuelles</h3>
    <p class="step-intro">Ce que vous payez <b>chaque mois</b>, que vous vendiez beaucoup ou peu. Laissez à 0 ce qui ne vous concerne pas.</p>
    ${tip('<b>N\'oubliez pas votre propre rémunération.</b> Un plan sans salaire pour le dirigeant paraît plus rentable qu\'il ne l\'est vraiment, et les banques s\'en méfient.')}
    <div class="rows">
      ${P.fixedCosts.map((c, i) => `
      <div class="row-line">
        <input type="text" data-path="fixedCosts.${i}.label" data-t="text" value="${escapeAttr(c.label)}" class="grow" />
        ${numInput(`fixedCosts.${i}.monthly`, c.monthly, { ph: 'Par mois' })}
        <button class="btn-ghost btn-sm" data-act="wiz-del" data-list="fixedCosts" data-i="${i}">✕</button>
      </div>`).join('')}
    </div>
    <button class="btn-ghost" data-act="wiz-add" data-list="fixedCosts">+ Ajouter une charge</button>
    <div class="calc-total" data-calc="fixed-total"></div>
    <div class="form-group" style="margin-top:18px;"><label>Frais variables (% du chiffre d'affaires)</label>
      ${numInput('variableCostPct', P.variableCostPct, { max: 90, ph: '0' })}
      <div class="hint-text">Frais qui augmentent avec les ventes : commissions, frais Mobile Money, emballages… ${T.varNote ? escapeHtml(T.varNote) : ''}</div></div>`;

  if (sid === 'financing') return `
    <h3>🏦 Comment financez-vous le projet ?</h3>
    <p class="step-intro">D'où vient l'argent pour payer les investissements de départ ?</p>
    <div class="form-row">
      <div class="form-group"><label>Apport personnel (${escapeHtml(cur)})</label>${numInput('financing.ownFunds', P.financing.ownFunds)}</div>
      <div class="form-group"><label>Subvention / don (${escapeHtml(cur)})</label>${numInput('financing.grant', P.financing.grant)}</div>
    </div>
    <div class="section-title" style="margin-top:6px;">Prêts</div>
    <div class="rows">
      ${P.financing.loans.map((l, i) => `
      <div class="row-card">
        <div class="row-top"><input type="text" class="row-title" data-path="financing.loans.${i}.label" data-t="text" value="${escapeAttr(l.label)}" placeholder="Ex : Prêt banque, tontine, famille" />
          <button class="btn-ghost btn-sm" data-act="wiz-del" data-list="loans" data-i="${i}">✕</button></div>
        <div class="form-row3">
          <div class="form-group"><label>Montant emprunté</label>${numInput(`financing.loans.${i}.amount`, l.amount)}</div>
          <div class="form-group"><label>Taux d'intérêt (%/an)</label>${numInput(`financing.loans.${i}.ratePct`, l.ratePct, { max: 100 })}</div>
          <div class="form-group"><label>Durée (mois)</label>${numInput(`financing.loans.${i}.months`, l.months, { min: 1, ph: '24' })}</div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Différé (mois sans rembourser le capital)</label>${numInput(`financing.loans.${i}.deferralMonths`, l.deferralMonths)}</div>
          <div class="calc-box" data-calc="loan:${i}"></div>
        </div>
      </div>`).join('')}
    </div>
    <button class="btn-ghost" data-act="wiz-add" data-list="loans">+ Ajouter un prêt</button>
    <div class="calc-total" data-calc="fin-total"></div>`;

  // assump
  const A = P.assumptions;
  return `
    <h3>📈 Vos hypothèses</h3>
    <p class="step-intro">Comment l'activité va-t-elle évoluer ? Soyez prudent : mieux vaut un plan réaliste qu'un plan flatteur. Les valeurs proposées sont des repères courants.</p>
    <div class="form-row">
      <div class="form-group"><label>Ventes du 1er mois (% du volume normal)</label>${numInput('assumptions.startPct', A.startPct, { min: 5, max: 100 })}<div class="hint-text">Au démarrage, on vend rarement 100 % tout de suite.</div></div>
      <div class="form-group"><label>Durée de la montée en charge (mois)</label>${numInput('assumptions.rampMonths', A.rampMonths, { max: 36 })}<div class="hint-text">Mois pour atteindre le volume normal.</div></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label>Croissance mensuelle ensuite (%)</label>${numInput('assumptions.monthlyGrowthPct', A.monthlyGrowthPct, { min: -5, max: 15 })}<div class="hint-text">1 % par mois ≈ +13 % par an.</div></div>
      <div class="form-group"><label>Hausse annuelle des charges (%)</label>${numInput('assumptions.inflationPct', A.inflationPct, { max: 50 })}</div>
    </div>
    <div class="form-row">
      <div class="form-group"><label>Part des ventes faites à crédit (%)</label>${numInput('assumptions.creditSalesPct', A.creditSalesPct, { max: 100 })}</div>
      <div class="form-group"><label>Délai d'encaissement de ces crédits (mois)</label>${numInput('assumptions.collectionDelayMonths', A.collectionDelayMonths, { max: 6 })}</div>
    </div>
    <div class="form-row">
      <div class="form-group"><label>Impôt sur les bénéfices (%)</label>${numInput('assumptions.taxRatePct', A.taxRatePct, { max: 60 })}<div class="hint-text">Estimation : à confirmer avec votre comptable.</div></div>
      <div class="form-group"><label>Rendement exigé / taux d'actualisation (%)</label>${numInput('assumptions.discountRatePct', A.discountRatePct, { max: 60 })}<div class="hint-text">Ce que l'argent rapporterait ailleurs (utilisé pour la VAN).</div></div>
    </div>
    <label class="check-row"><input type="checkbox" id="wiz-season" ${PlanUI.wiz.seasonOn ? 'checked' : ''} /> Mes ventes varient selon les mois <span>(saison des pluies, rentrée scolaire, fêtes…)</span></label>
    <div id="wiz-season-box" class="${PlanUI.wiz.seasonOn ? '' : 'hidden'}">
      <div class="hint-text" style="margin:8px 0;">Indiquez pour chaque mois un indice : 1 = mois normal, 1,3 = 30 % de ventes en plus, 0,7 = 30 % en moins.</div>
      <div class="season-grid">${MONTHS.map((m, i) => `<label>${m}<input type="number" step="0.05" min="0" max="3" data-season="${i}" value="${A.seasonality ? Math.round(A.seasonality[i] * 100) / 100 : 1}" /></label>`).join('')}</div>
    </div>`;
}

// Mise à jour des blocs calculés + panneau "en direct"
function wizRefresh() {
  const W = PlanUI.wiz; if (!W) return;
  const P = NexoraPlan.normalizePlan(W.plan), cur = currentProject().currency, E = NexoraPlan;
  const R = E.compute(P);
  const f = (n) => Math.round(n).toLocaleString('fr-FR');
  document.querySelectorAll('[data-calc]').forEach((el) => {
    const [kind, idx] = el.dataset.calc.split(':'); const i = Number(idx);
    if (kind === 'offer') {
      const o = W.plan.offers[i]; if (!o) return;
      const m = (Number(o.price) || 0) - (Number(o.unitCost) || 0), pct = o.price > 0 ? (m / o.price) * 100 : 0;
      el.innerHTML = o.price > 0 ? `Marge unitaire <b class="${m >= 0 ? 'pos' : 'neg'}">${f(m)} ${escapeHtml(cur)}</b> (${pct.toFixed(0)} %)<br><small>≈ ${f(m * (Number(o.monthlyVolume) || 0))} ${escapeHtml(cur)} / mois</small>` : '<small>Renseignez le prix et le coût</small>';
    } else if (kind === 'invest-total') el.innerHTML = `Total des investissements : <b>${f(R.investmentTotal)} ${escapeHtml(cur)}</b>`;
    else if (kind === 'fixed-total') { const t = P.fixedCosts.reduce((s, c) => s + c.monthly, 0); el.innerHTML = `Charges fixes mensuelles : <b>${f(t)} ${escapeHtml(cur)}</b> <small>(${f(t * 12)} par an)</small>`; }
    else if (kind === 'fin-total') {
      const gap = R.investmentTotal - R.financingTotal;
      el.innerHTML = `Ressources : <b>${f(R.financingTotal)}</b> · Investissements : <b>${f(R.investmentTotal)}</b><br>` + (gap > 0 ? `<span class="neg">⚠ Il manque ${f(gap)} ${escapeHtml(cur)} pour payer vos investissements de départ.</span>` : `<span class="pos">✓ Trésorerie de départ après investissements : ${f(-gap)} ${escapeHtml(cur)}</span>`);
    } else if (kind === 'loan') {
      const l = P.financing.loans[i]; if (!l || !l.amount) { el.innerHTML = '<small>Renseignez le prêt</small>'; return; }
      const r = l.ratePct / 1200, k = l.months - Math.min(l.deferralMonths, l.months - 1);
      const pmt = r > 0 ? (l.amount * r) / (1 - Math.pow(1 + r, -k)) : l.amount / k;
      el.innerHTML = `Mensualité ≈ <b>${f(pmt)} ${escapeHtml(cur)}</b><br><small>Coût total des intérêts ≈ ${f(pmt * k + l.amount * r * Math.min(l.deferralMonths, l.months - 1) - l.amount)}</small>`;
    }
  });
  const live = document.getElementById('wiz-live'); if (!live) return;
  const cruise = R.months[Math.min(R.N - 1, P.assumptions.rampMonths + 1)] || R.months[0];
  const monthlyFixed = P.fixedCosts.reduce((s, c) => s + c.monthly, 0);
  const gap = R.investmentTotal - R.financingTotal;
  live.innerHTML = `
    <div class="metric-label" style="margin-bottom:10px;">Aperçu en direct</div>
    <div class="live-row"><span>Investissement initial</span><b>${f(R.investmentTotal)}</b></div>
    <div class="live-row"><span>Financement prévu</span><b>${f(R.financingTotal)}</b></div>
    <div class="live-row ${gap > 0 ? 'bad' : ''}"><span>${gap > 0 ? 'Il manque' : 'Reste en caisse'}</span><b>${f(Math.abs(gap))}</b></div>
    <hr/>
    <div class="live-row"><span>Ventes mensuelles (croisière)</span><b>${f(cruise.rev)}</b></div>
    <div class="live-row"><span>Charges fixes / mois</span><b>${f(monthlyFixed)}</b></div>
    <div class="live-row"><span>Seuil de rentabilité / mois</span><b>${R.bepMonthly ? f(R.bepMonthly) : '—'}</b></div>
    <div class="live-row ${cruise.net >= 0 ? 'good' : 'bad'}"><span>Résultat mensuel (croisière)</span><b>${f(cruise.net)}</b></div>
    <div class="live-note">${R.totals.rev <= 0 ? 'Renseignez au moins un produit (prix + ventes) pour voir les résultats.' : R.investmentTotal <= 0 ? 'Renseignez vos investissements pour estimer le délai de récupération.' : monthlyFixed <= 0 ? 'Vos charges ne sont pas encore renseignées : le résultat affiché est trop optimiste.' : R.paybackMonth ? `Investissement récupéré en ~${R.paybackMonth} mois.` : 'Investissement non récupéré sur la période.'}</div>
    <div class="live-cur">${escapeHtml(cur)}</div>`;
}

async function wizSave(quiet) {
  const W = PlanUI.wiz;
  try { await api.savePlan(W.projectId, W.plan); if (!quiet) toast('Brouillon enregistré.'); return true; } catch { return false; }
}

// Délégation d'événements (une seule fois)
document.addEventListener('input', (e) => {
  const W = PlanUI.wiz; if (!W) return;
  const t = e.target;
  if (t.dataset && t.dataset.season !== undefined) {
    const arr = W.plan.assumptions.seasonality || new Array(12).fill(1);
    arr[Number(t.dataset.season)] = Number(t.value) || 0; W.plan.assumptions.seasonality = arr; wizRefresh(); return;
  }
  if (!t.dataset || !t.dataset.path) return;
  let v = t.value;
  const kind = t.dataset.t || 'num';
  if (kind === 'num') v = v === '' ? 0 : Number(v); else if (kind === 'int') v = parseInt(v, 10) || 0;
  setByPath(W.plan, t.dataset.path, v);
  if (t.classList.contains('need') && v) t.classList.remove('need');
  wizRefresh();
});
document.addEventListener('change', (e) => {
  const W = PlanUI.wiz; if (!W) return;
  const t = e.target;
  if (t.id === 'wiz-season') {
    W.seasonOn = t.checked; document.getElementById('wiz-season-box').classList.toggle('hidden', !t.checked);
    if (!t.checked) W.plan.assumptions.seasonality = null; else if (!W.plan.assumptions.seasonality) W.plan.assumptions.seasonality = new Array(12).fill(1);
    wizRefresh();
  } else if (t.id === 'wiz-template') {
    const tid = t.value, base = NexoraPlan.defaultPlan(tid);
    const apply = () => { Object.assign(W.plan, { template: tid, offers: base.offers, investments: base.investments, fixedCosts: base.fixedCosts, variableCostPct: base.variableCostPct }); renderWizard(currentProject(), document.getElementById('tab-content')); };
    if (wizPlanIsBlank(W.plan) || confirm('Remplacer les lignes proposées (produits, investissements, charges) par celles de ce type d\'activité ? Vos montants saisis seront perdus.')) apply();
    else { W.plan.template = W.plan.template; t.value = W.plan.template; }
  }
});
document.addEventListener('click', async (e) => {
  const W = PlanUI.wiz; if (!W) return;
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, project = currentProject(), container = document.getElementById('tab-content');
  if (act === 'wiz-add') {
    const l = b.dataset.list;
    if (l === 'offers') W.plan.offers.push({ id: NexoraPlan.uid(), name: '', unit: 'unité', price: 0, unitCost: 0, monthlyVolume: 0 });
    if (l === 'investments') W.plan.investments.push({ id: NexoraPlan.uid(), label: '', amount: 0, lifespanYears: 5 });
    if (l === 'fixedCosts') W.plan.fixedCosts.push({ id: NexoraPlan.uid(), label: '', monthly: 0 });
    if (l === 'loans') W.plan.financing.loans.push({ id: NexoraPlan.uid(), label: 'Prêt', amount: 0, ratePct: 12, months: 24, deferralMonths: 0 });
    renderWizard(project, container);
  } else if (act === 'wiz-del') {
    const l = b.dataset.list, i = Number(b.dataset.i);
    (l === 'loans' ? W.plan.financing.loans : W.plan[l]).splice(i, 1);
    renderWizard(project, container);
  } else if (act === 'wiz-next') { await wizSave(true); W.step++; renderWizard(project, container); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  else if (act === 'wiz-back') { W.step--; renderWizard(project, container); }
  else if (act === 'wiz-quit') { if (await wizSave(false)) { PlanUI.wiz = null; await refreshProjects(); renderProjectTab(); } }
  else if (act === 'wiz-finish') {
    const R = NexoraPlan.compute(W.plan);
    if (R.totals.rev <= 0) { toast('Il manque au moins un produit avec un prix et des ventes mensuelles.', true); W.step = 1; renderWizard(project, container); return; }
    if (await wizSave(true)) { PlanUI.wiz = null; await refreshProjects(); renderProjectTab(); toast('Business plan calculé ✨'); }
  }
});

// ---------------------------------------------------------------
// Bilan (le "business plan")
// ---------------------------------------------------------------
const PCOL = { blue: '#5b8dff', green: '#3fbf7f', red: '#e5533d', gold: '#e8c774' };

function renderPlanBilan(project, container, r, R) {
  const E = NexoraPlan, cur = project.currency, f = (n) => Math.round(n).toLocaleString('fr-FR'), P = R.plan;
  const scen = E.scenarios(P), sens = E.sensitivity(P), D = E.diagnose(R, scen);
  const y1 = R.yearly[0], yl = R.yearly[R.years - 1];
  const kpi = (label, value, sub, cls) => `<div class="card card-metric"><div class="metric-label">${label}</div><div class="metric-value ${cls || ''}" style="font-size:22px;">${value}</div>${sub ? `<div class="metric-sub">${sub}</div>` : ''}</div>`;
  const scoreCls = healthClass(D.score);
  const cashChart = E.svgLine(['0', ...R.months.map((m) => 'M' + m.m)], [{ name: 'Trésorerie cumulée', color: PCOL.blue, values: [R.initialCash, ...R.months.map((m) => m.cash)] }], { h: 230 });
  const yearChart = E.svgBars(R.yearly.map((y) => 'Année ' + y.year), [{ name: "Chiffre d'affaires", color: PCOL.blue, values: R.yearly.map((y) => y.rev) }, { name: 'Résultat net', color: PCOL.green, values: R.yearly.map((y) => y.net) }], { h: 230 });
  const maxC = R.costStructure.reduce((m, c) => Math.max(m, c.value), 1);
  const rowsAnnual = [
    ["Chiffre d'affaires", 'rev', 'b'], ['– Achats / coût des produits', 'cogs'], ['– Frais variables', 'variable'], ['= Marge brute', 'grossMargin', 'b'],
    ['– Charges fixes', 'fixed'], ["= EBE (excédent d'exploitation)", 'ebitda', 'b'], ['– Amortissements', 'dep'], ["– Intérêts d'emprunt", 'interest'], ['– Impôts', 'tax'], ['= Résultat net', 'net', 'b tot'],
  ];
  const vs = r.vsActual;

  container.innerHTML = `
    <div class="plan-head card">
      <div>
        <div class="plan-score ${scoreCls}"><span>${D.score}</span><small>/100</small></div>
      </div>
      <div style="flex:1; min-width:220px;">
        <div class="plan-verdict">${escapeHtml(D.verdict)}</div>
        <div class="hint-text">Plan sur ${R.years} an${R.years > 1 ? 's' : ''} · démarrage ${new Date(P.identity.startDate + '-01').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })} · mis à jour le ${new Date(r.updatedAt).toLocaleDateString('fr-FR')}${r.applied ? ' · ✅ appliqué au suivi' : ''}</div>
        <div class="plan-actions">
          <button class="btn btn-gold btn-sm" onclick="planPdf('${project.id}')">🖨️ PDF / Imprimer</button>
          <button class="btn-ghost btn-sm" onclick="planPreview('${project.id}')">👁️ Aperçu</button>
          <button class="btn-ghost btn-sm" onclick="planCsv('${project.id}')">📊 Excel (CSV)</button>
          <button class="btn-ghost btn-sm" onclick="planAi('${project.id}')">🤖 Avis de l'IA</button>
          <button class="btn-ghost btn-sm" onclick="planApply('${project.id}')">✅ Appliquer au suivi</button>
          <button class="btn-ghost btn-sm" onclick="planEdit('${project.id}')">✏️ Modifier le plan</button>
        </div>
      </div>
    </div>
    <div id="plan-ai-box"></div>

    <div class="grid grid-4" style="margin-top:16px;">
      ${kpi('Investissement initial', f(R.investmentTotal) + ' ' + cur, `Financé à ${R.selfFinancingPct.toFixed(0)} % sans dette`)}
      ${kpi('Seuil de rentabilité', R.bepMonthly ? f(R.bepMonthly) + ' ' + cur : '—', R.bepUnitsMonthly ? `≈ ${f(R.bepUnitsMonthly)} ventes / mois` : 'de ventes par mois')}
      ${kpi('Récupération', R.paybackMonth !== null ? R.paybackMonth + ' mois' : 'non atteinte', R.breakEvenMonth !== null ? `Rentable dès le mois ${R.breakEvenMonth}` : 'Jamais rentable', R.paybackMonth !== null && R.paybackMonth <= 24 ? 'positive' : '')}
      ${kpi('Résultat net cumulé', f(R.totals.net) + ' ' + cur, `Sur ${R.years} an(s)`, R.totals.net >= 0 ? 'positive' : 'negative')}
    </div>
    <div class="grid grid-4" style="margin-top:12px;">
      ${kpi('VAN', f(R.npv) + ' ' + cur, `Taux d'actualisation ${P.assumptions.discountRatePct} %`, R.npv >= 0 ? 'positive' : 'negative')}
      ${kpi('TRI', R.irr !== null ? R.irr.toFixed(0) + ' %' : '—', 'Rendement annuel du projet')}
      ${kpi('Trésorerie minimale', f(R.minCash) + ' ' + cur, R.minCash < 0 ? `⚠ Besoin : ${f(R.fundingGap)} (mois ${R.minCashMonth})` : `Point bas au mois ${R.minCashMonth}`, R.minCash < 0 ? 'negative' : '')}
      ${kpi('Marge de sécurité', R.cruise.safetyPct !== null ? R.cruise.safetyPct.toFixed(0) + ' %' : '—', 'Baisse de ventes supportable')}
    </div>

    <div class="section-title">Diagnostic NEXORA</div>
    <div class="diag">${D.findings.map((x) => `<div class="diag-item ${x.level}"><b>${escapeHtml(x.title)}</b><span>${escapeHtml(x.text)}</span></div>`).join('')}</div>

    <div class="section-title">Compte de résultat prévisionnel</div>
    <div class="table-scroll"><table><thead><tr><th>${escapeHtml(cur)}</th>${R.yearly.map((y) => `<th style="text-align:right;">Année ${y.year}</th>`).join('')}</tr></thead><tbody>
      ${rowsAnnual.map(([l, k, c]) => `<tr class="${c || ''}"><td>${l}</td>${R.yearly.map((y) => `<td style="text-align:right; ${k === 'net' || k === 'ebitda' ? `color:${y[k] >= 0 ? 'var(--success)' : 'var(--danger)'}` : ''}">${f(y[k])}</td>`).join('')}</tr>`).join('')}
      <tr><td>Marge nette</td>${R.yearly.map((y) => `<td style="text-align:right;">${y.netMarginPct.toFixed(1)} %</td>`).join('')}</tr>
      <tr><td>Trésorerie en fin d'année</td>${R.yearly.map((y) => `<td style="text-align:right;">${f(y.endCash)}</td>`).join('')}</tr>
    </tbody></table></div>

    <div class="grid grid-2" style="margin-top:16px;">
      <div class="card"><div class="metric-label" style="margin-bottom:6px;">Chiffre d'affaires et résultat par année</div>${yearChart}</div>
      <div class="card"><div class="metric-label" style="margin-bottom:6px;">Trésorerie mois par mois</div>${cashChart}</div>
    </div>

    <div class="grid grid-2" style="margin-top:16px;">
      <div class="card"><div class="metric-label" style="margin-bottom:10px;">Où part votre argent — année 1</div>
        ${R.costStructure.slice(0, 9).map((c) => `<div class="cbar"><span>${escapeHtml(c.label)}</span><div><i style="width:${(c.value / maxC) * 100}%"></i></div><b>${f(c.value)}</b></div>`).join('')}</div>
      <div class="card"><div class="metric-label" style="margin-bottom:10px;">Financement</div>
        <div class="kv"><span>Apport personnel</span><span>${f(P.financing.ownFunds)}</span></div>
        <div class="kv"><span>Subventions</span><span>${f(P.financing.grant)}</span></div>
        <div class="kv"><span>Emprunts</span><span>${f(R.loanTotal)}</span></div>
        <div class="kv strong"><span>Total des ressources</span><span>${f(R.financingTotal)}</span></div>
        <div class="kv"><span>Investissements</span><span>${f(R.investmentTotal)}</span></div>
        <div class="kv"><span>Trésorerie de départ</span><span class="${R.initialCash < 0 ? 'row-danger-text' : ''}">${f(R.initialCash)}</span></div>
        <div class="kv"><span>Matelas conseillé (3 mois de charges)</span><span>${f(R.reserveSuggested)}</span></div>
      </div>
    </div>

    <div class="section-title">Scénarios</div>
    <div class="table-scroll"><table><thead><tr><th>Scénario</th><th style="text-align:right;">CA année 1</th><th style="text-align:right;">Résultat cumulé</th><th style="text-align:right;">Trésorerie min.</th><th style="text-align:right;">Récupération</th><th style="text-align:right;">VAN</th></tr></thead><tbody>
      ${Object.values(scen).map((s) => `<tr><td><b>${s.label}</b></td><td style="text-align:right;">${f(s.revenueY1)}</td><td style="text-align:right; color:${s.netTotal >= 0 ? 'var(--success)' : 'var(--danger)'}">${f(s.netTotal)}</td><td style="text-align:right; color:${s.minCash >= 0 ? 'inherit' : 'var(--danger)'}">${f(s.minCash)}</td><td style="text-align:right;">${s.paybackMonth !== null ? s.paybackMonth + ' mois' : 'jamais'}</td><td style="text-align:right;">${f(s.npv)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="hint-text" style="margin-top:6px;">Pessimiste : ventes −25 %, prix −5 %, coûts d'achat +8 %, charges +5 %. Optimiste : ventes +20 %, prix +3 %, coûts d'achat −3 %.</div>

    <div class="section-title">🎛️ Simulateur « Et si ? »</div>
    <div class="card sim">
      <div class="sim-sliders">
        ${[['price', 'Prix de vente', 30], ['volume', 'Volume de ventes', 50], ['unitCost', "Coût d'achat", 30], ['fixed', 'Charges fixes', 30]].map(([k, l, m]) => `
          <div class="sim-row"><label>${l} <b id="sim-v-${k}">0 %</b></label><input type="range" min="-${m}" max="${m}" step="1" value="0" data-sim="${k}" /></div>`).join('')}
        <button class="btn-ghost btn-sm" id="sim-reset">Réinitialiser</button>
      </div>
      <div class="sim-out" id="sim-out"></div>
    </div>

    <div class="section-title">Sensibilité — effet sur le résultat cumulé</div>
    <div class="table-scroll"><table><thead><tr><th>Si… change de</th><th style="text-align:right;">−20 %</th><th style="text-align:right;">−10 %</th><th style="text-align:right;">+10 %</th><th style="text-align:right;">+20 %</th></tr></thead><tbody>
      ${sens.map((row) => `<tr><td>${row.label}</td>${row.cells.map((c) => `<td style="text-align:right; color:${c.netDelta >= 0 ? 'var(--success)' : 'var(--danger)'}">${c.netDelta >= 0 ? '+' : ''}${f(c.netDelta)}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div>

    ${vs ? renderVsActual(vs, cur, f) : `<div class="section-title">Prévu vs réel</div><div class="hint-text">Dès que le mois de démarrage (${P.identity.startDate}) sera atteint, NEXORA comparera ici vos chiffres réels à ce plan.</div>`}
  `;
  bindSimulator(P, R);
}

function renderVsActual(vs, cur, f) {
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);
  const revP = vs.revPct === null ? null : Math.round(vs.revPct);
  const verdict = revP === null ? '' : revP >= 100 ? `🎉 Vos ventes dépassent le plan (${revP} % du prévu).` : revP >= 80 ? `Vos ventes sont proches du plan (${revP} % du prévu).` : `⚠ Vos ventes sont à ${revP} % du plan : il manque ${f(vs.planRev - vs.actRev)} ${cur} sur ${vs.elapsed} mois.`;
  const lbl = (k) => new Date(k + '-01').toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
  return `
    <div class="section-title">Prévu vs réel</div>
    <div class="card"><div class="vs-verdict">${verdict}</div>
      <div class="table-scroll"><table><thead><tr><th>Mois</th><th style="text-align:right;">Ventes prévues</th><th style="text-align:right;">Ventes réelles</th><th style="text-align:right;">Écart</th><th style="text-align:right;">Charges prévues</th><th style="text-align:right;">Charges réelles</th></tr></thead><tbody>
      ${vs.rows.map((r) => { const p = pct(r.actRev, r.planRev); return `<tr><td>${lbl(r.key)} <small>(M${r.m})</small></td><td style="text-align:right;">${f(r.planRev)}</td><td style="text-align:right;">${f(r.actRev)}</td><td style="text-align:right; color:${p >= 100 ? 'var(--success)' : p >= 80 ? 'var(--warning)' : 'var(--danger)'}">${p === null ? '—' : p + ' %'}</td><td style="text-align:right;">${f(r.planCost)}</td><td style="text-align:right;">${f(r.actCost)}</td></tr>`; }).join('')}
      <tr class="b tot"><td>Total</td><td style="text-align:right;">${f(vs.planRev)}</td><td style="text-align:right;">${f(vs.actRev)}</td><td style="text-align:right;">${revP === null ? '—' : revP + ' %'}</td><td style="text-align:right;">${f(vs.planCost)}</td><td style="text-align:right;">${f(vs.actCost)}</td></tr>
      </tbody></table></div>
      <div class="hint-text">Les charges réelles incluent tout ce que vous avez enregistré en dépenses (hors investissements de départ éventuellement saisis en dépense).</div>
    </div>`;
}

function bindSimulator(P, base) {
  const f = (n) => Math.round(n).toLocaleString('fr-FR');
  const cur = currentProject().currency;
  const adj = { price: 1, volume: 1, unitCost: 1, fixed: 1 };
  const out = document.getElementById('sim-out');
  const upd = () => {
    const S = NexoraPlan.compute(P, adj);
    const d = (a, b) => { const x = a - b; return `<small class="${x >= 0 ? 'pos' : 'neg'}">${x >= 0 ? '+' : ''}${f(x)}</small>`; };
    out.innerHTML = `
      <div class="sim-line"><span>CA année 1</span><b>${f(S.yearly[0].rev)}</b>${d(S.yearly[0].rev, base.yearly[0].rev)}</div>
      <div class="sim-line"><span>Résultat net cumulé</span><b class="${S.totals.net >= 0 ? 'pos' : 'neg'}">${f(S.totals.net)}</b>${d(S.totals.net, base.totals.net)}</div>
      <div class="sim-line"><span>Trésorerie minimale</span><b class="${S.minCash >= 0 ? '' : 'neg'}">${f(S.minCash)}</b>${d(S.minCash, base.minCash)}</div>
      <div class="sim-line"><span>Récupération</span><b>${S.paybackMonth !== null ? S.paybackMonth + ' mois' : 'jamais'}</b><small>${base.paybackMonth !== null ? 'plan : ' + base.paybackMonth + ' mois' : ''}</small></div>
      <div class="sim-line"><span>Seuil de rentabilité / mois</span><b>${S.bepMonthly ? f(S.bepMonthly) : '—'}</b>${S.bepMonthly && base.bepMonthly ? d(S.bepMonthly, base.bepMonthly) : ''}</div>
      <div class="hint-text">${escapeHtml(cur)} · glissez les curseurs pour tester une hypothèse sans modifier votre plan.</div>`;
  };
  document.querySelectorAll('[data-sim]').forEach((el) => el.addEventListener('input', () => {
    adj[el.dataset.sim] = 1 + Number(el.value) / 100;
    document.getElementById('sim-v-' + el.dataset.sim).textContent = (el.value > 0 ? '+' : '') + el.value + ' %';
    upd();
  }));
  document.getElementById('sim-reset').addEventListener('click', () => {
    document.querySelectorAll('[data-sim]').forEach((el) => { el.value = 0; adj[el.dataset.sim] = 1; document.getElementById('sim-v-' + el.dataset.sim).textContent = '0 %'; });
    upd();
  });
  upd();
}

// --- Actions du bilan ---
window.planEdit = async (id) => {
  const r = await api.getPlan(id);
  beginWizard(currentProject(), document.getElementById('tab-content'), r.plan, r.plan.template, 0);
};
window.planPreview = (id) => window.open(`${getServerUrl()}/api/projects/${id}/plan/report`, '_blank');
window.planCsv = (id) => { const a = document.createElement('a'); a.href = `${API}/projects/${id}/plan/export.csv`; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); };
window.planPdf = async (id) => {
  const p = currentProject();
  const url = `${getServerUrl() || location.origin}/api/projects/${id}/plan/report`;
  if (window.nexoraDesktop && window.nexoraDesktop.savePdf) {
    try {
      const res = await window.nexoraDesktop.savePdf(url, `Business-plan-${p.name.replace(/[^\w-]+/g, '_')}.pdf`);
      if (res && res.ok) return toast('PDF enregistré.');
      if (res && res.canceled) return;
    } catch {}
  }
  window.open(`${url}?print=1`, '_blank');
};
window.planAi = async (id) => {
  const box = document.getElementById('plan-ai-box');
  box.innerHTML = '<div class="card ai-box">🤖 Analyse en cours…</div>';
  try {
    const r = await api.planAiReview(id);
    box.innerHTML = `<div class="card ai-box"><div class="metric-label" style="margin-bottom:8px;">${r.mode === 'live' ? '🤖 Avis de l\'assistant IA' : '🧠 Analyse automatique NEXORA'}</div><div class="ai-text">${escapeHtml(r.text)}</div></div>`;
  } catch { box.innerHTML = ''; }
};
window.planApply = async (id) => {
  if (!confirm('Appliquer ce plan au suivi ?\n\n• vos investissements deviennent des « États de besoin » à acheter\n• l\'objectif de ventes mensuel est calé sur le plan (mois 3)')) return;
  try {
    const r = await api.planApply(id);
    toast(`${r.needsCreated} besoin(s) créé(s) · objectif mensuel : ${fmt(r.monthlyGoal, currentProject().currency)}.`);
    await refreshProjects(); renderProjectTab();
  } catch {}
};
