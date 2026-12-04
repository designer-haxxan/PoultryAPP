// Team: staff list, daily attendance (everyone is present unless marked) and payroll.
import * as UI from '../core/ui.js';
import { esc, today, addDays, clean, monthKey, daysInMonth, fmtDate, fmtWeekday, fmtNum, dateLocale } from '../core/utils.js';
import { money, signed, moneyCls, txnRow } from '../core/views.js';
import { ROLE_JOBS } from '../core/consts.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';
import { expenseForm, openTxn } from './money.js';

const $ = window.jQuery;
const STATUS = [['present', 'Present', 'g', 'check2'], ['absent', 'Absent', 'r', 'x-lg'], ['half', 'Half day', 'y', 'hourglass-split'], ['leave', 'Paid leave', 'b', 'airplane']];
const monthLabel = (key) => new Date(`${key}-01T00:00:00`).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });
const shiftMonth = (key, k) => { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const activeStaff = () => S.scoped('employees').filter((e) => e.status !== 'left').sort((a, b) => a.name.localeCompare(b.name));

export async function employeeForm(e = null) {
  Auth.require('team.edit');
  return UI.formModal({
    title: e ? 'Edit employee' : 'New employee', submitLabel: 'Save',
    body: `<div class="row g-3">${UI.field('Name', UI.input('name', e?.name, { attrs: 'maxlength="50"' }))}
      ${UI.field('Job', `<input name="job" class="form-control" list="jobs" value="${esc(e?.job || '')}" placeholder="e.g. Labour, Supervisor"><datalist id="jobs">${ROLE_JOBS.map((j) => `<option value="${esc(j)}">`).join('')}</datalist>`, { cls: 'col-6' })}
      ${UI.field('Phone', UI.input('phone', e?.phone, { type: 'tel' }), { cls: 'col-6' })}
      ${UI.field('Monthly salary', UI.numInput('salary', e?.salary), { cls: 'col-6' })}${UI.field('Joined on', UI.input('joinDate', e?.joinDate || today(), { type: 'date' }), { cls: 'col-6' })}
      ${UI.field('Already owed to them', UI.numInput('opening', e?.openingBalance), { hint: 'Pay not yet given from before you started using the app. Use a minus if they owe you (advance).' })}
      ${e ? `<div class="col-12"><label class="form-check d-flex gap-2"><input type="checkbox" class="form-check-input" name="left" value="1" ${e.status === 'left' ? 'checked' : ''}>Has left the job</label></div>` : ''}</div>`,
    onSubmit: async (v) => {
      const name = clean(v.name, 50); if (!name) throw new Error('Enter the name.');
      const left = !!v.left;
      return S.save('employees', { ...(e || {}), name, job: clean(v.job, 40), phone: clean(v.phone, 30), salary: Math.round(UI.val(v.salary)), joinDate: v.joinDate || today(), openingBalance: Math.round(UI.val(v.opening)),
        status: left ? 'left' : 'active', leftDate: left ? (e?.leftDate || today()) : null });
    },
  });
}

async function setMark(empId, date, status) {
  const id = `${empId}_${date}`;
  if (status === 'present') { if (S.get('attendance', id)) await S.remove('attendance', id); return; }
  await S.save('attendance', { id, employeeId: empId, date, status });
}

// ---------- attendance tab ----------
function attendanceTab(state) {
  const date = state.date; const staff = activeStaff().filter((e) => (!e.joinDate || e.joinDate <= date) && (!e.leftDate || e.leftDate >= date));
  const canMark = Auth.can('attendance.edit');
  const counts = { present: 0, absent: 0, half: 0, leave: 0 };
  const rows = staff.map((e) => { const st = S.get('attendance', `${e.id}_${date}`)?.status || 'present'; counts[st]++; return { e, st }; });
  return `<div class="date-strip"><button class="btn btn-light btn-icon ds-prev" aria-label="Previous day"><i class="bi bi-chevron-left"></i></button>
      <div class="ds-mid">${date === today() ? 'Today' : esc(fmtWeekday(date))}<small>${esc(fmtDate(date))}</small><input type="date" class="ds-input" value="${date}" max="${today()}"></div>
      <button class="btn btn-light btn-icon ds-next" aria-label="Next day" ${date >= today() ? 'disabled' : ''}><i class="bi bi-chevron-right"></i></button></div>
    ${staff.length ? `<div class="small text-muted-2 mb-2">Everyone counts as present. Only tap if someone was absent, half day or on leave.</div>
      <div class="d-flex gap-2 flex-wrap mb-3"><span class="pill pill-ok">${counts.present} present</span>${counts.absent ? `<span class="pill pill-bad">${counts.absent} absent</span>` : ''}${counts.half ? `<span class="pill pill-warn">${counts.half} half</span>` : ''}${counts.leave ? `<span class="pill pill-info">${counts.leave} leave</span>` : ''}</div>
      ${rows.map(({ e, st }) => `<div class="p-card" style="padding:12px" data-e="${esc(e.id)}"><div class="d-flex align-items-center gap-2 mb-2"><span class="ico p"><i class="bi bi-person"></i></span><div class="flex-grow-1"><div class="fw-bold">${esc(e.name)}</div><div class="small text-muted-2">${esc(e.job || '')}</div></div></div>
        <div class="seg" style="display:grid;grid-template-columns:repeat(4,1fr)">${STATUS.map(([k, l]) => `<button type="button" class="mark ${st === k ? 'on' : ''}" data-s="${k}" ${canMark ? '' : 'disabled'} style="border:0;padding:9px 2px;border-radius:12px;font-weight:800;font-size:.8rem;${st === k ? 'background:var(--c-primary);color:var(--c-on-primary)' : 'background:var(--c-surface-2);color:var(--c-muted)'}">${l}</button>`).join('')}</div></div>`).join('')}`
      : UI.emptyState('No employees yet. Add your staff to keep attendance.', 'people', Auth.can('team.edit') ? '<button class="btn btn-primary btn-new"><i class="bi bi-plus-lg"></i>Add employee</button>' : '')}`;
}

// ---------- staff tab ----------
function staffTab() {
  const list = S.scoped('employees').sort((a, b) => (a.status === 'left') - (b.status === 'left') || a.name.localeCompare(b.name));
  const showMoney = Auth.seesMoney();
  return list.length ? `<div class="list-card">${list.map((e) => { const lg = showMoney ? Calc.employeeLedger(e.id) : null;
    return `<a class="list-row" href="#/team/${esc(e.id)}"><span class="ico p"><i class="bi bi-person"></i></span><div class="main"><div class="title">${esc(e.name)}${e.status === 'left' ? ' <span class="pill">Left</span>' : ''}</div><div class="sub">${esc(e.job || '')}${showMoney && e.salary ? ` · ${money(e.salary)} a month` : ''}</div></div>
      ${lg ? `<div class="end"><span class="money ${moneyCls(lg.payable)}">${signed(Math.round(lg.payable))}</span><small>to pay</small></div>` : '<i class="bi bi-chevron-right text-muted-2"></i>'}</a>`; }).join('')}</div>`
    : UI.emptyState('No employees yet', 'people');
}

// ---------- payroll tab ----------
function payrollTab(state) {
  const key = state.month; const staff = S.scoped('employees').filter((e) => e.status !== 'left' || (e.leftDate || '') >= `${key}-01`).filter((e) => !e.joinDate || e.joinDate.slice(0, 7) <= key);
  let tE = 0; let tP = 0;
  const rows = staff.map((e) => {
    const earned = Calc.monthEarned(e.id, key); const paid = S.all('txns').filter((t) => t.employeeId === e.id && t.kind === 'expense' && t.date.startsWith(key)).reduce((a, t) => a + t.amount, 0);
    const ma = Calc.monthAttendance(e.id, key); tE += earned; tP += paid;
    return `<div class="list-row" data-e="${esc(e.id)}"><span class="ico p"><i class="bi bi-person"></i></span><div class="main"><div class="title">${esc(e.name)}</div>
      <div class="sub">${ma.counts.present + ma.counts.leave} days worked${ma.counts.absent ? ` · ${ma.counts.absent} absent` : ''}${ma.counts.half ? ` · ${ma.counts.half} half` : ''} · earned ${money(earned)}</div></div>
      <div class="end"><span class="money">${money(paid)}</span><small>paid</small></div><button class="btn btn-sm btn-primary ms-2 pay-emp">Pay</button></div>`;
  }).join('');
  return `<div class="d-flex align-items-center justify-content-between mb-3"><button class="btn btn-light btn-icon m-prev" aria-label="Previous month"><i class="bi bi-chevron-left"></i></button><b>${esc(monthLabel(key))}</b>
      <button class="btn btn-light btn-icon m-next" aria-label="Next month" ${key >= monthKey(today()) ? 'disabled' : ''}><i class="bi bi-chevron-right"></i></button></div>
    <div class="tiles"><div class="tile"><div class="stat-l">Earned this month</div><div class="stat-v money">${money(tE)}</div></div><div class="tile ${tP >= tE ? 'good' : 'warn'}"><div class="stat-l">Paid this month</div><div class="stat-v money">${money(tP)}</div></div></div>
    ${staff.length ? `<div class="list-card mb-3">${rows}</div><div class="small text-muted-2 mb-4">Pay is worked out from the monthly salary and attendance. Days still to come this month are not counted yet.</div>` : UI.emptyState('No employees yet', 'people')}`;
}

// ---------- one employee ----------
function detail(el, id, setTitle) {
  const $el = $(el); const e = S.get('employees', id);
  if (!e) { $el.html(UI.emptyState('Employee not found', 'question-circle', '<a class="btn btn-primary" href="#/team">Back</a>')); return; }
  setTitle(e.name);
  const showMoney = Auth.seesMoney(); const canMark = Auth.can('attendance.edit');
  let month = monthKey(today());
  const draw = () => {
    const emp = S.get('employees', id); const lg = showMoney ? Calc.employeeLedger(id) : null; const ma = Calc.monthAttendance(id, month);
    const [y, m] = month.split('-').map(Number); const first = new Date(y, m - 1, 1).getDay(); const n = daysInMonth(month);
    let cells = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<div class="dow">${d}</div>`).join('') + '<div></div>'.repeat(first);
    for (let d = 1; d <= n; d++) {
      const iso = `${month}-${String(d).padStart(2, '0')}`; const off = iso > today() || (emp.joinDate && iso < emp.joinDate) || (emp.leftDate && iso > emp.leftDate);
      const st = ma.marks.get(iso) || 'present';
      cells += `<button type="button" class="day ${off ? 'off' : st === 'present' ? 'ok' : st === 'absent' ? 'miss' : ''} ${iso === today() ? 'today' : ''}" data-d="${iso}" ${off ? 'disabled' : ''} title="${st}" ${st === 'half' || st === 'leave' ? 'style="background:var(--c-warn-soft);color:var(--c-warn)"' : ''}>${d}</button>`;
    }
    $el.html(`${UI.pageHeader(emp.name, Auth.can('team.edit') ? '<button class="btn btn-light btn-icon btn-menu" aria-label="More"><i class="bi bi-three-dots-vertical"></i></button>' : '', '#/team', `${emp.job || ''}${emp.status === 'left' ? ' · left' : ''}`)}
      ${lg ? `<div class="tiles"><div class="tile ${lg.payable > 0 ? 'warn' : 'good'}"><div class="stat-l">To pay</div><div class="stat-v money">${signed(Math.round(lg.payable))}</div><div class="stat-s">Earned ${money(lg.earned)} · paid ${money(lg.taken)}</div></div>
        <div class="tile"><div class="stat-l">Monthly salary</div><div class="stat-v money">${money(emp.salary)}</div><div class="stat-s">${emp.phone ? esc(emp.phone) : ''}</div></div></div>
        ${Auth.can('expense.add') ? '<div class="d-flex gap-2 mb-3"><button class="btn btn-primary flex-grow-1 pay" data-k="salary"><i class="bi bi-cash"></i>Pay salary</button><button class="btn btn-light flex-grow-1 pay" data-k="advance">Give advance</button></div>' : ''}` : ''}
      <div class="p-card"><div class="d-flex align-items-center justify-content-between mb-3"><button class="btn btn-light btn-icon m-prev" aria-label="Previous month"><i class="bi bi-chevron-left"></i></button><b>${esc(monthLabel(month))}</b>
        <button class="btn btn-light btn-icon m-next" aria-label="Next month" ${month >= monthKey(today()) ? 'disabled' : ''}><i class="bi bi-chevron-right"></i></button></div><div class="cal">${cells}</div>
        <div class="small text-muted-2 mt-3">${ma.counts.present} present · ${ma.counts.absent} absent · ${ma.counts.half} half · ${ma.counts.leave} leave${canMark ? '. Tap a day to change it.' : ''}</div>
        ${showMoney ? `<div class="kv mt-2"><span>Earned this month so far</span><b>${money(Calc.monthEarned(id, month))}</b></div>` : ''}</div>
      ${lg ? `<h2 class="sec-title"><i class="bi bi-list-ul"></i>Payments</h2><div class="list-card mb-4">${lg.payments.map((t) => txnRow(t)).join('') || UI.emptyState('No payments yet', 'cash')}</div>` : ''}`);
  };
  draw();
  $el.on('click', '.m-prev', () => { month = shiftMonth(month, -1); draw(); });
  $el.on('click', '.m-next', () => { month = shiftMonth(month, 1); draw(); });
  $el.on('click', '.cal .day:not([disabled])', async function () {
    if (!canMark) return;
    const iso = this.dataset.d; const cur = S.get('attendance', `${id}_${iso}`)?.status || 'present';
    const order = STATUS.map((s) => s[0]); await setMark(id, iso, order[(order.indexOf(cur) + 1) % order.length]);
  });
  $el.on('click', '.pay', function () { expenseForm({ category: 'Salary', employeeId: id }); });
  $el.on('click', '[data-txn]', function () { openTxn(this.dataset.txn); });
  $el.on('click', '.btn-menu', () => UI.actionSheet(e.name, [
    { icon: 'pencil', label: 'Edit employee', onClick: () => employeeForm(S.get('employees', id)) },
    { icon: 'trash', label: 'Delete employee', danger: true, onClick: async () => {
      if (!await UI.confirmDialog('Delete this employee and their attendance? You can only delete someone with no salary entries.', { okLabel: 'Delete', okClass: 'btn-danger' })) return;
      try { await S.removeEmployee(id); UI.toast('Deleted'); location.hash = '#/team'; } catch (err) { UI.toastError(err); }
    } },
  ]));
}

const mem = { tab: 'attendance', date: null, month: monthKey(today()) };

export default {
  live: true,
  async render(el, { params, query, setTitle }) {
    if (params[0]) return detail(el, params[0], setTitle);
    const $el = $(el); const showMoney = Auth.seesMoney();
    if (query.tab) mem.tab = query.tab;
    if (!showMoney && mem.tab === 'payroll') mem.tab = 'attendance';
    if (!mem.date || mem.date > today()) mem.date = today();
    const draw = () => {
      const tabs = [['attendance', 'Attendance'], ['staff', 'Staff'], ...(showMoney ? [['payroll', 'Payroll']] : [])];
      const body = mem.tab === 'staff' ? staffTab() : mem.tab === 'payroll' ? payrollTab(mem) : attendanceTab(mem);
      $el.html(`${UI.pageHeader('Team', Auth.can('team.edit') ? '<button class="btn btn-primary btn-new"><i class="bi bi-plus-lg"></i>Employee</button>' : '')}
        <div class="seg-tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${mem.tab === k ? 'active' : ''}">${l}</button>`).join('')}</div>${body}`);
    };
    draw();
    $el.on('click', '[data-tab]', function () { mem.tab = this.dataset.tab; draw(); });
    $el.on('click', '.btn-new', () => employeeForm());
    $el.on('click', '.ds-prev', () => { mem.date = addDays(mem.date, -1); draw(); });
    $el.on('click', '.ds-next', () => { mem.date = addDays(mem.date, 1) > today() ? today() : addDays(mem.date, 1); draw(); });
    $el.on('change', '.ds-input', function () { if (this.value) { mem.date = this.value > today() ? today() : this.value; draw(); } });
    $el.on('click', '.mark', async function () {
      const id = $(this).closest('[data-e]').data('e'); await setMark(id, mem.date, this.dataset.s);
    });
    $el.on('click', '.m-prev', () => { mem.month = shiftMonth(mem.month, -1); draw(); });
    $el.on('click', '.m-next', () => { mem.month = shiftMonth(mem.month, 1); draw(); });
    $el.on('click', '.pay-emp', function () { const id = $(this).closest('[data-e]').data('e'); expenseForm({ category: 'Salary', employeeId: id }); });
    $el.on('click', '[data-e] .main', function () { location.hash = `#/team/${$(this).closest('[data-e]').data('e')}`; });
  },
};
