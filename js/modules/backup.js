// Backup and restore. The data lives only on this phone, so a regular backup file is the safety net.
import * as UI from '../core/ui.js';
import { esc, today, fmtDate, fmtNum, downloadFile } from '../core/utils.js';
import { CONFIG } from '../config.js';
import { getSettings, replaceSettings, pref } from '../core/settings.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';

const $ = window.jQuery;
const APP_TAG = 'poultry-munshi';

export async function buildBackup() {
  const data = await S.exportAll();
  return { app: APP_TAG, backupVersion: CONFIG.BACKUP_VERSION, appVersion: CONFIG.APP_VERSION, exportedAt: new Date().toISOString(), data, settings: getSettings(), users: Auth.exportUsers() };
}

export async function downloadBackup() {
  const b = await buildBackup();
  downloadFile(`poultry-munshi-backup-${today()}.json`, JSON.stringify(b), 'application/json');
  pref.set('lastBackup', today());
  return b;
}

function validate(b) {
  if (!b || b.app !== APP_TAG || typeof b.data !== 'object') throw new Error('This is not a Poultry Munshi backup file.');
  if (b.backupVersion > CONFIG.BACKUP_VERSION) throw new Error('This backup comes from a newer version of the app. Update the app first.');
}

async function restoreFrom(file) {
  const text = await file.text(); let b;
  try { b = JSON.parse(text); } catch { throw new Error('The file could not be read. Choose a backup file you saved from this app.'); }
  validate(b);
  const counts = `${fmtNum((b.data.flocks || []).length)} flocks, ${fmtNum((b.data.txns || []).length)} money entries, ${fmtNum((b.data.logs || []).length)} daily logs`;
  const when = b.exportedAt ? fmtDate(b.exportedAt.slice(0, 10)) : 'unknown date';
  if (!await UI.confirmDialog(`Restore the backup from ${when}? It has ${counts}. Everything now on this phone will be replaced. This cannot be undone.`, { title: 'Replace all data?', okLabel: 'Restore', okClass: 'btn-danger' })) return;
  await UI.withLoading(async () => {
    await S.replaceAll(b.data);
    if (b.settings) replaceSettings(b.settings);
    if (b.users?.length) Auth.importUsers(b.users);
  }, 'Restoring…');
  UI.toast('Backup restored. Opening the app again…');
  setTimeout(() => { Auth.logout(); location.reload(); }, 900);
}

export default {
  live: false,
  async render(el) {
    const $el = $(el); const last = pref.get('lastBackup');
    const age = last ? Math.floor((Date.now() - new Date(last).getTime()) / 864e5) : null;
    const counts = [['farms', 'Farms'], ['flocks', 'Flocks'], ['logs', 'Daily logs'], ['txns', 'Money entries'], ['parties', 'Parties']].map(([k, label]) => [label, S.all(k).length]);
    $el.html(`${UI.pageHeader('Backup and restore')}
      <div class="attn ${age == null || age > 7 ? 'warn' : 'info'}"><i class="lead bi bi-${age == null || age > 7 ? 'exclamation-triangle' : 'shield-check'}"></i><span>${age == null ? 'You have never taken a backup. If this phone is lost or reset, your records are gone.' : age > 7 ? `Last backup was ${age} days ago. Take a new one.` : `Last backup ${age === 0 ? 'today' : age + ' day(s) ago'}. Good.`}</span></div>
      <div class="p-card"><h2><i class="bi bi-cloud-arrow-down"></i>Save a backup</h2><p class="small text-muted-2">Saves one file with all your flocks, daily logs, money, parties, settings and team. Send it to yourself on WhatsApp or email, or keep it in Google Drive.</p>
        <button class="btn btn-primary w-100 btn-save"><i class="bi bi-download"></i>Download backup file</button></div>
      <div class="p-card"><h2><i class="bi bi-cloud-arrow-up"></i>Restore from a backup</h2><p class="small text-muted-2">Choose a backup file you saved earlier. This replaces everything on this phone. Use it to move to a new phone.</p>
        <input type="file" accept=".json,application/json" class="d-none file-in"><button class="btn btn-outline-danger w-100 btn-restore"><i class="bi bi-upload"></i>Choose backup file</button></div>
      <div class="p-card"><h2><i class="bi bi-database"></i>What is on this phone</h2>${counts.map(([k, n]) => `<div class="kv"><span>${esc(k)}</span><b>${fmtNum(n)}</b></div>`).join('')}</div>
      <div class="p-card" style="border-color:var(--c-red)"><h2 style="color:var(--c-red)"><i class="bi bi-trash3"></i>Erase everything</h2><p class="small text-muted-2">Deletes all farm data and the team list from this phone. Save a backup first.</p><button class="btn btn-outline-danger w-100 btn-wipe">Erase all data…</button></div>`);
    $el.on('click', '.btn-save', async () => { try { await UI.withLoading(downloadBackup, 'Preparing…'); UI.toast('Backup saved to your downloads'); } catch (e) { UI.toastError(e); } });
    $el.on('click', '.btn-restore', () => $el.find('.file-in').trigger('click'));
    $el.on('change', '.file-in', async function () { const f = this.files?.[0]; this.value = ''; if (!f) return; try { await restoreFrom(f); } catch (e) { UI.toastError(e); } });
    $el.on('click', '.btn-wipe', async () => {
      const ok = await UI.formModal({ title: 'Erase all data', submitLabel: 'Erase everything', submitClass: 'btn-danger',
        body: '<p>This deletes <b>all</b> flocks, money, parties and the team list from this phone. It cannot be undone.</p><label class="form-label">Type ERASE to confirm</label><input name="word" class="form-control" autocomplete="off">',
        onSubmit: async (v) => { if (String(v.word).trim().toUpperCase() !== 'ERASE') throw new Error('Type the word ERASE to confirm.'); return true; } });
      if (!ok) return;
      await S.replaceAll({}); localStorage.clear(); sessionStorage.clear(); location.reload();
    });
  },
};
