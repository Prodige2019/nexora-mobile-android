// mobile-ui.js — NEXORA mobile : écrans qui diffèrent du PC (données locales, pas de fichiers/impression natifs).
// Chargé APRÈS features.js : remplace les fonctions équivalentes du PC.
(function () {
  'use strict';

  function downloadText(name, mime, text) {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: mime }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
    } catch { /* le téléchargement direct n'est pas garanti dans une WebView */ }
  }
  async function copyText(text, el) {
    try { await navigator.clipboard.writeText(text); toast('Copié dans le presse-papiers.'); }
    catch { if (el) { el.focus(); el.select(); } try { document.execCommand('copy'); toast('Copié.'); } catch { toast('Sélectionnez le texte puis copiez-le.'); } }
  }

  // ---- Business plan : aperçu plein écran (pas d'impression native sur téléphone) ----
  async function showReport(id) {
    const html = await api.reportHtml(id);
    const p = currentProject();
    const ov = document.createElement('div');
    ov.className = 'report-overlay';
    ov.innerHTML = `<div class="ro-bar"><button class="btn-ghost btn-sm" id="ro-close">✕ Fermer</button><span>Business plan — ${escapeHtml(p.name)}</span><button class="btn btn-gold btn-sm" id="ro-save">⬇ Enregistrer (HTML)</button></div><iframe class="ro-frame"></iframe>`;
    document.body.appendChild(ov);
    ov.querySelector('iframe').srcdoc = html;
    ov.querySelector('#ro-close').addEventListener('click', () => ov.remove());
    ov.querySelector('#ro-save').addEventListener('click', () => {
      downloadText(`Business-plan-${p.name.replace(/[^\w-]+/g, '_')}.html`, 'text/html', html);
      toast('Pour obtenir un PDF : ouvrez ce même plan sur votre PC (bouton « PDF / Imprimer »).');
    });
  }
  window.planPreview = showReport;
  window.planPdf = showReport;

  window.planCsv = async (id) => {
    const csv = await api.reportCsv(id);
    openModal(`
      <h3>📊 Données pour Excel</h3>
      <p style="color:var(--text-muted); font-size:13px; margin-top:-6px;">Copiez ce texte dans un message ou un e-mail à vous-même, puis collez-le dans Excel / Google Sheets (séparateur « ; »).</p>
      <textarea id="csv-text" rows="9" readonly style="font-family:monospace; font-size:11px;">${escapeHtml(csv)}</textarea>
      <div class="modal-actions"><button class="btn-ghost" onclick="closeModal()">Fermer</button><button class="btn-ghost" id="csv-dl">⬇ Télécharger</button><button class="btn btn-gold" id="csv-copy">📋 Copier</button></div>`);
    document.getElementById('csv-copy').addEventListener('click', () => copyText(csv, document.getElementById('csv-text')));
    document.getElementById('csv-dl').addEventListener('click', () => downloadText('business-plan.csv', 'text/csv', csv));
  };

  // ---- Paramètres : profil, sauvegarde par texte (comme avant), serveur facultatif ----
  window.renderSettingsView = async function renderSettingsViewLocal() {
    const main = document.getElementById('main-content');
    const [settings, health] = await Promise.all([api.getSettings(), api.health()]);
    const url = getServerUrl();
    main.innerHTML = `
      <div class="page-header"><div><h1 class="page-title">Paramètres</h1><div class="page-subtitle">Profil, sauvegarde et connexion au PC</div></div></div>
      <div class="card">
        <div class="metric-label" style="margin-bottom:10px;">Mon profil</div>
        <div class="form-group"><label>Nom (business plan et relances)</label><input type="text" id="st-owner" value="${escapeAttr(settings.ownerName || '')}" /></div>
        <div class="form-group"><label>Indicatif pays (pour WhatsApp)</label><input type="text" id="st-cc" value="${escapeAttr(settings.countryCode || '242')}" /></div>
        <button class="btn btn-gold" id="st-save">Enregistrer</button>
      </div>
      <div class="card" style="margin-top:16px;">
        <div class="metric-label" style="margin-bottom:10px;">💾 Sauvegarde de mes données</div>
        <p class="hint-text">Vos données sont uniquement sur ce téléphone. Générez une sauvegarde régulièrement et envoyez-la-vous (e-mail, WhatsApp, Drive).</p>
        <button class="btn btn-gold" id="bk-gen" style="width:100%; margin:8px 0;">📤 Générer ma sauvegarde</button>
        <div id="bk-out" class="hidden">
          <textarea id="bk-text" rows="5" readonly style="font-family:monospace; font-size:11px;"></textarea>
          <div style="display:flex; gap:8px; margin-top:6px;"><button class="btn-ghost" id="bk-copy" style="flex:1;">📋 Copier</button><button class="btn-ghost" id="bk-dl" style="flex:1;">⬇ Fichier</button></div>
        </div>
        <hr style="border-color:var(--border); margin:16px 0;" />
        <div class="form-group"><label>Restaurer (collez le texte, ou choisissez le fichier)</label>
          <textarea id="bk-restore" rows="4" style="font-family:monospace; font-size:11px;" placeholder='{"app":"NEXORA",...}'></textarea>
          <input type="file" id="bk-file" accept=".json,application/json,text/plain" style="margin-top:6px;" /></div>
        <button class="btn btn-gold" id="bk-go">♻️ Restaurer (ajoute ce qui manque)</button>
      </div>
      <div class="card" style="margin-top:16px;">
        <div class="metric-label" style="margin-bottom:10px;">🌐 Mon PC NEXORA <span style="color:var(--text-faint); font-weight:400;">(facultatif)</span></div>
        <p class="hint-text">Sert à deux choses : importer vos projets depuis NEXORA sur PC, et activer l'assistant IA rédigé (si une clé API est configurée sur le PC). L'application fonctionne sans.</p>
        <div class="form-group"><label>Adresse du serveur</label><input type="text" id="srv-url" placeholder="http://192.168.1.20:4287" value="${escapeAttr(url)}" /></div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;"><button class="btn-ghost" id="srv-save">Enregistrer</button><button class="btn btn-gold" id="srv-import">📥 Importer mes projets depuis le PC</button></div>
        <div class="kv" style="margin-top:12px;"><span>Assistant IA</span><span>${health.aiConfigured ? 'Connecté' : 'Conseiller local actif'}</span></div>
        <div class="kv"><span>Version</span><span>${escapeHtml(health.version)}</span></div>
      </div>`;

    document.getElementById('st-save').addEventListener('click', async () => {
      try { await api.saveSettings({ ownerName: document.getElementById('st-owner').value, countryCode: document.getElementById('st-cc').value }); toast('Paramètres enregistrés.'); } catch {}
    });
    document.getElementById('bk-gen').addEventListener('click', async () => {
      const payload = await api.exportAll(), text = JSON.stringify(payload);
      document.getElementById('bk-text').value = text; document.getElementById('bk-out').classList.remove('hidden');
      toast(`Sauvegarde générée : ${payload.projects.length} projet(s).`);
    });
    document.getElementById('bk-copy').addEventListener('click', () => copyText(document.getElementById('bk-text').value, document.getElementById('bk-text')));
    document.getElementById('bk-dl').addEventListener('click', () => downloadText('nexora-sauvegarde.json', 'application/json', document.getElementById('bk-text').value));
    document.getElementById('bk-file').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) document.getElementById('bk-restore').value = await f.text(); });
    document.getElementById('bk-go').addEventListener('click', async () => {
      const text = document.getElementById('bk-restore').value.trim();
      if (!text) return toast("Collez d'abord le texte de sauvegarde.", true);
      let data; try { data = JSON.parse(text); } catch { return toast("Ce texte n'est pas une sauvegarde valide.", true); }
      try { const r = await api.restoreBackup(data); const n = Object.values(r.added).reduce((a, b) => a + b, 0); await refreshProjects(); toast(`Restauration terminée : ${n} élément(s) ajouté(s).`); renderSidebarNav(); } catch {}
    });
    document.getElementById('srv-save').addEventListener('click', () => {
      const v = document.getElementById('srv-url').value.trim();
      if (v) setServerUrl(v); else localStorage.removeItem('nexora_server_url');
      toast('Adresse enregistrée.'); renderSettingsView();
    });
    document.getElementById('srv-import').addEventListener('click', async (e) => {
      const v = document.getElementById('srv-url').value.trim().replace(/\/$/, '');
      if (!v) return toast("Renseignez d'abord l'adresse du serveur.", true);
      setServerUrl(v);
      const btn = e.target; btn.disabled = true; btn.textContent = 'Import en cours…';
      try {
        const res = await fetch(`${v}/api/backup`);
        if (!res.ok) throw new Error(`Le serveur a répondu ${res.status}`);
        const r = await api.restoreBackup(await res.json());
        const n = Object.values(r.added).reduce((a, b) => a + b, 0);
        await refreshProjects(); renderSidebarNav();
        toast(n ? `Import terminé : ${n} élément(s) ajouté(s).` : 'Tout est déjà à jour sur ce téléphone.');
      } catch (err) { toast(`Erreur d'import : ${err.message}`, true); }
      finally { btn.disabled = false; btn.textContent = '📥 Importer mes projets depuis le PC'; }
    });
  };
})();
