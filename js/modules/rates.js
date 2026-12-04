// Market rates: you type in the day's broiler, egg and chick rates; the app keeps the history and uses it for "if sold today".
import * as UI from '../core/ui.js';
import { esc, today, addDays, fmtDate, fmtDay, fmtNum, fmtDec } from '../core/utils.js';
import { getSettings, saveSettings } from '../core/settings.js';
import { CITIES, RATE_FIELDS } from '../core/consts.js';
import { lineChart } from '../core/charts.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';

const $ = window.jQuery;
const mem = { city: null, field: 'broiler' };

export async function rateForm({ city = getSettings().city, date = today() } = {}) {
  Auth.require('rates.edit');
  const existing = Calc.ratesFor(city, date);
  const last = S.all('rates').filter((r) => r.city === city).sort((a, b) => b.date.localeCompare(a.date))[0];
  const base = existing?.values || last?.values || {};
  return UI.formModal({
    title: "Today's market rates", submitLabel: 'Save rates', size: 'lg',
    body: `<div class="row g-3">${UI.field('City', `<select name="city" class="form-select">${UI.simpleOptions(CITIES, city)}</select>`, { cls: 'col-6' })}${UI.field('Date', UI.input('date', date, { type: 'date', attrs: `max="${today()}"` }), { cls: 'col-6' })}
      <div class="col-12 small text-muted-2">Type the rates you got from the market or your dealer. Leave a box empty if you do not have that rate.${last && !existing ? ` Boxes start with the last rates (${esc(fmtDay(last.date))}), so change only what moved.` : ''}</div>
      ${RATE_FIELDS.map((f) => UI.field(`${esc(f.label)} <small class="text-muted-2">${esc(f.unit)}</small>`, UI.numInput(f.id, base[f.id]), { cls: 'col-6' })).join('')}</div>`,
    onShown($el) {
      $el.on('change', '[name=city],[name=date]', () => {
        const r = Calc.ratesFor($el.find('[name=city]').val(), $el.find('[name=date]').val());
        if (r) RATE_FIELDS.forEach((f) => $el.find(`[name=${f.id}]`).val(r.values[f.id] || ''));
      });
    },
    onSubmit: async (v) => {
      if (v.date > today()) throw new Error('The date cannot be in the future.');
      const values = Object.fromEntries(RATE_FIELDS.map((f) => [f.id, UI.val(v[f.id])]).filter(([, n]) => n > 0));
      if (!Object.keys(values).length) throw new Error('Enter at least one rate.');
      const old = Calc.ratesFor(v.city, v.date);
      const rec = await S.save('rates', { ...(old || {}), id: old?.id || `${v.city}_${v.date}`, city: v.city, date: v.date, values });
      if (v.city !== getSettings().city && !mem.city) saveSettings({ city: v.city });
      UI.toast('Rates saved'); return rec;
    },
  });
}

export default {
  live: true,
  async render(el) {
    const $el = $(el); const canEdit = Auth.can('rates.edit');
    const city = mem.city || getSettings().city; const field = mem.field;
    const fld = RATE_FIELDS.find((f) => f.id === field) || RATE_FIELDS[0];
    const cityRates = S.all('rates').filter((r) => r.city === city).sort((a, b) => b.date.localeCompare(a.date));
    const latest = cityRates[0];
    const tiles = RATE_FIELDS.map((f) => { const r = Calc.latestRate(f.id, city); if (!r) return '';
      return `<button type="button" class="tile text-start border-0 pick-field ${f.id === fld.id ? 'good' : ''}" data-f="${f.id}" style="cursor:pointer"><div class="stat-l"><i class="bi ${f.icon.replace(/^bi-/, 'bi-')}"></i>${esc(f.label)}</div><div class="stat-v money">${fmtNum(r.value)}</div>
        <div class="stat-s ${r.change > 0 ? 'text-pos' : r.change < 0 ? 'text-neg' : ''}">${r.change ? `${r.change > 0 ? '▲' : '▼'} ${fmtNum(Math.abs(r.change))} · ` : ''}${esc(f.unit)}${r.date !== today() ? ` · ${esc(fmtDay(r.date))}` : ''}</div></button>`; }).join('');
    const series = cityRates.filter((r) => r.values[fld.id]).slice(0, 30).reverse();
    const stale = latest && latest.date < addDays(today(), -1);
    $el.html(`${UI.pageHeader('Market rates', canEdit ? '<button class="btn btn-primary btn-new"><i class="bi bi-pencil-square"></i>Update</button>' : '')}
      <select class="form-select mb-3 city-sel">${UI.simpleOptions(CITIES, city)}</select>
      ${latest ? '' : UI.emptyState(`No rates for ${city} yet. Add today's broiler and egg rates and the app will use them to estimate what your birds are worth.`, 'graph-up-arrow', canEdit ? '<button class="btn btn-primary btn-new">Add rates</button>' : '')}
      ${stale ? `<div class="attn warn"><i class="lead bi bi-clock-history"></i><span>These rates are from ${esc(fmtDay(latest.date))}. Update them for today.</span></div>` : ''}
      ${latest ? `<div class="tiles">${tiles}</div>
        <div class="p-card"><h2><i class="bi bi-graph-up"></i>${esc(fld.label)} · ${esc(fld.unit)}</h2>${series.length > 1 ? lineChart({ labels: series.map((r) => r.date.slice(8) + '/' + r.date.slice(5, 7)), series: [{ name: fld.label, color: 'var(--c-primary)', data: series.map((r) => r.values[fld.id]) }] }) : '<div class="text-muted-2 small">Add rates on more days to see the trend.</div>'}</div>
        <h2 class="sec-title"><i class="bi bi-clock-history"></i>History</h2><div class="list-card mb-3">${cityRates.slice(0, 20).map((r) => `<div class="list-row" data-d="${esc(r.date)}"><span class="ico y"><i class="bi bi-calendar-event"></i></span><div class="main"><div class="title">${esc(fmtDate(r.date))}</div>
          <div class="sub">${RATE_FIELDS.filter((f) => r.values[f.id]).slice(0, 4).map((f) => `${esc(f.label)} ${fmtNum(r.values[f.id])}`).join(' · ')}</div></div>${canEdit ? '<i class="bi bi-pencil text-muted-2"></i>' : ''}</div>`).join('')}</div>` : ''}
      <div class="small text-muted-2 mb-4">Rates are typed in by you, because rates differ every market and change through the day. They are not downloaded from any website.</div>`);
    $el.on('click', '.btn-new', () => rateForm({ city }));
    $el.on('change', '.city-sel', function () { mem.city = this.value; document.dispatchEvent(new CustomEvent('data:changed')); });
    $el.on('click', '.pick-field', function () { mem.field = this.dataset.f; document.dispatchEvent(new CustomEvent('data:changed')); });
    $el.on('click', '[data-d]', function () { if (canEdit) rateForm({ city, date: this.dataset.d }); });
  },
};
