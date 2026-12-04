// Health: vaccine schedule for every running flock, and a simple record of disease cases and treatment.
import * as UI from '../core/ui.js';
import { esc, today, addDays, daysBetween, clean, fmtDate, fmtDay, fmtNum } from '../core/utils.js';
import { flockOption } from '../core/views.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';

const $ = window.jQuery;
const ROUTES = ['Drinking water', 'Eye drop', 'Spray', 'Injection', 'Wing web', 'Feed'];
const flockSelect = (selected, name = 'flockId') => {
  const list = S.scoped('flocks').filter((f) => f.status !== 'closed' || f.id === selected).sort((a, b) => b.placedDate.localeCompare(a.placedDate));
  return `<select name="${name}" class="form-select">${list.map((f) => `<option value="${esc(f.id)}" ${f.id === selected ? 'selected' : ''}>${esc(flockOption(f))}</option>`).join('')}</select>`;
};

export async function vaccineForm(v = null, flockId = null) {
  Auth.require('health.edit');
  if (!S.scoped('flocks').length) { UI.toast('Start a flock first.', 'info'); return null; }
  const f0 = S.get('flocks', v?.flockId || flockId) || Calc.activeFlocks()[0] || S.scoped('flocks')[0];
  return UI.formModal({
    title: v ? 'Edit vaccine' : 'Add vaccine', submitLabel: 'Save',
    body: `<div class="row g-3">${UI.field('Flock', flockSelect(f0.id))}
      ${UI.field('Vaccine / treatment', UI.input('name', v?.name, { ph: 'e.g. ND Lasota', attrs: 'maxlength="60"' }))}
      ${UI.field('Due date', UI.input('dueDate', v?.dueDate || today(), { type: 'date' }), { cls: 'col-6' })}
      ${UI.field('How given', `<select name="route" class="form-select"><option value="">–</option>${UI.simpleOptions(ROUTES, v?.route)}</select>`, { cls: 'col-6' })}
      ${UI.field('Note', UI.input('note', v?.note))}</div>`,
    onSubmit: async (x) => {
      const name = clean(x.name, 60); if (!name) throw new Error('Enter the vaccine name.');
      if (!x.dueDate) throw new Error('Choose the due date.');
      const f = S.get('flocks', x.flockId);
      return S.save('vaccines', { ...(v || { status: 'pending' }), flockId: x.flockId, name, dueDate: x.dueDate, route: x.route, note: clean(x.note, 200), day: f ? daysBetween(f.placedDate, x.dueDate) + 1 : v?.day });
    },
  });
}

async function markDone(v) {
  return UI.formModal({
    title: `${v.name} given`, submitLabel: 'Mark as done',
    body: `<div class="row g-3">${UI.field('Date given', UI.input('date', today(), { type: 'date' }))}${UI.field('Brand / batch / note (optional)', UI.input('note', v.note))}</div>`,
    onSubmit: async (x) => { await S.save('vaccines', { ...v, status: 'done', doneDate: x.date || today(), note: clean(x.note, 200) }); UI.toast('Marked as done'); return true; },
  });
}

export async function caseForm(c = null, flockId = null) {
  Auth.require('health.edit');
  if (!S.scoped('flocks').length) { UI.toast('Start a flock first.', 'info'); return null; }
  const f0 = S.get('flocks', c?.flockId || flockId) || Calc.activeFlocks()[0] || S.scoped('flocks')[0];
  return UI.formModal({
    title: c ? 'Edit case' : 'Record a health problem', submitLabel: 'Save', size: 'lg',
    body: `<div class="row g-3">${UI.field('Flock', flockSelect(f0.id))}${UI.field('Date', UI.input('date', c?.date || today(), { type: 'date' }), { cls: 'col-6' })}
      ${UI.field('Birds affected', UI.numInput('affected', c?.affected), { cls: 'col-6' })}
      ${UI.field('What did you see?', `<textarea name="symptoms" class="form-control" rows="2" maxlength="300" placeholder="e.g. watery droppings, sneezing, low feed">${esc(c?.symptoms || '')}</textarea>`)}
      ${UI.field('Disease (if known)', UI.input('disease', c?.disease, { ph: 'e.g. Ranikhet, CRD, coccidiosis' }))}
      ${UI.field('Treatment given', `<textarea name="treatment" class="form-control" rows="2" maxlength="300" placeholder="Medicine, dose, how many days">${esc(c?.treatment || '')}</textarea>`)}
      ${UI.field('Status', UI.seg('status', [{ value: 'open', label: 'Being treated' }, { value: 'resolved', label: 'Recovered' }], c?.status || 'open'))}</div>`,
    onSubmit: async (x) => {
      if (!clean(x.symptoms, 300) && !clean(x.disease, 80)) throw new Error('Write what you saw or the disease name.');
      return S.save('cases', { ...(c || {}), flockId: x.flockId, date: x.date || today(), affected: Math.round(UI.val(x.affected)), symptoms: clean(x.symptoms, 300), disease: clean(x.disease, 80), treatment: clean(x.treatment, 300), status: x.status });
    },
  });
}

