// Assets: things the farm owns (sheds, generators, equipment, stock) so you can see what the business is worth.
import * as UI from '../core/ui.js';
import { esc, today, clean, fmtDate, fmtNum, sum, groupBy } from '../core/utils.js';
import { money } from '../core/views.js';
import { getSettings, saveSettings } from '../core/settings.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';

const $ = window.jQuery;

export async function assetForm(a = null) {
  Auth.require('assets.edit');
  const types = getSettings().assetTypes;
  return UI.formModal({
    title: a ? 'Edit asset' : 'New asset', submitLabel: 'Save asset',
    body: `<div class="row g-3">${UI.field('Name', UI.input('name', a?.name, { ph: 'e.g. 20 kVA generator', attrs: 'maxlength="60"' }))}
      ${UI.field('Type', `<select name="type" class="form-select">${UI.simpleOptions(types, a?.type || types[0])}<option value="__new__">＋ New type…</option></select>`, { cls: 'col-12' })}
      <div class="col-12 d-none new-type"><input name="newType" class="form-control" maxlength="40" placeholder="Name of the new type"></div>
      ${UI.field('Value (Rs)', UI.numInput('value', a?.value), { cls: 'col-6' })}${UI.field('Date', UI.input('date', a?.date || today(), { type: 'date' }), { cls: 'col-6' })}
      ${UI.field('Note', UI.input('note', a?.note))}</div>`,
    onShown($el) { $el.on('change', '[name=type]', function () { $el.find('.new-type').toggleClass('d-none', this.value !== '__new__'); }); },
    onSubmit: async (v) => {
      const name = clean(v.name, 60); if (!name) throw new Error('Enter the asset name.');
      let type = v.type;
      if (type === '__new__') { type = clean(v.newType, 40); if (!type) throw new Error('Type the name of the new type.'); if (!types.includes(type)) saveSettings({ assetTypes: [...types, type] }); }
      return S.save('assets', { ...(a || {}), name, type, value: Math.round(UI.val(v.value)), date: v.date || today(), note: clean(v.note, 200) });
    },
  });
}

export default {
  live: true,
  async render(el) {
    const $el = $(el); const list = S.scoped('assets').sort((a, b) => a.name.localeCompare(b.name)); const canEdit = Auth.can('assets.edit');
    const by = [...groupBy(list, (a) => a.type || 'Other')].map(([type, items]) => ({ type, items, total: sum(items, (x) => x.value) })).sort((a, b) => b.total - a.total);
    $el.html(`${UI.pageHeader('Assets', canEdit ? '<button class="btn btn-primary btn-new"><i class="bi bi-plus-lg"></i>Asset</button>' : '')}
      ${list.length ? `<div class="tiles"><div class="tile good"><div class="stat-l">Total value</div><div class="stat-v money">${money(sum(list, (a) => a.value))}</div><div class="stat-s">${list.length} item(s)</div></div></div>
      ${by.map((g) => `<h2 class="sec-title"><i class="bi bi-tools"></i>${esc(g.type)}<span class="link text-muted-2">${money(g.total)}</span></h2><div class="list-card">${g.items.map((a) => `<button type="button" class="list-row" data-id="${esc(a.id)}"><span class="ico b"><i class="bi bi-tools"></i></span>
        <div class="main"><div class="title">${esc(a.name)}</div><div class="sub">${esc(fmtDate(a.date))}${a.note ? ` · ${esc(a.note)}` : ''}</div></div><div class="end"><span class="money">${fmtNum(a.value)}</span></div></button>`).join('')}</div>`).join('')}`
    : UI.emptyState('No assets yet. Add sheds, generators, cooling pads and other equipment.', 'tools', canEdit ? '<button class="btn btn-primary btn-new">Add asset</button>' : '')}`);
    $el.on('click', '.btn-new', () => assetForm());
    $el.on('click', '[data-id]', function () {
      if (!canEdit) return; const a = S.get('assets', this.dataset.id);
      UI.actionSheet(a.name, [{ icon: 'pencil', label: 'Edit', onClick: () => assetForm(a) },
        { icon: 'trash', label: 'Delete', danger: true, onClick: async () => { if (await UI.confirmDialog('Delete this asset?', { okLabel: 'Delete', okClass: 'btn-danger' })) S.remove('assets', a.id); } }]);
    });
  },
};
