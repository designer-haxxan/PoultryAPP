// Money: sales, purchases, expenses and cash entries. Forms are exported for the quick-add sheet and other pages.
import * as UI from '../core/ui.js';
import { esc, today, addDays, num, clean, lc, debounce, fmtDate, fmtDay, fmtNum, fmtDec, round0, sum, toCSV, downloadFile, compressImage, AppError } from '../core/utils.js';
import { money, txnRow, txnTitle, txnSub, txnSigned, KIND, periodChips, rangeFor, pager, partyName, accountName, flockOption, balanceText } from '../core/views.js';
import { getSettings, saveSettings } from '../core/settings.js';
import { SALE_TYPES, PURCHASE_TYPES, EGG_UNITS } from '../core/consts.js';
import { printHTML, shareWhatsApp } from '../core/share.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';
import { partyPicker } from './parties.js';

const $ = window.jQuery;

// ---------- shared form pieces ----------
const accountsList = () => S.all('accounts').filter((a) => a.active !== false);
const defaultAccount = () => (accountsList().find((a) => a.type === 'cash') || accountsList()[0])?.id || '';

function accountField(name, selected, label) {
  const opts = accountsList().map((a) => `<option value="${esc(a.id)}" ${a.id === selected ? 'selected' : ''}>${esc(a.name)} (${fmtNum(Calc.accountBalance(a.id))})</option>`).join('');
  return UI.field(label, `<select name="${name}" class="form-select">${opts}</select>`, { cls: 'col-12 pay-acct' });
}

function flockField(selected, { noneLabel = 'Whole farm (shared)', hint = '' } = {}) {
  const recent = addDays(today(), -60);
  const flocks = S.scoped('flocks').filter((f) => f.status !== 'closed' || f.id === selected || (f.closedDate || '') >= recent)
    .sort((a, b) => b.placedDate.localeCompare(a.placedDate));
  const opts = `<option value="">${esc(noneLabel)}</option>` + flocks.map((f) => `<option value="${esc(f.id)}" ${f.id === selected ? 'selected' : ''}>${esc(flockOption(f))}</option>`).join('');
  return UI.field('Flock', `<select name="flockId" class="form-select">${opts}</select>`, { hint });
}

function partyField(label, party, role, { optional = true, noneLabel = 'No party', name = 'partyId' } = {}) {
  const p = party ? S.get('parties', party) : null;
  return `<div class="col-12"><label class="form-label">${label}</label><input type="hidden" name="${name}" value="${esc(p?.id || '')}">
    <button type="button" class="form-control party-btn d-flex justify-content-between align-items-center text-start" data-role="${role || ''}" data-optional="${optional ? 1 : 0}" data-none="${esc(noneLabel)}" data-name="${name}">
    <span class="pn ${p ? '' : 'text-muted-2'}">${esc(p?.name || noneLabel)}</span><i class="bi bi-chevron-down text-muted-2"></i></button></div>`;
}
function bindParties($el) {
  $el.on('click', '.party-btn', async function () {
    const $b = $(this); const r = await partyPicker({ role: $b.data('role') || null, noneLabel: $b.data('optional') ? $b.data('none') : null });
    if (r === undefined) return;
    $b.closest('div').find(`input[name="${$b.data('name')}"]`).val(r?.id || '');
    $b.find('.pn').text(r?.name || $b.data('none')).toggleClass('text-muted-2', !r);
    $el.trigger('party:changed', [r]);
  });
}

function payFields({ mode = 'full', paid = '', accountId, label = 'Paid from', seg = true } = {}) {
  return `${UI.field('Payment', UI.seg('payMode', [{ value: 'full', label: 'Paid in full' }, { value: 'part', label: 'Part paid' }, { value: 'none', label: 'Not paid yet' }], mode))}
    <div class="col-12 pay-part ${mode === 'part' ? '' : 'd-none'}">${UI.field('Amount paid', UI.numInput('paid', paid), { cls: 'col-12' })}</div>
    ${accountField('accountId', accountId || defaultAccount(), label)}`;
}
function bindPay($el) {
  const sync = () => {
    const mode = $el.find('[name=payMode]:checked').val();
    $el.find('.pay-part').toggleClass('d-none', mode !== 'part');
    $el.find('.pay-acct').toggleClass('d-none', mode === 'none');
  };
  $el.on('change', '[name=payMode]', sync); sync();
}
function readPay(v, total, partyId, { allowCreditWithoutParty = false } = {}) {
  const mode = v.payMode || 'full';
  let paid = mode === 'full' ? total : mode === 'none' ? 0 : UI.val(v.paid);
  if (mode === 'part' && (paid <= 0 || paid >= total)) throw new Error('For a part payment, enter an amount between 0 and the total.');
  if (paid < total && !partyId && !allowCreditWithoutParty) throw new Error('Choose a party if the bill is not fully paid, so you know who owes it.');
  if (paid > 0 && !v.accountId) throw new Error('Choose the cash or bank account.');
  return { paid: Math.round(paid), accountId: paid > 0 ? v.accountId : null };
}

function photoField() {
  return UI.field('Photo (bill, challan)', `<button type="button" class="btn btn-light btn-sm add-photo"><i class="bi bi-camera"></i>Add photo</button>
    <input type="file" accept="image/*" class="d-none photo-in"><div class="photo-list d-flex gap-2 flex-wrap mt-2"></div>`);
}
function bindPhotos($el, initial = []) {
  let arr = [...initial];
  const draw = () => $el.find('.photo-list').html(arr.map((src, i) => `<div class="position-relative"><img src="${src}" alt="" style="width:68px;height:68px;object-fit:cover;border-radius:12px">
    <button type="button" class="btn btn-danger position-absolute top-0 end-0 p-0 rm-photo" data-i="${i}" style="width:22px;min-height:22px;border-radius:50%;font-size:.8rem;line-height:1">×</button></div>`).join(''));
  $el.on('click', '.add-photo', () => $el.find('.photo-in').trigger('click'));
  $el.on('change', '.photo-in', async function () {
    const file = this.files?.[0]; this.value = ''; if (!file) return;
    try { arr.push(await compressImage(file)); draw(); } catch (e) { UI.toastError(e); }
  });
  $el.on('click', '.rm-photo', function () { arr.splice(+this.dataset.i, 1); draw(); });
  draw();
  $el.data('photos', () => arr);
}