const mem = { tab: 'vaccines', fid: '' }; // survives the automatic redraw after a save
const GROUPS = [['late', 'Late', 'bad'], ['today', 'Due today', 'warn'], ['soon', 'Next 3 days', 'info'], ['later', 'Later', '']];

function vaccineRow(v, canEdit) {
  const f = S.get('flocks', v.flockId); const st = Calc.vaccineState(v); const diff = daysBetween(today(), v.dueDate);
  const when = v.status === 'done' ? `Given ${fmtDate(v.doneDate || v.dueDate)}` : diff < 0 ? `${-diff} day(s) late` : diff === 0 ? 'Today' : `In ${diff} day(s) · ${fmtDay(v.dueDate)}`;
  return `<div class="list-row" data-v="${esc(v.id)}"><span class="ico ${v.status === 'done' ? 'g' : st === 'late' ? 'r' : st === 'today' ? 'y' : 'b'}"><i class="bi bi-shield-${v.status === 'done' ? 'check' : 'plus'}"></i></span>
    <div class="main"><div class="title">${esc(v.name)}</div><div class="sub">${esc(Calc.flockName(f))} · ${esc(when)}${v.route ? ` · ${esc(v.route)}` : ''}</div></div>
    ${canEdit ? `${v.status === 'done' ? '' : `<button class="btn btn-sm btn-primary v-done">Done</button>`}<button class="btn btn-sm btn-light btn-icon ms-1 v-menu" aria-label="More"><i class="bi bi-three-dots-vertical"></i></button>` : ''}</div>`;
}

export default {
  live: true,
  async render(el, { query }) {
    const $el = $(el); const canEdit = Auth.can('health.edit');
    if (query.tab) mem.tab = query.tab === 'cases' ? 'cases' : 'vaccines';
    if (query.flock !== undefined) mem.fid = query.flock;
    let { tab, fid } = mem;
    const draw = () => {
      const flocks = S.scoped('flocks'); const ids = new Set(flocks.filter((f) => !fid || f.id === fid).map((f) => f.id));
      const vacs = S.all('vaccines').filter((v) => ids.has(v.flockId));
      const active = new Set(flocks.filter((f) => f.status !== 'closed').map((f) => f.id));
      const pending = vacs.filter((v) => v.status !== 'done' && active.has(v.flockId)).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      const done = vacs.filter((v) => v.status === 'done').sort((a, b) => (b.doneDate || '').localeCompare(a.doneDate || '')).slice(0, 15);
      const cases = S.all('cases').filter((c) => ids.has(c.flockId)).sort((a, b) => b.date.localeCompare(a.date));
      const filter = flocks.length > 1 ? `<select class="form-select mb-3 f-filter"><option value="">All flocks</option>${flocks.map((f) => `<option value="${esc(f.id)}" ${f.id === fid ? 'selected' : ''}>${esc(flockOption(f))}</option>`).join('')}</select>` : '';
      let body;
      if (tab === 'vaccines') {
        const sections = GROUPS.map(([k, label, cls]) => { const list = pending.filter((v) => Calc.vaccineState(v) === k); return list.length ? `<h2 class="sec-title"><span class="pill ${cls ? 'pill-' + (cls === 'bad' ? 'bad' : cls === 'warn' ? 'warn' : 'info') : ''}">${label}</span></h2><div class="list-card">${list.map((v) => vaccineRow(v, canEdit)).join('')}</div>` : ''; }).join('');
        body = `${sections || UI.emptyState(active.size ? 'No vaccines are waiting. Good work!' : 'Start a flock to get its vaccine schedule.', 'shield-check')}
          ${done.length ? `<h2 class="sec-title"><i class="bi bi-check2-circle"></i>Recently given</h2><div class="list-card">${done.map((v) => vaccineRow(v, canEdit)).join('')}</div>` : ''}
          <div class="small text-muted-2 my-3">The schedules are common starting points for Pakistan. Always confirm the programme with your poultry doctor, because it changes with area and disease pressure.</div>`;
      } else {
        body = cases.length ? `<div class="list-card">${cases.map((c) => `<div class="list-row" data-c="${esc(c.id)}"><span class="ico ${c.status === 'resolved' ? 'g' : 'r'}"><i class="bi bi-bandaid"></i></span>
          <div class="main"><div class="title">${esc(c.disease || c.symptoms)}</div><div class="sub">${esc(Calc.flockName(S.get('flocks', c.flockId)))} · ${fmtDate(c.date)}${c.affected ? ` · ${fmtNum(c.affected)} birds` : ''}${c.treatment ? ` · ${esc(c.treatment)}` : ''}</div></div>
          <span class="pill ${c.status === 'resolved' ? 'pill-ok' : 'pill-warn'}">${c.status === 'resolved' ? 'Recovered' : 'Treating'}</span></div>`).join('')}</div>` : UI.emptyState('No health problems recorded', 'heart-pulse');
      }
      $el.html(`${UI.pageHeader('Health', canEdit ? `<button class="btn btn-primary btn-add"><i class="bi bi-plus-lg"></i>${tab === 'cases' ? 'Problem' : 'Vaccine'}</button>` : '')}
        <div class="seg-tabs"><button data-tab="vaccines" class="${tab === 'vaccines' ? 'active' : ''}">Vaccines${pending.length ? ` (${pending.length})` : ''}</button><button data-tab="cases" class="${tab === 'cases' ? 'active' : ''}">Health problems</button></div>${filter}${body}`);
    };
    draw();
    $el.on('click', '[data-tab]', function () { tab = mem.tab = this.dataset.tab; draw(); });
    $el.on('change', '.f-filter', function () { fid = mem.fid = this.value; draw(); });
    $el.on('click', '.btn-add', () => (tab === 'cases' ? caseForm(null, fid) : vaccineForm(null, fid)));
    $el.on('click', '.v-done', function () { markDone(S.get('vaccines', $(this).closest('[data-v]').data('v'))); });
    $el.on('click', '.v-menu', function () {
      const v = S.get('vaccines', $(this).closest('[data-v]').data('v'));
      UI.actionSheet(v.name, [
        v.status === 'done' ? { icon: 'arrow-counterclockwise', label: 'Mark as not done', onClick: () => S.save('vaccines', { ...v, status: 'pending', doneDate: null }) } : null,
        { icon: 'pencil', label: 'Edit', onClick: () => vaccineForm(v) },
        { icon: 'trash', label: 'Delete', danger: true, onClick: async () => { if (await UI.confirmDialog('Delete this vaccine?', { okLabel: 'Delete', okClass: 'btn-danger' })) S.remove('vaccines', v.id); } },
      ]);
    });
    $el.on('click', '[data-c]', function () {
      const c = S.get('cases', $(this).data('c')); if (!canEdit) return;
      UI.actionSheet(c.disease || 'Health problem', [
        { icon: 'pencil', label: 'Edit', onClick: () => caseForm(c) },
        c.status !== 'resolved' ? { icon: 'check2-circle', label: 'Mark as recovered', onClick: () => S.save('cases', { ...c, status: 'resolved' }) } : null,
        { icon: 'trash', label: 'Delete', danger: true, onClick: async () => { if (await UI.confirmDialog('Delete this record?', { okLabel: 'Delete', okClass: 'btn-danger' })) S.remove('cases', c.id); } },
      ]);
    });
  },
};