const totalBox = (label = 'Total') => `<div class="col-12"><div class="lock-total"><small>${label}</small><b class="money tot">${esc(getSettings().currency)} 0</b></div></div>`;
const setTotal = ($el, n) => $el.find('.tot').text(`${getSettings().currency} ${fmtNum(n)}`);

// Stores a transaction; farm follows the flock when one is chosen.
async function saveTxn(rec) {
  const f = rec.flockId ? S.get('flocks', rec.flockId) : null;
  return S.save('txns', { ...rec, farmId: f?.farmId || rec.farmId || S.writeFarmId() });
}
const modeOf = (t) => (!t ? 'full' : (t.paid || 0) >= (t.amount || 0) ? 'full' : (t.paid || 0) <= 0 ? 'none' : 'part');
const dateRow = (value) => UI.field('Date', UI.input('date', value || today(), { type: 'date' }));

// ---------- SALE ----------
const saleTypeOptions = () => [...SALE_TYPES.filter((t) => t.id !== 'other').map((t) => ({ value: t.id, label: t.label })),
  ...getSettings().saleCats.map((c) => ({ value: 'other:' + c, label: c })), { value: 'other', label: 'Other' }];

export async function saleForm({ txn = null, flockId = null, partyId = null, type = null } = {}) {
  Auth.require(txn ? 'money.edit' : 'sale.add');
  const t = txn || {}; const d = t.details || {};
  const wantLayer = (t.saleType || type) === 'eggs';
  const oneOf = Calc.activeFlocks().filter((f) => Calc.isLayer(f) === wantLayer); // a single running flock of the right kind is chosen for you
  const flock = S.get('flocks', t.flockId || flockId) || (oneOf.length === 1 ? oneOf[0] : null);
  const initType = t.saleType ? (t.saleType === 'other' && t.category && saleTypeOptions().some((o) => o.value === 'other:' + t.category) ? 'other:' + t.category : t.saleType) : (type || (flock?.type === 'layer' ? 'eggs' : 'birds'));
  const rate = Calc.latestRate('broiler');
  const eggUnit = d.eggUnit || 'peti';
  return UI.formModal({
    title: txn ? 'Edit sale' : 'New sale', submitLabel: 'Save sale', size: 'lg',
    body: `<div class="row g-3">
      ${UI.field('What are you selling?', `<select name="saleKind" class="form-select">${saleTypeOptions().map((o) => `<option value="${esc(o.value)}" ${o.value === initType ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`)}
      ${flockField(flock?.id || '', { noneLabel: 'No flock', hint: 'Needed for live birds, so the app can work out birds left.' })}
      ${partyField('Buyer', t.partyId || partyId, 'customer', { noneLabel: 'Cash sale (no buyer)' })}
      <div class="sec sec-birds col-12"><div class="row g-3">
        ${UI.field('Birds sold', UI.numInput('birds', d.birds), { cls: 'col-6', hint: 'Number of birds' })}
        ${UI.field('Total weight (kg)', UI.numInput('kg', d.kg), { cls: 'col-6' })}
        ${UI.field('Rate per kg', UI.numInput('rateKg', t.saleType === 'birds' ? t.rate : ''), { cls: 'col-12', hint: rate ? `<button type="button" class="pill pill-main use-rate border-0" data-r="${rate.value}">Use market rate Rs ${fmtNum(rate.value)}</button> <span class="small">${esc(getSettings().city)}, ${esc(fmtDay(rate.date))}</span>` : 'Add today\'s market rate on the Rates page to see it here.' })}
        <div class="col-12 small text-muted-2 avg-line"></div>
      </div></div>
      <div class="sec sec-eggs col-12 d-none"><div class="row g-3">
        ${UI.field('Unit', `<select name="eggUnit" class="form-select">${EGG_UNITS.map((u) => `<option value="${u.id}" ${u.id === eggUnit ? 'selected' : ''}>${esc(u.label)}</option>`).join('')}</select>`, { cls: 'col-12' })}
        ${UI.field('How many', UI.numInput('eggQty', t.saleType === 'eggs' ? t.qty : ''), { cls: 'col-6' })}
        ${UI.field('Rate per unit', UI.numInput('eggRate', t.saleType === 'eggs' ? t.rate : ''), { cls: 'col-6' })}
        <div class="col-12 small text-muted-2 egg-line"></div>
      </div></div>
      <div class="sec sec-other col-12 d-none"><div class="row g-3">
        ${UI.field('Quantity', UI.numInput('qty', ['birds', 'eggs'].includes(t.saleType) ? '' : t.qty), { cls: 'col-4' })}
        ${UI.field('Unit', UI.input('unit', ['birds', 'eggs'].includes(t.saleType) ? 'bag' : (t.unit || 'bag'), { ph: 'bag, trolley' }), { cls: 'col-4' })}
        ${UI.field('Rate', UI.numInput('rate', ['birds', 'eggs'].includes(t.saleType) ? '' : t.rate), { cls: 'col-4' })}
      </div></div>
      ${totalBox('Bill total')}
      ${payFields({ mode: modeOf(txn), paid: t.paid && t.paid < t.amount ? t.paid : '', accountId: t.accountId, label: 'Money received in' })}
      <div class="sec sec-birds col-12"><div class="row g-3">
        ${UI.field('Vehicle no.', UI.input('vehicle', d.vehicle), { cls: 'col-6' })}${UI.field('Driver', UI.input('driver', d.driver), { cls: 'col-6' })}
        ${UI.field('Driver phone', UI.input('driverPhone', d.driverPhone, { type: 'tel' }), { cls: 'col-6' })}
      </div></div>
      ${UI.field('Bill no.', UI.input('billNo', d.billNo), { cls: 'col-6' })}${dateRow(t.date).replace('col-12', 'col-6')}
      ${UI.field('Note', UI.input('note', t.note))}
      ${photoField()}</div>`,
    onShown($el) {
      bindParties($el); bindPay($el); bindPhotos($el, t.photos);
      const kind = () => $el.find('[name=saleKind]').val();
      const calc = () => {
        const k = kind(); const base = k.startsWith('other') ? 'other' : k;
        $el.find('.sec-birds').toggleClass('d-none', base !== 'birds');
        $el.find('.sec-eggs').toggleClass('d-none', base !== 'eggs');
        $el.find('.sec-other').toggleClass('d-none', !['other', 'litter', 'bags', 'chicks'].includes(base));
        let total = 0;
        if (base === 'birds') {
          const kg = UI.val($el.find('[name=kg]').val()); const b = UI.val($el.find('[name=birds]').val());
          total = kg * UI.val($el.find('[name=rateKg]').val());
          $el.find('.avg-line').text(b && kg ? `Average weight ${fmtDec(kg / b, 2)} kg per bird` : '');
        } else if (base === 'eggs') {
          const unit = EGG_UNITS.find((u) => u.id === $el.find('[name=eggUnit]').val());
          const q = UI.val($el.find('[name=eggQty]').val());
          total = q * UI.val($el.find('[name=eggRate]').val());
          $el.find('.egg-line').text(q ? `${fmtNum(q * unit.size)} eggs` : '');
        } else total = UI.val($el.find('[name=qty]').val()) * UI.val($el.find('[name=rate]').val());
        setTotal($el, Math.round(total));
        return Math.round(total);
      };
      $el.on('input change', 'input, select', calc);
      $el.on('click', '.use-rate', function () { $el.find('[name=rateKg]').val(this.dataset.r); calc(); });
      calc();
    },
    onSubmit: async (v, $el) => {
      const kindV = v.saleKind; const base = kindV.startsWith('other:') ? 'other' : kindV;
      const meta = SALE_TYPES.find((x) => x.id === base);
      let category = kindV.startsWith('other:') ? kindV.slice(6) : meta.label;
      const details = { billNo: clean(v.billNo, 40) };
      let qty = 0; let unit = ''; let rateV = 0; let amount = 0;
      if (base === 'birds') {
        const kg = UI.val(v.kg); const birds = UI.val(v.birds); rateV = UI.val(v.rateKg);
        if (kg <= 0 || rateV <= 0) throw new Error('Enter the total weight and the rate per kg.');
        if (!birds) throw new Error('Enter how many birds were sold.');
        if (!v.flockId) throw new Error('Choose the flock these birds came from.');
        Object.assign(details, { kg, birds, vehicle: clean(v.vehicle, 30), driver: clean(v.driver, 40), driverPhone: clean(v.driverPhone, 30) });
        qty = kg; unit = 'kg'; amount = Math.round(kg * rateV);
      } else if (base === 'eggs') {
        const u = EGG_UNITS.find((x) => x.id === v.eggUnit); qty = UI.val(v.eggQty); rateV = UI.val(v.eggRate); unit = u.id;
        if (qty <= 0 || rateV <= 0) throw new Error('Enter how many and the rate.');
        details.eggUnit = u.id; details.eggs = Math.round(qty * u.size); amount = Math.round(qty * rateV);
      } else {
        qty = UI.val(v.qty); rateV = UI.val(v.rate); unit = clean(v.unit, 20);
        if (qty <= 0 || rateV <= 0) throw new Error('Enter the quantity and the rate.');
        amount = Math.round(qty * rateV);
      }
      const { paid, accountId } = readPay(v, amount, v.partyId);
      return saveTxn({ ...(txn || {}), kind: 'sale', saleType: base, category, date: v.date || today(), flockId: v.flockId || null, partyId: v.partyId || null,
        qty, unit, rate: rateV, amount, paid, accountId, details, note: clean(v.note, 200), photos: $el.data('photos')() });
    },
  });
}

// ---------- PURCHASE ----------
export async function purchasePicker() {
  const custom = getSettings().purchaseCats;
  const types = [...PURCHASE_TYPES.filter((t) => t.id !== 'other'), ...custom.map((c) => ({ id: 'other:' + c, label: c, icon: 'bi-three-dots' })), PURCHASE_TYPES.find((t) => t.id === 'other')];
  const m = UI.modal({ title: 'What did you buy?', fullscreenMobile: false, cls: 'sheet', body: `<div class="qa-grid" style="grid-template-columns:repeat(3,1fr);margin:0">
    ${types.map((t) => `<button type="button" class="qa" data-t="${esc(t.id)}"><span class="ico b"><i class="bi ${t.icon.startsWith('bi-') ? t.icon : 'bi-' + t.icon}"></i></span>${esc(t.label)}</button>`).join('')}</div>` });
  m.$el.on('click', '[data-t]', async function () {
    const id = this.dataset.t; m.close(); await m.closed;
    if (id === 'chicks') (await import('./flocks.js')).startFlock(); else purchaseForm({ type: id });
  });
}

const FEED_PRODUCTS = ['Pre-starter', 'Starter', 'Grower', 'Finisher', 'Layer feed', 'Breeder feed'];
const MED_UNITS = ['pcs', 'bottle', 'vial', 'pack', 'kg', 'litre', 'dose'];
const medLine = (l = {}, known = []) => `<div class="row g-2 med-line mb-2">
  <div class="col-12"><input class="form-control ml-name" list="med-names" placeholder="Medicine / vaccine name" value="${esc(l.name || '')}"></div>
  <div class="col-3"><input class="form-control num-in ml-qty" inputmode="decimal" placeholder="Qty" value="${l.qty || ''}"></div>
  <div class="col-4"><select class="form-select ml-unit">${MED_UNITS.map((u) => `<option ${u === (l.unit || 'pcs') ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
  <div class="col-4"><input class="form-control num-in ml-rate" inputmode="decimal" placeholder="Rate" value="${l.rate || ''}"></div>
  <div class="col-1 d-flex align-items-center"><button type="button" class="btn btn-sm btn-light btn-icon rm-line" aria-label="Remove"><i class="bi bi-x-lg"></i></button></div></div>`;

export async function purchaseForm({ type = 'feed', txn = null, flockId = null } = {}) {
  Auth.require(txn ? 'money.edit' : 'purchase.add');
  const t = txn || {}; const d = t.details || {};
  const base = type.startsWith('other:') ? 'other' : type;
  const customCat = type.startsWith('other:') ? type.slice(6) : (t.purchaseType === 'other' ? t.category : '');
  const meta = PURCHASE_TYPES.find((x) => x.id === base);
  const entry = d.entry || {};
  const flock = S.get('flocks', t.flockId || flockId) || (Calc.activeFlocks().length === 1 ? Calc.activeFlocks()[0] : null);
  const bagKg = Calc.feedBagKg();
  const known = [...new Set([...S.all('txns').filter((x) => x.purchaseType === 'medicine').flatMap((x) => (x.details?.lines || []).map((l) => l.name))].filter(Boolean))];
  let body = '';
  if (base === 'feed') {
    const companies = [...new Set([...getSettings().feedCompanies, ...S.all('txns').map((x) => x.details?.company).filter(Boolean)])];
    body = `${UI.field('Feed company', `<input name="company" class="form-control" list="feed-cos" value="${esc(d.company || '')}" placeholder="e.g. Hi-Tech"><datalist id="feed-cos">${companies.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>`, { cls: 'col-6' })}
      ${UI.field('Feed type', `<input name="product" class="form-control" list="feed-prods" value="${esc(d.product || '')}" placeholder="Starter, Grower…"><datalist id="feed-prods">${FEED_PRODUCTS.map((c) => `<option value="${c}">`).join('')}</datalist>`, { cls: 'col-6' })}
      ${UI.field('Bought in', UI.seg('unit', [{ value: 'bags', label: `Bags (${bagKg} kg)` }, { value: 'tons', label: 'Tons' }], entry.unit || 'bags'))}
      ${UI.field('Quantity', UI.numInput('qty', entry.qty), { cls: 'col-6' })}${UI.field('Rate <span class="unit-l">per bag</span>', UI.numInput('rate', entry.rate), { cls: 'col-6' })}
      ${UI.field('Discount %', UI.numInput('disc', d.discPct), { cls: 'col-4' })}${UI.field('Tax %', UI.numInput('tax', d.taxPct), { cls: 'col-4' })}${UI.field('Delivery', UI.numInput('delivery', d.delivery), { cls: 'col-4' })}
      <div class="col-12 small text-muted-2 feed-line"></div>`;
  } else if (base === 'medicine') {
    body = `<div class="col-12"><label class="form-label">Items</label><datalist id="med-names">${known.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="med-lines">${(d.lines?.length ? d.lines : [{}]).map((l) => medLine(l)).join('')}</div><button type="button" class="btn btn-light btn-sm add-line"><i class="bi bi-plus-lg"></i>Add another</button></div>
      ${UI.field('Other charges', UI.numInput('delivery', d.delivery), { cls: 'col-6' })}`;
  } else if (base === 'fuel') {
    body = `${UI.field('Fuel', UI.seg('fuel', [{ value: 'Diesel', label: 'Diesel' }, { value: 'Petrol', label: 'Petrol' }, { value: 'Gas', label: 'Gas' }], d.fuel || 'Diesel'))}
      ${UI.field('<span class="fuel-q">Litres</span>', UI.numInput('qty', d.litres), { cls: 'col-6' })}${UI.field('Rate per unit', UI.numInput('rate', t.rate), { cls: 'col-6' })}`;
  } else if (base === 'litter') {
    body = `${UI.field('Quantity', UI.numInput('qty', t.qty), { cls: 'col-4' })}${UI.field('Unit', UI.input('unit', t.unit || 'bags'), { cls: 'col-4' })}${UI.field('Rate', UI.numInput('rate', t.rate), { cls: 'col-4' })}`;
  } else {
    body = `${UI.field('What did you buy?', UI.input('what', customCat || t.note, { ph: 'Item name' }))}
      ${UI.field('Quantity (optional)', UI.numInput('qty', t.qty), { cls: 'col-4' })}${UI.field('Unit', UI.input('unit', t.unit || ''), { cls: 'col-4' })}${UI.field('Rate (optional)', UI.numInput('rate', t.rate), { cls: 'col-4' })}
      ${UI.field('Total amount', UI.numInput('amount', t.amount), { hint: 'If you enter quantity and rate, the total is worked out for you.' })}`;
  }
  return UI.formModal({
    title: txn ? `Edit purchase` : `Buy ${customCat || meta.label.toLowerCase()}`, submitLabel: 'Save purchase', size: 'lg',
    body: `<div class="row g-3">${partyField('Bought from', t.partyId, 'supplier', { noneLabel: 'Cash purchase (no seller)' })}${flockField(flock?.id || '', { hint: 'Choose the flock this is for, or leave as shared.' })}
      ${body}${totalBox()}${payFields({ mode: modeOf(txn), paid: t.paid && t.paid < t.amount ? t.paid : '', accountId: t.accountId })}
      ${UI.field('Bill no.', UI.input('billNo', d.billNo), { cls: 'col-6' })}${dateRow(t.date).replace('col-12', 'col-6')}${UI.field('Note', UI.input('note', t.note))}${photoField()}</div>`,
    onShown($el) {
      bindParties($el); bindPay($el); bindPhotos($el, t.photos);
      const calc = () => {
        let total = 0;
        if (base === 'feed') {
          const tons = $el.find('[name=unit]:checked').val() === 'tons';
          $el.find('.unit-l').text(tons ? 'per ton' : 'per bag');
          const q = UI.val($el.find('[name=qty]').val()); const rate = UI.val($el.find('[name=rate]').val());
          const disc = UI.val($el.find('[name=disc]').val()); const tax = UI.val($el.find('[name=tax]').val());
          const after = q * rate * (1 - disc / 100); total = after * (1 + tax / 100) + UI.val($el.find('[name=delivery]').val());
          const bags = tons ? (q * 1000) / bagKg : q;
          $el.find('.feed-line').text(bags ? `${fmtDec(bags, 1)} bags${bags && total ? ` · about Rs ${fmtNum(total / bags)} per bag all-in` : ''}` : '');
        } else if (base === 'medicine') {
          total = UI.val($el.find('[name=delivery]').val());
          $el.find('.med-line').each(function () { total += UI.val($(this).find('.ml-qty').val()) * UI.val($(this).find('.ml-rate').val()); });
        } else if (base === 'fuel') {
          const gas = $el.find('[name=fuel]:checked').val() === 'Gas';
          $el.find('.fuel-q').text(gas ? 'Kilograms' : 'Litres');
          total = UI.val($el.find('[name=qty]').val()) * UI.val($el.find('[name=rate]').val());
        } else {
          const q = UI.val($el.find('[name=qty]').val()); const r = UI.val($el.find('[name=rate]').val());
          total = base === 'other' && !(q && r) ? UI.val($el.find('[name=amount]').val()) : q * r;
        }
        total = Math.round(total); setTotal($el, total); return total;
      };
      $el.on('input change', 'input, select', calc);
      $el.on('click', '.add-line', () => { $el.find('.med-lines').append(medLine()); });
      $el.on('click', '.rm-line', function () { if ($el.find('.med-line').length > 1) $(this).closest('.med-line').remove(); calc(); });
      calc();
    },
    onSubmit: async (v, $el) => {
      const details = { billNo: clean(v.billNo, 40) };
      let qty = 0; let unit = ''; let rate = 0; let amount = 0; let category = meta.label;
      if (base === 'feed') {
        const tons = v.unit === 'tons'; const q = UI.val(v.qty); const r = UI.val(v.rate);
        if (q <= 0 || r <= 0) throw new Error('Enter the quantity and the rate.');
        const bags = tons ? (q * 1000) / bagKg : q;
        amount = Math.round(q * r * (1 - UI.val(v.disc) / 100) * (1 + UI.val(v.tax) / 100) + UI.val(v.delivery));
        Object.assign(details, { bags: Math.round(bags * 100) / 100, company: clean(v.company, 40), product: clean(v.product, 40), discPct: UI.val(v.disc), taxPct: UI.val(v.tax), delivery: UI.val(v.delivery), entry: { qty: q, unit: v.unit, rate: r } });
        qty = details.bags; unit = 'bags'; rate = Math.round((amount / bags) * 100) / 100;
        if (details.company && !getSettings().feedCompanies.some((c) => lc(c) === lc(details.company))) saveSettings({ feedCompanies: [...getSettings().feedCompanies, details.company] });
      } else if (base === 'medicine') {
        const lines = $el.find('.med-line').map(function () { const $l = $(this); return { name: clean($l.find('.ml-name').val(), 60), qty: UI.val($l.find('.ml-qty').val()), unit: $l.find('.ml-unit').val(), rate: UI.val($l.find('.ml-rate').val()) }; }).get().filter((l) => l.name || l.qty);
        if (!lines.length || lines.some((l) => !l.name || l.qty <= 0)) throw new Error('Each item needs a name and a quantity.');
        details.lines = lines; details.delivery = UI.val(v.delivery);
        amount = Math.round(sum(lines, (l) => l.qty * l.rate) + details.delivery); qty = sum(lines, (l) => l.qty); unit = 'items'; category = 'Medicine & vaccine';
      } else if (base === 'fuel') {
        qty = UI.val(v.qty); rate = UI.val(v.rate); if (qty <= 0 || rate <= 0) throw new Error('Enter the quantity and the rate.');
        details.fuel = v.fuel; details.litres = qty; unit = v.fuel === 'Gas' ? 'kg' : 'litre'; amount = Math.round(qty * rate); category = v.fuel === 'Gas' ? 'Gas' : 'Diesel';
      } else if (base === 'litter') {
        qty = UI.val(v.qty); rate = UI.val(v.rate); unit = clean(v.unit, 20); if (qty <= 0 || rate <= 0) throw new Error('Enter the quantity and the rate.');
        amount = Math.round(qty * rate); category = 'Litter / wood shavings';
      } else {
        qty = UI.val(v.qty); rate = UI.val(v.rate); unit = clean(v.unit, 20);
        amount = qty && rate ? Math.round(qty * rate) : Math.round(UI.val(v.amount));
        if (amount <= 0) throw new Error('Enter the total amount.');
        category = clean(v.what, 60) || customCat || 'Other';
        if (category && !getSettings().purchaseCats.some((c) => lc(c) === lc(category)) && category !== 'Other') saveSettings({ purchaseCats: [...getSettings().purchaseCats, category].slice(-20) });
      }
      if (amount <= 0) throw new Error('The total must be more than zero.');
      const { paid, accountId } = readPay(v, amount, v.partyId);
      return saveTxn({ ...(txn || {}), kind: 'purchase', purchaseType: base, category, date: v.date || today(), flockId: v.flockId || null, partyId: v.partyId || null,
        qty, unit, rate, amount, paid, accountId, details, note: clean(v.note, 200), photos: $el.data('photos')() });
    },
  });
}

// ---------- EXPENSE ----------
export async function expenseForm({ txn = null, employeeId = null, category = null, flockId = null } = {}) {
  Auth.require(txn ? 'money.edit' : 'expense.add');
  const t = txn || {}; const cats = getSettings().expenseCats;
  const cat0 = t.category || category || cats[0];
  const emps = S.scoped('employees').filter((e) => e.status !== 'left' || e.id === t.employeeId);
  return UI.formModal({
    title: txn ? 'Edit expense' : 'New expense', submitLabel: 'Save expense', size: 'lg',
    body: `<div class="row g-3">
      ${UI.field('Type of expense', `<select name="category" class="form-select">${UI.simpleOptions(cats, cat0)}<option value="__new__">＋ New type…</option></select>`)}
      <div class="col-12 d-none new-cat"><input name="newCat" class="form-control" maxlength="40" placeholder="Name of the new expense type"></div>
      <div class="col-12 emp-box ${cat0 === 'Salary' ? '' : 'd-none'}"><div class="row g-3">
        ${UI.field('Employee', `<select name="employeeId" class="form-select"><option value="">Choose…</option>${UI.options(emps, t.employeeId || employeeId)}</select>`, { cls: 'col-12' })}
        ${UI.field('This payment is', UI.seg('salaryKind', [{ value: 'salary', label: 'Salary' }, { value: 'advance', label: 'Advance' }, { value: 'bonus', label: 'Bonus' }], t.details?.salaryKind || 'salary'), { cls: 'col-12' })}</div></div>
      ${UI.field('Amount', UI.numInput('amount', t.amount, { cls: 'fs-4' }))}
      ${partyField('Paid to (optional)', t.partyId, null, { noneLabel: 'No party' })}
      ${flockField(t.flockId || flockId || '', { hint: 'Shared costs are split between your running flocks automatically.' })}
      ${payFields({ mode: modeOf(txn), paid: t.paid && t.paid < t.amount ? t.paid : '', accountId: t.accountId })}
      ${dateRow(t.date)}${UI.field('Note', UI.input('note', t.note))}${photoField()}</div>`,
    onShown($el) {
      bindParties($el); bindPay($el); bindPhotos($el, t.photos);
      $el.on('change', '[name=category]', function () { $el.find('.new-cat').toggleClass('d-none', this.value !== '__new__'); $el.find('.emp-box').toggleClass('d-none', this.value !== 'Salary'); });
    },
    onSubmit: async (v, $el) => {
      let category = v.category;
      if (category === '__new__') {
        category = clean(v.newCat, 40); if (!category) throw new Error('Type the name of the new expense type.');
        if (!cats.some((c) => lc(c) === lc(category))) saveSettings({ expenseCats: [...cats, category] });
      }
      const amount = Math.round(UI.val(v.amount)); if (amount <= 0) throw new Error('Enter the amount.');
      if (category === 'Salary' && !v.employeeId) throw new Error('Choose the employee this salary is for.');
      const { paid, accountId } = readPay(v, amount, v.partyId, { allowCreditWithoutParty: category === 'Salary' });
      return saveTxn({ ...(txn || {}), kind: 'expense', category, date: v.date || today(), flockId: v.flockId || null, partyId: v.partyId || null, employeeId: category === 'Salary' ? v.employeeId : null,
        amount, paid, accountId, details: { salaryKind: category === 'Salary' ? v.salaryKind : undefined }, note: clean(v.note, 200), photos: $el.data('photos')() });
    },
  });
}

// ---------- CASH IN / OUT ----------
export async function cashForm(kind, { partyId = null, txn = null } = {}) {
  Auth.require(txn ? 'money.edit' : 'cash.add');
  const t = txn || {}; const isIn = kind === 'receive';
  const pid = t.partyId || partyId; const bal = pid ? Calc.partyBalance(pid) : 0;
  const full = isIn ? Math.max(0, bal) : Math.max(0, -bal);
  return UI.formModal({
    title: txn ? (isIn ? 'Edit cash received' : 'Edit cash paid') : isIn ? 'Cash received' : 'Cash paid', submitLabel: isIn ? 'Save received' : 'Save paid',
    body: `<div class="row g-3">${partyField(isIn ? 'Received from' : 'Paid to', pid, null, { optional: false })}
      <div class="col-12 bal-line small fw-bold ${pid ? '' : 'd-none'}"></div>
      ${UI.field('Amount', UI.numInput('amount', t.amount, { cls: 'fs-3' }), { hint: full ? `<button type="button" class="pill pill-main border-0 use-full" data-a="${Math.round(full)}">Full balance Rs ${fmtNum(full)}</button>` : '' })}
      ${accountField('accountId', t.accountId || defaultAccount(), isIn ? 'Received in' : 'Paid from')}
      ${dateRow(t.date)}${UI.field('Note', UI.input('note', t.note))}</div>`,
    onShown($el) {
      bindParties($el);
      const showBal = (id) => {
        const b = id ? Calc.partyBalance(id) : 0;
        $el.find('.bal-line').toggleClass('d-none', !id).html(id ? (b > 0.5 ? `<span class="text-pos">They owe you ${money(b)}</span>` : b < -0.5 ? `<span class="text-neg">You owe them ${money(-b)}</span>` : 'All clear') : '');
      };
      showBal(pid);
      $el.on('party:changed', (e, p) => showBal(p?.id));
      $el.on('click', '.use-full', function () { $el.find('[name=amount]').val(this.dataset.a); });
    },
    onSubmit: async (v) => {
      if (!v.partyId) throw new Error('Choose the party.');
      const amount = Math.round(UI.val(v.amount)); if (amount <= 0) throw new Error('Enter the amount.');
      if (!v.accountId) throw new Error('Choose the cash or bank account.');
      return saveTxn({ ...(txn || {}), kind, date: v.date || today(), partyId: v.partyId, amount, accountId: v.accountId, note: clean(v.note, 200) });
    },
  });
}

// Many cash entries at once (e.g. end of the day collection from several buyers).
export async function bulkCashForm(kind) {
  Auth.require('cash.add');
  const isIn = kind === 'receive';
  const row = () => `<div class="p-card bulk-row" style="padding:10px"><div class="row g-2 align-items-center">
    <div class="col-12"><input type="hidden" class="b-party"><button type="button" class="form-control party-btn2 text-start d-flex justify-content-between"><span class="pn text-muted-2">Choose party</span><i class="bi bi-chevron-down"></i></button></div>
    <div class="col-5"><input class="form-control num-in b-amt" inputmode="decimal" placeholder="Amount"></div><div class="col-6"><input class="form-control b-note" placeholder="Note"></div>
    <div class="col-1"><button type="button" class="btn btn-light btn-icon rm-row" aria-label="Remove"><i class="bi bi-x-lg"></i></button></div></div></div>`;
  return UI.formModal({
    title: isIn ? 'Cash received — many' : 'Cash paid — many', submitLabel: 'Save all', size: 'lg',
    body: `<div class="row g-3">${accountField('accountId', defaultAccount(), isIn ? 'Received in' : 'Paid from')}${dateRow()}</div><div class="rows mt-3">${row()}${row()}${row()}</div>
      <button type="button" class="btn btn-light btn-sm add-row mt-1"><i class="bi bi-plus-lg"></i>Add row</button>`,
    onShown($el) {
      $el.on('click', '.add-row', () => $el.find('.rows').append(row()));
      $el.on('click', '.rm-row', function () { if ($el.find('.bulk-row').length > 1) $(this).closest('.bulk-row').remove(); });
      $el.on('click', '.party-btn2', async function () { const p = await partyPicker({}); if (!p) return; const $r = $(this).closest('.bulk-row'); $r.find('.b-party').val(p.id); $(this).find('.pn').text(p.name).removeClass('text-muted-2'); });
    },
    onSubmit: async (v, $el) => {
      const rows = $el.find('.bulk-row').map(function () { const $r = $(this); return { partyId: $r.find('.b-party').val(), amount: Math.round(UI.val($r.find('.b-amt').val())), note: clean($r.find('.b-note').val(), 120) }; }).get().filter((r) => r.partyId || r.amount);
      if (!rows.length) throw new Error('Add at least one row.');
      if (rows.some((r) => !r.partyId || r.amount <= 0)) throw new Error('Each row needs a party and an amount.');
      const ops = rows.map((r) => ({ store: 'txns', put: S.stamp('txns', { kind, date: v.date || today(), partyId: r.partyId, amount: r.amount, accountId: v.accountId, note: r.note, farmId: S.writeFarmId() }) }));
      await S.batch(ops); UI.toast(`${rows.length} entries saved`); return true;
    },
  });
}

// One party pays another on your behalf. Nobody's cash moves; both balances change.
export async function settleForm() {
  Auth.require('cash.add');
  return UI.formModal({
    title: 'Settlement between parties', submitLabel: 'Save',
    body: `<div class="alert alert-info small">Use this when one party pays another for you, for example a buyer pays your feed dealer directly. No cash moves; both balances change.</div>
      <div class="row g-3">${partyField('Who paid?', null, null, { optional: false, name: 'fromPartyId' })}${partyField('Who received it?', null, null, { optional: false, name: 'toPartyId' })}
      ${UI.field('Amount', UI.numInput('amount', '', { cls: 'fs-4' }))}${dateRow()}${UI.field('Note', UI.input('note', ''))}</div>`,
    onShown: ($el) => bindParties($el),
    onSubmit: async (v) => {
      if (!v.fromPartyId || !v.toPartyId) throw new Error('Choose both parties.');
      if (v.fromPartyId === v.toPartyId) throw new Error('Choose two different parties.');
      const amount = Math.round(UI.val(v.amount)); if (amount <= 0) throw new Error('Enter the amount.');
      return saveTxn({ kind: 'settle', date: v.date || today(), fromPartyId: v.fromPartyId, toPartyId: v.toPartyId, amount, note: clean(v.note, 200) });
    },
  });
}

// ---------- detail / edit / delete ----------
export function editTxn(t) {
  if (t.kind === 'sale') return saleForm({ txn: t });
  if (t.kind === 'purchase') return t.purchaseType === 'chicks' ? UI.toast('Chick purchases are edited from the flock page.', 'info') : purchaseForm({ type: t.purchaseType === 'other' ? 'other' : t.purchaseType, txn: t });
  if (t.kind === 'expense') return expenseForm({ txn: t });
  if (t.kind === 'receive' || t.kind === 'pay') return cashForm(t.kind, { txn: t });
  return UI.toast('This entry cannot be edited. Delete it and add it again.', 'info');
}

function billText(t) {
  const s = getSettings(); const d = t.details || {};
  const lines = [`*${s.business.name}*`, `${KIND[t.kind].label} · ${fmtDate(t.date)}`, txnTitle(t)];
  if (t.kind === 'sale' && t.saleType === 'birds') lines.push(`Rate: ${s.currency} ${fmtNum(t.rate)}/kg`);
  lines.push(`Total: ${s.currency} ${fmtNum(t.amount)}`);
  if ((t.paid || 0) < t.amount) lines.push(`Received: ${s.currency} ${fmtNum(t.paid || 0)}`, `Balance: ${s.currency} ${fmtNum(t.amount - (t.paid || 0))}`);
  if (d.vehicle) lines.push(`Vehicle: ${d.vehicle}`);
  if (d.billNo) lines.push(`Bill no: ${d.billNo}`);
  return lines.join('\n');
}

export async function openTxn(id) {
  const t = S.get('txns', id); if (!t) return;
  const d = t.details || {}; const k = KIND[t.kind];
  const kv = (a, b) => (b === '' || b == null ? '' : `<div class="kv"><span>${esc(a)}</span><span>${b}</span></div>`);
  const due = (t.amount || 0) - (t.paid || 0);
  const f = t.flockId ? S.get('flocks', t.flockId) : null;
  const canEdit = Auth.can('money.edit'); const canDel = Auth.can('money.delete');
  const m = UI.modal({
    title: k.label, size: 'md', cls: 'txn-detail',
    body: `<div class="text-center mb-3"><span class="ico ${k.cls}" style="width:56px;height:56px;font-size:1.7rem"><i class="bi bi-${txnIcon(t)}"></i></span><div class="fw-bold mt-2">${esc(txnTitle(t))}</div><div class="fs-2 fw-bold money">${money(t.amount)}</div></div>
      ${kv('Date', fmtDate(t.date))}${kv(t.kind === 'sale' || t.kind === 'receive' ? 'Buyer' : 'Party', t.partyId ? esc(partyName(t.partyId)) : t.kind === 'sale' ? 'Cash sale' : '')}
      ${kv('Flock', f ? esc(Calc.flockName(f)) : '')}${t.kind === 'sale' && t.saleType === 'birds' ? kv('Rate', `${money(t.rate)} per kg`) + kv('Average weight', d.birds ? `${fmtDec(d.kg / d.birds, 2)} kg` : '') : ''}
      ${['sale', 'purchase', 'expense'].includes(t.kind) ? kv('Paid', money(t.paid || 0)) + (due > 0.5 ? kv('Still due', `<span class="text-neg">${money(due)}</span>`) : '') : ''}
      ${kv('Account', esc(accountName(t.accountId)))}${kv('Vehicle', esc(d.vehicle))}${kv('Driver', esc([d.driver, d.driverPhone].filter(Boolean).join(' · ')))}${kv('Company', esc(d.company))}${kv('Bill no.', esc(d.billNo))}
      ${kv('Note', esc(t.note))}${kv('Added by', esc(t.createdBy))}
      ${t.photos?.length ? `<div class="d-flex gap-2 flex-wrap mt-3">${t.photos.map((p, i) => `<img src="${p}" data-p="${i}" class="view-photo" alt="" style="width:80px;height:80px;object-fit:cover;border-radius:12px;cursor:zoom-in">`).join('')}</div>` : ''}`,
    footer: `${canDel ? '<button class="btn btn-outline-danger btn-del btn-icon" aria-label="Delete"><i class="bi bi-trash"></i></button>' : ''}${['sale', 'purchase', 'expense'].includes(t.kind) ? '<button class="btn btn-light btn-share btn-icon" aria-label="Share"><i class="bi bi-whatsapp"></i></button>' : ''}
      ${canEdit && ['sale', 'purchase', 'expense', 'receive', 'pay'].includes(t.kind) ? '<button class="btn btn-primary btn-edit flex-grow-1"><i class="bi bi-pencil"></i>Edit</button>' : '<button class="btn btn-light flex-grow-1" data-bs-dismiss="modal">Close</button>'}`,
  });
  m.$el.on('click', '.btn-edit', async () => { m.close(); await m.closed; editTxn(t); });
  m.$el.on('click', '.btn-share', () => shareWhatsApp(billText(t), t.partyId ? S.get('parties', t.partyId)?.phone : ''));
  m.$el.on('click', '.view-photo', function () { const w = window.open(); if (w) { w.document.write(`<img src="${t.photos[+this.dataset.p]}" style="max-width:100%">`); } });
  m.$el.on('click', '.btn-del', async () => {
    if (!await UI.confirmDialog('Delete this entry? Balances will change. This cannot be undone.', { okLabel: 'Delete', okClass: 'btn-danger' })) return;
    await S.remove('txns', id); m.close(); UI.toast('Deleted');
  });
}
const txnIcon = (t) => { const a = { birds: 'egg-fried', eggs: 'egg', litter: 'bricks', bags: 'bag', chicks: 'emoji-smile', feed: 'basket2', medicine: 'capsule', fuel: 'fuel-pump', other: 'three-dots' }; return a[t.saleType || t.purchaseType] || KIND[t.kind].icon; };

// ---------- register ----------
const mem = { tab: 'all', period: 'month' }; // survives the automatic redraw after a save
const TABS = [['all', 'All'], ['sale', 'Sales'], ['purchase', 'Purchases'], ['expense', 'Expenses'], ['cash', 'Cash']];
const inTab = (t, tab) => tab === 'all' || (tab === 'cash' ? ['receive', 'pay', 'settle', 'transfer', 'capital'].includes(t.kind) : t.kind === tab);

export default {
  live: true,
  async render(el, { query }) {
    const $el = $(el);
    if (TABS.some(([k]) => k === query.tab)) mem.tab = query.tab;
    if (query.period) mem.period = query.period;
    let { tab, period } = mem; let q = '';
    const canAdd = (k) => Auth.can(k);
    $el.html(`${UI.pageHeader('Money', `<button class="btn btn-primary btn-new"><i class="bi bi-plus-lg"></i>New</button>`)}
      <div class="tiles t3 sum"></div>
      <div class="seg-tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>
      <div class="period">${periodChips(period)}</div>
      <input type="search" class="form-control mb-3 q" placeholder="Search party, note, category…">
      <div class="list-card list"></div>
      <div class="d-flex gap-2 mb-4"><button class="btn btn-light btn-sm btn-csv"><i class="bi bi-file-earmark-spreadsheet"></i>Excel (CSV)</button><button class="btn btn-light btn-sm btn-pdf"><i class="bi bi-file-earmark-pdf"></i>PDF</button>
      ${canAdd('cash.add') ? '<button class="btn btn-light btn-sm btn-bulk-in ms-auto"><i class="bi bi-list-check"></i>Many received</button><button class="btn btn-light btn-sm btn-bulk-out"><i class="bi bi-list-check"></i>Many paid</button>' : ''}</div>`);
    let rows = [];
    const draw = () => {
      const [from, to] = rangeFor(period);
      const ql = lc(q);
      rows = S.scoped('txns').filter((t) => t.date >= from && t.date <= to && inTab(t, tab) && (!ql || lc(`${txnTitle(t)} ${txnSub(t)} ${t.category || ''}`).includes(ql)))
        .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
      const sales = sum(rows.filter((t) => t.kind === 'sale'), (t) => t.amount); const bought = sum(rows.filter((t) => t.kind === 'purchase' || t.kind === 'expense'), (t) => t.amount);
      const recv = sum(rows.filter((t) => t.kind === 'sale'), (t) => t.paid) + sum(rows.filter((t) => t.kind === 'receive'), (t) => t.amount);
      const paid = sum(rows.filter((t) => t.kind === 'purchase' || t.kind === 'expense'), (t) => t.paid) + sum(rows.filter((t) => t.kind === 'pay'), (t) => t.amount);
      $el.find('.sum').html(`<div class="tile good"><div class="stat-l"><i class="bi bi-cash-coin"></i>Sales</div><div class="stat-v money">${money(sales)}</div><div class="stat-s">Received ${money(recv)}</div></div>
        <div class="tile bad"><div class="stat-l"><i class="bi bi-cart"></i>Purchases & costs</div><div class="stat-v money">${money(bought)}</div><div class="stat-s">Paid ${money(paid)}</div></div>
        <div class="tile ${sales - bought >= 0 ? 'good' : 'bad'}"><div class="stat-l"><i class="bi bi-graph-up"></i>Sales − costs</div><div class="stat-v money">${money(sales - bought)}</div><div class="stat-s">${rows.length} entries</div></div>`);
      pager($el.find('.list'), rows, (t) => txnRow(t), 40, UI.emptyState('Nothing here for this period', 'inbox'));
    };
    draw();
    $el.on('click', '[data-tab]', function () { tab = mem.tab = this.dataset.tab; $el.find('[data-tab]').removeClass('active'); $(this).addClass('active'); draw(); });
    $el.on('click', '[data-period]', function () { period = mem.period = this.dataset.period; $el.find('[data-period]').removeClass('active'); $(this).addClass('active'); draw(); });
    $el.on('input', '.q', debounce((e) => { q = e.target.value; draw(); }, 150));
    $el.on('click', '[data-txn]', function () { openTxn(this.dataset.txn); });
    $el.on('click', '.btn-new', () => import('../app.js').then((a) => a.openQuickAdd()));
    $el.on('click', '.btn-bulk-in', () => bulkCashForm('receive')); $el.on('click', '.btn-bulk-out', () => bulkCashForm('pay'));
    $el.on('click', '.btn-csv', () => {
      downloadFile(`money-${today()}.csv`, toCSV([['Date', 'Type', 'Details', 'Party', 'Flock', 'Amount', 'Paid', 'Due', 'Account', 'Note'],
        ...rows.map((t) => [t.date, KIND[t.kind].label, txnTitle(t), partyName(t.partyId), t.flockId ? Calc.flockName(S.get('flocks', t.flockId)) : '', t.amount, t.paid ?? '', ['sale', 'purchase', 'expense'].includes(t.kind) ? t.amount - (t.paid || 0) : '', accountName(t.accountId), t.note || ''])]), 'text/csv');
    });
    $el.on('click', '.btn-pdf', () => printHTML(`<table><thead><tr><th>Date</th><th>Type</th><th>Details</th><th>Party</th><th class="num">Amount</th><th class="num">Paid</th></tr></thead><tbody>
      ${rows.map((t) => `<tr><td>${esc(t.date)}</td><td>${esc(KIND[t.kind].label)}</td><td>${esc(txnTitle(t))}</td><td>${esc(partyName(t.partyId))}</td><td class="num">${fmtNum(t.amount)}</td><td class="num">${t.paid != null ? fmtNum(t.paid) : ''}</td></tr>`).join('')}</tbody></table>`, { title: `All transactions (${period})` }));
  },
};

// Shared form pieces for other modules (birds arrival, etc.)
export { payFields, bindPay, readPay, partyField, bindParties, accountField, setTotal, totalBox, saveTxn, photoField, bindPhotos, dateRow };
