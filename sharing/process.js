/* Process UI - revised transaction and PLC verification logic. */
'use strict';
// PLC communication timings (milliseconds). Change these values to tune the workflow.
const PLC_CONFIG = Object.freeze({
  WRITE_TIMEOUT_MS: 30000,
  WRITE_MAX_ATTEMPTS: 3,
  WRITE_RETRY_DELAY_MS: 1000,
  FEEDBACK_INITIAL_DELAY_MS: 500,
  FEEDBACK_TIMEOUT_MS: 30000,
  FEEDBACK_POLL_INTERVAL_MS: 500,
  FEEDBACK_READ_TIMEOUT_MS: 3000,
});

const machineNumber = Number(window.machineNumer);
if (
  !Number.isInteger(machineNumber) ||
  machineNumber < 1 ||
  machineNumber > 4 ||
  window.machineName !== `Press${machineNumber}`
)
  throw new Error('Số máy không hợp lệ.');
const plc = Object.fromEntries(
  [1, 2, 3, 4].map((i) => [
    `Press${i}`,
    {
      writeAddress: { name: `D610${i}`, value: 0 },
      feedbackAddress: { name: `D600${i}`, value: 0 },
      temporaryWriteAddress: { name: `D650${i}`, value: 0 },
    },
  ]),
);
const currentPLC = plc[window.machineName];
const stateNames = [
  'Xác thực thông tin của người thao tác',
  'Xác nhận sản phẩm, điều kiện và nhập thông tin',
  'Xác thực thông tin của người kiểm tra',
  'Xác nhận toàn bộ thông tin về sản phẩm, nhân viên và chuyển đổi',
];
const stepTitles = {
  1: 'Quét mã nhân viên thao tác',
  2: 'Quét mã số Lot sản phẩm và nhập thông tin',
  3: 'Quét mã nhân viên kiểm tra',
  4: 'Xác nhận toàn bộ thông tin và đổi chương trình',
};
const $ = (id) => document.getElementById(id);
const DOM = {
  staffScan: $('staffScan'),
  staffConfirm: $('staffConfirm'),
  lotInput: $('lotInput'),
  lotsTbody: $('lotsTbody'),
  stepLayers: document.querySelectorAll('.step-layer'),
  stepItems: document.querySelectorAll('.step-item'),
  helps: document.querySelectorAll('.help-container'),
};
const appState = {
  currentStep: 1,
  stepDone: { 1: false, 2: false, 3: false, 4: false },
  operator: null,
  confirmer: null,
  lots: [],
  groupConditionValue: null,
};
let auto_next_step = true;
let finalizeInProgress = false,
  plcWriteInProgress = false,
  finalizeHistoryDone = false,
  finalizeTransactionId = null,
  write_retry_times = 0;
let transactionUncertain = false;
let writeAccepted = false; // Prevent repeated WRITE after API acknowledgement
let feedbackDelayDone = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c],
  );
const boolIcon = (v) =>
  v == 1
    ? '<span style="color:#00c853;font-weight:700">✔</span>'
    : v == 0
      ? '<span style="color:#d50000;font-weight:700">✖</span>'
      : '-';
const focusInputById = (id) => {
  const el = $(id);
  if (el && !el.disabled) {
    el.focus();
    if (typeof el.select === 'function') el.select();
  }
};
const setInput = (id, v) => {
  if ($(id)) $(id).value = v ?? '';
};
function setMessage(id, type, msg) {
  const el = $(id);
  if (!el) return;
  el.innerHTML = msg ? `<div class="${type} mt-1" style="display:block">${msg}</div>` : '';
}
function clearMessage(id) {
  setMessage(id, '', '');
}
function showSpinner(id) {
  $(id)?.classList.remove('hidden');
}
function hideSpinner(id) {
  $(id)?.classList.add('hidden');
}
function enableCard(id) {
  const el = $(id);
  if (!el) return;
  el.classList.remove('disabled');
  el.querySelectorAll('input,button,select').forEach((x) => (x.disabled = false));
}
const enableCardAndLock = enableCard;
function disableCardAndLock(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add('disabled');
  el.querySelectorAll('input,button,select').forEach((x) => (x.disabled = true));
}
function setCompleteStep(step) {
  appState.stepDone[step] = true;
  render();
  return true;
}
function resetAllSteps() {
  Object.keys(appState.stepDone).forEach((k) => (appState.stepDone[k] = false));
  render();
}
function setStep(step) {
  DOM.stepLayers.forEach((el, i) => el.classList.toggle('active', i === step - 1));
  DOM.stepItems.forEach((el) => {
    const n = Number(el.dataset.step);
    el.classList.toggle('active', n === step);
    el.classList.toggle('completed', appState.stepDone[n]);
    el.classList.toggle('inactive', !appState.stepDone[n]);
  });
}
function render() {
  if ($('stepHeader')) $('stepHeader').textContent = stepTitles[appState.currentStep];
  if ($('stateLabel')) $('stateLabel').textContent = stateNames[appState.currentStep - 1];
  setStep(appState.currentStep);
  if ($('btnPrev')) $('btnPrev').disabled = appState.currentStep === 1;
  if ($('btnNext')) $('btnNext').disabled = appState.currentStep === 4;
  const focus = { 1: 'staffScan', 2: 'lotInput', 3: 'staffConfirm' }[appState.currentStep];
  if (focus) focusInputById(focus);
}
function goStep(step) {
  if (finalizeInProgress) return;
  if (step < 1 || step > 4) return;
  if (step > 1 && !appState.stepDone[step - 1]) return;
  appState.currentStep = step;
  render();
}
function auto_next() {
  if (auto_next_step) setTimeout(() => goStep(appState.currentStep + 1), 300);
}
function initCards() {
  enableCard('card-step-staff');
  ['card-step-lots', 'card-step-confirm-staff', 'card-step-finalize'].forEach(disableCardAndLock);
}
function newTransactionId() {
  return `TX-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
}
function ensureTransaction() {
  return (finalizeTransactionId ||= newTransactionId());
}
async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    return response;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`Timeout: ${url} sau ${timeoutMs} ms`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
async function jsonResponse(response, context) {
  if (!response.ok) throw new Error(`${context}: HTTP ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new Error(`${context}: JSON không hợp lệ`);
  }
}
async function readPLC(address = currentPLC.feedbackAddress.name, timeoutMs = 3000) {
  const r = await fetchWithTimeout(
    `/read?address=${encodeURIComponent(address)}`,
    { cache: 'no-store' },
    timeoutMs,
  );
  const data = await jsonResponse(r, `READ ${address}`);
  if (data?.value === undefined || data.value === null || data.value === '')
    throw new Error(`READ ${address}: thiếu value`);
  return data;
}
function showPopup(message = 'Thông báo') {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  const box = document.createElement('div');
  box.className = 'modal-box';
  const text = document.createElement('div');
  text.textContent = message;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'OK';
  btn.addEventListener('click', () => overlay.remove());
  box.append(text, btn);
  overlay.append(box);
  document.body.append(overlay);
  btn.focus();
  return overlay;
}
let loadingOverlay = null,
  loadingOverlayText = null;
function showLoading(message = 'Đang xử lý...') {
  if (loadingOverlay) {
    loadingOverlayText.textContent = message;
    return;
  }
  loadingOverlay = document.createElement('div');
  loadingOverlay.className = 'modal-overlay loading-overlay';
  const box = document.createElement('div');
  box.className = 'loading-box';
  const spin = document.createElement('div');
  spin.className = 'loading-spinner';
  loadingOverlayText = document.createElement('div');
  loadingOverlayText.textContent = message;
  box.append(spin, loadingOverlayText);
  loadingOverlay.append(box);
  document.body.append(loadingOverlay);
}
function updateLoadingText(message) {
  if (loadingOverlayText) loadingOverlayText.textContent = message;
}
function hideLoading() {
  loadingOverlay?.remove();
  loadingOverlay = null;
  loadingOverlayText = null;
}
function setHelpButtonTitles() {
  document
    .querySelectorAll('.help-button')
    .forEach((b) => (b.title = 'Bấm vào để xem thông tin trợ giúp'));
}
function secureAllTextInputs() {
  document.querySelectorAll('input[type="text"]').forEach((inp) => {
    if (!inp.name) inp.name = `field_${Math.random().toString(36).slice(2)}`;
    inp.autocomplete = 'off';
    inp.setAttribute('autocorrect', 'off');
    inp.setAttribute('autocapitalize', 'off');
    inp.spellcheck = false;
  });
}
function initInputClearButtons() {
  document
    .querySelectorAll('input[type="text"]:not([readonly]),input[type="number"]:not([readonly])')
    .forEach((input) => {
      if (input.dataset.clearAttached) return;
      input.dataset.clearAttached = '1';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'input-clear-btn';
      btn.textContent = '✖';
      input.insertAdjacentElement('afterend', btn);
      const parent = input.parentElement;
      if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      const update = () =>
        (btn.style.display =
          document.activeElement === input && input.value.trim() ? 'flex' : 'none');
      input.addEventListener('focus', update);
      input.addEventListener('input', update);
      input.addEventListener('blur', () => setTimeout(() => (btn.style.display = 'none'), 150));
      btn.addEventListener('click', () => {
        input.value = '';
        input.focus();
        update();
      });
    });
}
function addProcessEvent() {
  initInputClearButtons();
  secureAllTextInputs();
}
async function checkStaff() {
  clearMessage('staffMessage');
  const code = DOM.staffScan.value.trim().toUpperCase();
  DOM.staffScan.value = '';
  if (!code) {
    setMessage('staffMessage', 'error', 'Chưa nhập mã nhân viên');
    return;
  }
  showSpinner('spinner-step-staff');
  try {
    const r = await fetchWithTimeout(`/user/${encodeURIComponent(code)}`, {}, 10000);
    if (!r.ok) throw new Error('Không tìm thấy thông tin nhân viên này.');
    const d = await r.json();
    $('staffInfoArea').classList.remove('d-none');
    $('staffCode').textContent = d.StaffCode || '-';
    $('staffName').textContent = d.FullName || '-';
    $('staffPos').textContent = d.Position || '-';
    $('staffAlowScan').innerHTML = boolIcon(d.AlowScan);
    $('staffStatus').textContent = d.Status == 1 ? 'Đang còn làm việc' : 'Đã nghỉ việc';
    if (String(d.StaffCode || '').toUpperCase() !== code)
      throw new Error('Mã nhân viên không trùng khớp.');
    if (Number(d.Status) !== 1) throw new Error('Nhân viên đã nghỉ việc.');
    if (Number(d.AlowScan) !== 1) throw new Error('Nhân viên không được cấp đủ quyền hạn.');
    appState.operator = d;
    disableCardAndLock('card-step-staff');
    enableCard('card-step-lots');
    $('btnCheckGroup').disabled = appState.lots.length === 0;
    setMessage(
      'staffMessage',
      'success',
      `Đã xác thực thành công, nhân viên <strong>${escapeHtml(code)}</strong> có thể đổi điều kiện.`,
    );
    setCompleteStep(1);
    auto_next();
  } catch (e) {
    appState.operator = null;
    setMessage('staffMessage', 'error', escapeHtml(e.message));
  } finally {
    hideSpinner('spinner-step-staff');
  }
}
function renderLotsTable() {
  DOM.lotsTbody.innerHTML = appState.lots
    .map(
      (l, i) =>
        `<tr class="center middle"><td><b>${i + 1}</b></td><td id="step2_machine_${i}" class="hidden">${escapeHtml(window.machineName)}</td><td>${escapeHtml(l.lot)}</td><td>${escapeHtml(l.item_code || '-')}</td><td>${escapeHtml(l.next_proc || '-')}</td><td id="step2_prog_${i}">${escapeHtml(l.condition_value ?? '-')}</td><td>${escapeHtml(l.current_sh_qty ?? '-')}</td><td><input id="step2_press_${i}" type="number" class="form-control input-in-table center no-spinner" min="0" max="${Number(l.current_sh_qty) || 0}" value="${escapeHtml(l.press_qty ?? '')}" placeholder="???"></td><td class="hide-01"><input id="step2_rework_${i}" type="text" class="form-control input-in-table center" readonly value="${escapeHtml(l.rework || 'PD-00')}" data-selected="work-option-${escapeHtml((l.rework || 'PD-00').toLowerCase())}" onclick="selectWorkInputs('step2_rework_${i}')"></td><td><input id="step2_cmt_${i}" type="text" class="form-control input-in-table" value="${escapeHtml(l.comment || '')}" placeholder="-"></td><td><button type="button" class="btn btn-sm btn-outline-danger" onclick="removeLot(${i})">Xoá</button></td></tr>`,
    )
    .join('');
  $('btnCheckGroup').disabled = appState.lots.length === 0;
  addProcessEvent();
}
function captureLotInputs() {
  appState.lots.forEach((l, i) => {
    const p = $(`step2_press_${i}`),
      r = $(`step2_rework_${i}`),
      c = $(`step2_cmt_${i}`);
    if (p) l.press_qty_raw = p.value;
    if (r) l.rework = r.value;
    if (c) l.comment = c.value;
  });
}
function invalidateLotCheck() {
  appState.groupConditionValue = null;
  appState.stepDone[2] = false;
  appState.stepDone[3] = false;
  appState.stepDone[4] = false;
  appState.confirmer = null;
  finalizeHistoryDone = false;
  finalizeTransactionId = null;
  transactionUncertain = false;
  writeAccepted = false;
  feedbackDelayDone = false;
  disableCardAndLock('card-step-confirm-staff');
  disableCardAndLock('card-step-finalize');
}
function removeLot(i) {
  if (finalizeInProgress || finalizeHistoryDone || transactionUncertain) return;
  captureLotInputs();
  appState.lots.splice(i, 1);
  invalidateLotCheck();
  renderLotsTable();
  $('groupCheckResult').innerHTML = '';
  focusInputById('lotInput');
}
async function addLot() {
  if (finalizeInProgress || finalizeHistoryDone || transactionUncertain) return;
  clearMessage('lotsMessage');
  const lot = DOM.lotInput.value.trim();
  DOM.lotInput.value = '';
  if (!lot) {
    setMessage('lotsMessage', 'error', 'Chưa nhập mã số LOT');
    return;
  }
  showSpinner('spinner-step-lots');
  try {
    const r = await fetchWithTimeout(`/lot/info/${encodeURIComponent(lot)}`, {}, 10000);
    if (!r.ok) throw new Error('Không tìm thấy thông tin LOT');
    const info = await r.json();
    const lotNo = info.lot_no || info.lot || info['Lot No'] || lot;
    const itemCode = info.item_code || info['Item Code'];
    const nextProc = String(info.next_proc || info['Next Proc'] || '').trim();
    if (!['cur', 'cur 1', 'cur 2', 'cur 3'].includes(nextProc.toLowerCase()))
      throw new Error(`LOT ${lotNo} sai quy trình ép: ${nextProc || 'không có'}`);
    if (!itemCode) throw new Error('LOT thiếu mã sản phẩm.');
    const rc = await fetchWithTimeout(`/condition/${encodeURIComponent(itemCode)}`, {}, 10000);
    const cond = await jsonResponse(rc, 'Condition');
    const conditionValue = cond?.[nextProc];
    if (
      Number(cond.Status) !== 1 ||
      conditionValue === undefined ||
      conditionValue === null ||
      !Number.isFinite(Number(conditionValue))
    )
      throw new Error('Không có chương trình hợp lệ cho LOT.');
    if (appState.lots.some((x) => x.lot === lotNo)) throw new Error(`LOT '${lotNo}' đã tồn tại.`);
    captureLotInputs();
    invalidateLotCheck();
    appState.lots.push({
      lot: lotNo,
      item_code: itemCode,
      next_proc: nextProc,
      current_sh_qty: info.current_sh_qty ?? info['Current SH Qty'] ?? null,
      condition_value: Number(conditionValue),
      rework: 'PD-00',
      comment: '',
      press_qty_raw: '',
    });
    renderLotsTable();
    setMessage('lotsMessage', 'success', `Đã thêm mã số LOT '${escapeHtml(lotNo)}'`);
  } catch (e) {
    setMessage('lotsMessage', 'error', escapeHtml(e.message));
  } finally {
    hideSpinner('spinner-step-lots');
    focusInputById('lotInput');
  }
}
const workOptions = {
  'PD-00': 'Hàng bình thường',
  'PD-01': 'Hàng thiếu do chờ biến màu',
  'PD-02': 'Hàng thiếu do chờ xác nhận',
  'PD-03': 'Hàng tách lần ép',
  'PD-04': 'Hàng sự cố máy cần ép lại',
  'PD-05': 'Hàng test điều kiện',
};
function selectWorkInputs(inputId) {
  const box = $('step2-work-option');
  const input = $(inputId);
  if (!box || !input) return;
  box.classList.remove('hidden');
  box.innerHTML = Object.entries(workOptions)
    .map(
      ([code, label]) =>
        `<button type="button" class="work-option-ratio ${input.value === code ? 'selected' : ''}" onclick="complete_input_value('step2-work-option','${inputId}','${code}','${escapeHtml(label)}','work-option-${code.toLowerCase()}')"><b>${code}</b> - ${escapeHtml(label)}</button>`,
    )
    .join('');
}
function complete_input_value(boxId, inputId, value, title, selected) {
  const input = $(inputId),
    box = $(boxId);
  if (!input || !box) return;
  input.value = value;
  input.title = `${value}: ${title}`;
  input.dataset.selected = selected;
  box.classList.add('hidden');
}
function validateLots() {
  captureLotInputs();
  const errors = [];
  if (!appState.lots.length) errors.push('Cần ít nhất 1 LOT.');
  const conditions = appState.lots.map((l) => l.condition_value);
  for (let i = 0; i < appState.lots.length; i++) {
    const l = appState.lots[i],
      qtyRaw = l.press_qty_raw,
      max = Number(l.current_sh_qty);
    const qty = qtyRaw === '' || qtyRaw === undefined ? null : Number(qtyRaw);
    if (qty === null || !Number.isInteger(qty) || qty <= 0)
      errors.push(`Dòng ${i + 1}: Số lượng ép phải là số nguyên > 0.`);
    if (!Number.isFinite(max) || max < 0 || qty > Math.ceil(max))
      errors.push(`Dòng ${i + 1}: Số lượng ép vượt tổng sheet hoặc tổng sheet không hợp lệ.`);
    if (!Number.isInteger(Number(l.condition_value)) || Number(l.condition_value) <= 0)
      errors.push(`Dòng ${i + 1}: Chương trình không hợp lệ.`);
    if (!l.rework) errors.push(`Dòng ${i + 1}: Chưa chọn xử lý.`);
    l.press_qty = qty;
  }
  if (conditions.length && !conditions.every((c) => Number(c) === Number(conditions[0])))
    errors.push('Các chương trình ép không đồng nhất.');
  return errors;
}
function checkGroupManual() {
  clearMessage('lotsMessage');
  const errors = validateLots();
  if (errors.length) {
    setMessage(
      'lotsMessage',
      'error',
      `Vui lòng kiểm tra ${errors.length} lỗi:<ul>${errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>`,
    );
    focusInputById('lotInput');
    return;
  }
  appState.groupConditionValue = Number(appState.lots[0].condition_value);
  disableCardAndLock('card-step-lots');
  enableCard('card-step-confirm-staff');
  setMessage(
    'lotsMessage',
    'success',
    `Điều kiện cuối cùng là <strong style="color:red;border:1px solid red;border-radius:3px;padding:2px 8px">${appState.groupConditionValue}</strong> sẽ được nạp vào máy.`,
  );
  setCompleteStep(2);
  auto_next();
}
async function checkConfirmStaff() {
  clearMessage('confirmMessage');
  const code = DOM.staffConfirm.value.trim().toUpperCase();
  DOM.staffConfirm.value = '';
  if (!code) {
    setMessage('confirmMessage', 'error', 'Chưa nhập mã nhân viên');
    return;
  }
  showSpinner('spinner-step-confirm-staff');
  try {
    const r = await fetchWithTimeout(`/user/${encodeURIComponent(code)}`, {}, 10000);
    if (!r.ok) throw new Error('Không tìm thấy nhân viên.');
    const d = await r.json();
    $('confirmStaffInfo').classList.remove('d-none');
    $('confirmCode').textContent = d.StaffCode || '-';
    $('confirmName').textContent = d.FullName || '-';
    $('confirmPos').textContent = d.Position || '-';
    $('confirmAlowConfirm').innerHTML = boolIcon(d.AlowConfirm);
    $('confirmStatus').textContent = d.Status == 1 ? 'Đang còn làm việc' : 'Đã nghỉ việc';
    if (String(d.StaffCode || '').toUpperCase() !== code)
      throw new Error('Mã nhân viên không trùng khớp.');
    if (code === String(appState.operator?.StaffCode || '').toUpperCase())
      throw new Error('Nhân viên xác nhận không được trùng nhân viên thao tác.');
    if (Number(d.Status) !== 1 || Number(d.AlowConfirm) !== 1)
      throw new Error('Nhân viên không đủ quyền xác nhận.');
    appState.confirmer = d;
    currentPLC.writeAddress.value = appState.groupConditionValue;
    disableCardAndLock('card-step-confirm-staff');
    enableCard('card-step-finalize');
    setMessage(
      'confirmMessage',
      'success',
      `Đã xác thực thành công, nhân viên <strong>${escapeHtml(code)}</strong> có đủ điều kiện xác nhận.`,
    );
    setCompleteStep(3);
    auto_next();
    finalizeProcess();
  } catch (e) {
    appState.confirmer = null;
    setMessage('confirmMessage', 'error', escapeHtml(e.message));
  } finally {
    hideSpinner('spinner-step-confirm-staff');
  }
}
function finalizeProcess() {
  const operator = appState.operator,
    confirmer = appState.confirmer;
  const userTable = `<div class="final-box"><h5 class="final-title">Thông tin nhân viên</h5><table class="table table-bordered table-sm bg-white final-table"><thead><tr><th></th><th>Nhân viên thao tác</th><th>Nhân viên xác nhận</th></tr></thead><tbody>${[
    ['Mã nhân viên', 'StaffCode'],
    ['Họ tên', 'FullName'],
    ['Chức vụ', 'Position'],
  ]
    .map(
      ([label, key]) =>
        `<tr><th>${label}</th><td>${escapeHtml(operator?.[key])}</td><td>${escapeHtml(confirmer?.[key])}</td></tr>`,
    )
    .join(
      '',
    )}<tr><th>Trạng thái</th><td>${operator?.Status == 1 ? 'Đang làm việc' : 'Đã nghỉ'}</td><td>${confirmer?.Status == 1 ? 'Đang làm việc' : 'Đã nghỉ'}</td></tr><tr><th>Cho phép chuyển điều kiện</th><td>${boolIcon(operator?.AlowScan)}</td><td>${boolIcon(confirmer?.AlowScan)}</td></tr><tr><th>Cho phép xác nhận</th><td>${boolIcon(operator?.AlowConfirm)}</td><td>${boolIcon(confirmer?.AlowConfirm)}</td></tr></tbody></table></div>`;
  const lotsTable = `<div class="final-box"><h5 class="final-title">Danh sách LOT sản phẩm trong máy ép</h5><table class="table table-bordered table-sm bg-white final-table"><thead><tr><th>#</th><th>Mã LOT</th><th>Mã sản phẩm</th><th>Quy trình tiếp theo</th><th>Tổng sheet</th><th>Sheet trong máy</th><th>Số điều kiện</th></tr></thead><tbody>${appState.lots.map((l, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(l.lot)}</td><td>${escapeHtml(l.item_code)}</td><td>${escapeHtml(l.next_proc)}</td><td>${escapeHtml(l.current_sh_qty)}</td><td>${escapeHtml(l.press_qty)}</td><td>${escapeHtml(l.condition_value)}</td></tr>`).join('')}</tbody></table></div>`;
  const conditionTable = `<div class="final-box"><h5 class="final-title">Điều kiện của máy ép số ${machineNumber}</h5><table class="table table-bordered table-sm bg-white final-table"><thead><tr><th>Điều kiện</th><th>Giá trị</th><th>Xác nhận</th></tr></thead><tbody><tr><th>Trên phần mềm</th><td id="prg_write">${escapeHtml(appState.groupConditionValue)}</td><td id="program_change_confirm" rowspan="2">???</td></tr><tr><th>Trên máy ép</th><td><span id="prg_read" data-address="${currentPLC.feedbackAddress.name}">??</span></td></tr></tbody></table></div>`;
  $('finalResult').innerHTML = userTable + lotsTable + conditionTable;
}
function confirmApply_Show() {
  if (!finalizeInProgress) $('step6-confirm-apply').classList.remove('hidden');
}
function confirmApply_Hide() {
  $('step6-confirm-apply').classList.add('hidden');
}
// Update every currently rendered element bound to this machine feedback register.
// Only run after the PLC feedback has been confirmed, not merely after POST /write.
function updateFeedbackBoundElements(confirmedValue) {
  const address = currentPLC.feedbackAddress.name.toUpperCase();
  const value = String(confirmedValue);
  document.querySelectorAll('[data-address]').forEach((el) => {
    if (
      String(el.getAttribute('data-address') || '')
        .trim()
        .toUpperCase() === address
    ) {
      el.textContent = value;
    }
  });
  currentPLC.feedbackAddress.value = Number(confirmedValue);
}
function finalDone_Show() {
  $('step6-final-done').classList.remove('hidden');
}
function finalDone_Hide() {
  $('step6-final-done').classList.add('hidden');
}
function buildHistoryRows() {
  const errors = validateLots();
  if (errors.length) throw new Error(errors.join('; '));
  return appState.lots.map((l) => ({
    machine: window.machineName,
    product_name: l.item_code,
    lot_no: l.lot,
    staff_scan: appState.operator?.StaffCode,
    staff_check: appState.confirmer?.StaffCode,
    press_qty: l.press_qty,
    total_sheets: l.current_sh_qty ?? 0,
    program_no: appState.groupConditionValue,
    rework: l.rework,
    comment: l.comment || '',
  }));
}
async function submitHystoryData() {
  const rows = buildHistoryRows();
  const id = ensureTransaction();
  const r = await fetchWithTimeout(
    '/process-history',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Transaction-ID': id },
      body: JSON.stringify({ rows, transaction_id: id }),
    },
    10000,
  );
  const result = await jsonResponse(r, 'History');
  if (String(result?.status).toUpperCase() !== 'OK')
    throw new Error(result?.message || 'History không trả về OK');
  return true;
}
/* A missing/invalid HTTP response does not prove the PLC did not receive WRITE. */
async function sendFinalDataToPLC() {
  if (plcWriteInProgress) throw new Error('Đang có giao dịch PLC khác.');
  plcWriteInProgress = true;
  try {
    const address = currentPLC.writeAddress.name;
    const value = Number(currentPLC.writeAddress.value);
    if (!Number.isInteger(value) || value < 1 || value > 65535)
      throw new Error(`${address}: giá trị ngoài phạm vi 1..65535`);
    const id = ensureTransaction();
    if (writeAccepted) return true; // Reconfirm feedback only; never resend acknowledged WRITE.
    if (transactionUncertain)
      throw new Error('WRITE trước chưa xác định kết quả. Không tự gửi lại.');

    for (let attempt = 1; attempt <= PLC_CONFIG.WRITE_MAX_ATTEMPTS; attempt++) {
      write_retry_times = attempt;
      showLoading(`Đang gửi ${address}=${value}, lần ${attempt}/${PLC_CONFIG.WRITE_MAX_ATTEMPTS}...`);
      let response;
      try {
        response = await fetchWithTimeout('/write', {
          method: 'POST',
          headers: {'Content-Type':'application/json','X-Transaction-ID':id},
          body: JSON.stringify({address,value,transaction_id:id}),
        }, PLC_CONFIG.WRITE_TIMEOUT_MS);
      } catch (e) {
        transactionUncertain = true;
        throw new Error(`Không xác định kết quả WRITE: ${e.message}. Không tự gửi lại.`);
      }

      // The current server returns HTTP 400 when write_d_value reports failure.
      // Treat HTTP errors as uncertain; only an explicit JSON status NG is retried.
      if (!response.ok) {
        transactionUncertain = true;
        throw new Error(`WRITE HTTP ${response.status}: kết quả chưa xác định. Không tự gửi lại.`);
      }
      let result;
      try { result = await response.json(); }
      catch (e) {
        transactionUncertain = true;
        throw new Error('WRITE trả JSON không hợp lệ. Không tự gửi lại.');
      }
      const status = String(result?.status || '').toUpperCase();
      if (status === 'OK') {
        // Verify the response belongs to the intended write.
        if (String(result.address || '').toUpperCase() !== address.toUpperCase() ||
            Number(result.writeValue) !== value || Number(result.readValue) !== value ||
            result.writeStatus !== true) {
          transactionUncertain = true;
          throw new Error('WRITE OK nhưng dữ liệu phản hồi không khớp. Không tự gửi lại.');
        }
        writeAccepted = true;
        transactionUncertain = false;
        return true;
      }
      if (status !== 'NG') {
        transactionUncertain = true;
        throw new Error(`WRITE trả status không xác định (${status || 'trống'}). Không tự gửi lại.`);
      }
      // Explicit NG: retry with a bounded attempt count, per requested workflow.
      if (attempt === PLC_CONFIG.WRITE_MAX_ATTEMPTS)
        throw new Error(`WRITE ${address}=${value} vẫn NG sau ${attempt} lần.`);
      await sleep(PLC_CONFIG.WRITE_RETRY_DELAY_MS);
    }
    return false;
  } finally { plcWriteInProgress = false; }
}
async function confirmPLCValue(expectedValue, options = {}) {
  const address = options.address || currentPLC.feedbackAddress.name;
  const timeoutMs = PLC_CONFIG.FEEDBACK_TIMEOUT_MS;
  const intervalMs = PLC_CONFIG.FEEDBACK_POLL_INTERVAL_MS;
  const readTimeoutMs = PLC_CONFIG.FEEDBACK_READ_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  let reads = 0, lastValue = 'N/A', lastError = null;
  while (Date.now() < deadline) {
    reads++;
    const remaining = deadline - Date.now();
    setMessage('finalMessage','success',`Đang chờ PLC xác nhận...<br>Đọc ${address}: lần ${reads}, còn ${Math.ceil(remaining/1000)} giây`);
    try {
      const data = await readPLC(address, Math.max(1, Math.min(readTimeoutMs, remaining)));
      lastValue = data.value;
      const actual = Number(data.value);
      if (Number.isFinite(actual) && actual === Number(expectedValue)) {
        updateFeedbackBoundElements(actual);
        return {success:true,address,expected:Number(expectedValue),actual,retryCount:reads-1};
      }
      lastError = new Error(`${address}=${data.value}, chưa khớp ${expectedValue}`);
    } catch (e) { lastError = e; }
    const waitMs = Math.min(intervalMs, Math.max(0, deadline-Date.now()));
    if (waitMs > 0) await sleep(waitMs);
  }
  throw new Error(`PLC chưa xác nhận ${address} sau ${timeoutMs/1000} giây. Giá trị cuối: ${lastValue}. ${lastError?.message || ''}`);
}
async function finalizeConfirmed() {
  if (finalizeInProgress || appState.stepDone[4]) return;
  if (!appState.stepDone[1] || !appState.stepDone[2] || !appState.stepDone[3]) {
    setMessage('finalMessage', 'error', 'Chưa hoàn thành đủ các bước xác thực.');
    return;
  }
  finalizeInProgress = true;
  const id = ensureTransaction();
  showLoading('Đang xử lý xác nhận...');
  showSpinner('spinner-step-confirm-apply');
  disableCardAndLock('card-step-finalize');
  clearMessage('finalMessage');
  try {
    if (!finalizeHistoryDone) {
      await submitHystoryData();
      finalizeHistoryDone = true;
    }
    const expected = Math.round(Number(currentPLC.writeAddress.value));
    await sendFinalDataToPLC();
    if (writeAccepted) {
      // Delay once after WRITE acknowledgement, not on later feedback-only retries.
      if (!feedbackDelayDone) {
        await sleep(PLC_CONFIG.FEEDBACK_INITIAL_DELAY_MS);
        feedbackDelayDone = true;
      }
    }
    const result = await confirmPLCValue(expected, {address:currentPLC.feedbackAddress.name});
    updateFeedbackBoundElements(result.actual);
    $('program_change_confirm').innerHTML = boolIcon(1);
    setMessage(
      'finalMessage',
      'success',
      `Đã gửi điều kiện số ${expected} đến PLC của máy ép thành công.`,
    );
    setCompleteStep(4);
    confirmApply_Hide();
    finalDone_Show();
  } catch (e) {
    console.error(`[FINALIZE][${id}]`, e);
    $('program_change_confirm') && ($('program_change_confirm').innerHTML = boolIcon(0));
    setMessage(
      'finalMessage',
      'error',
      `Không thể hoàn tất xác nhận: ${escapeHtml(e.message)}<br>${transactionUncertain ? 'Không được tự động gửi lại WRITE khi kết quả chưa xác định.' : 'Có thể thử xác nhận lại sau khi kiểm tra PLC.'}`,
    );
    enableCardAndLock('card-step-finalize');
  } finally {
    hideLoading();
    hideSpinner('spinner-step-confirm-apply');
    finalizeInProgress = false;
  }
}
function resetAll() {
  if (finalizeInProgress || plcWriteInProgress || transactionUncertain) {
    showPopup('Không thể reset khi giao dịch đang xử lý hoặc trạng thái PLC chưa xác định.');
    return;
  }
  appState.currentStep = 1;
  appState.lots = [];
  appState.groupConditionValue = null;
  appState.operator = null;
  appState.confirmer = null;
  finalizeHistoryDone = false;
  finalizeTransactionId = null;
  writeAccepted = false;
  feedbackDelayDone = false;
  write_retry_times = 0;
  currentPLC.writeAddress.value = 0;
  Object.keys(appState.stepDone).forEach((k) => (appState.stepDone[k] = false));
  ['staffScan', 'lotInput', 'staffConfirm', 'plcValue'].forEach((id) => setInput(id, ''));
  $('staffInfoArea')?.classList.add('d-none');
  $('confirmStaffInfo')?.classList.add('d-none');
  DOM.lotsTbody.innerHTML = '';
  $('groupCheckResult').innerHTML = '';
  $('finalResult').innerHTML = '';
  ['staffMessage', 'lotsMessage', 'confirmMessage', 'finalMessage'].forEach(clearMessage);
  initCards();
  render();
}
function reloadAll() {
  if (finalizeInProgress || transactionUncertain) {
    showPopup('Không thể tải lại khi giao dịch chưa xác định.');
    return;
  }
  location.reload();
}
function update_explanner_info() {
  if (typeof window.processCheckLatestExplanner === 'function')
    window.processCheckLatestExplanner();
  setTimeout(update_explanner_info, 5000);
}
function assignEvent() {
  const events = [
    ['btnCheckStaff', checkStaff],
    ['btnAddLot', addLot],
    ['btnCheckGroup', checkGroupManual],
    ['btnCheckConfirm', checkConfirmStaff],
    ['btnConfirmChange_Dialog', confirmApply_Show],
    ['btnConfirmChange_No', confirmApply_Hide],
    ['btnConfirmChange_Yes', finalizeConfirmed],
    ['btn-reset', reloadAll],
    ['btnFinalDone_OK', finalDone_Hide],
  ];
  events.forEach(([id, fn]) => $(id)?.addEventListener('click', fn));
  [
    ['staffScan', checkStaff],
    ['lotInput', addLot],
    ['staffConfirm', checkConfirmStaff],
  ].forEach(([id, fn]) =>
    $(id)?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        fn();
      }
    }),
  );
  $('btnPrev')?.addEventListener('click', () => goStep(appState.currentStep - 1));
  $('btnNext')?.addEventListener('click', () => goStep(appState.currentStep + 1));
  DOM.stepItems.forEach((item) =>
    item.addEventListener('click', () => goStep(Number(item.dataset.step))),
  );
  DOM.helps.forEach((help) => {
    const btn = help.querySelector('.help-button'),
      box = help.querySelector('.help-box');
    if (!btn || !box) return;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = box.classList.toggle('show');
      btn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', (e) => {
      if (!help.contains(e.target)) {
        box.classList.remove('show');
        btn.setAttribute('aria-expanded', 'false');
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        box.classList.remove('show');
        btn.setAttribute('aria-expanded', 'false');
      }
    });
  });
}
document.addEventListener(
  'wheel',
  (e) => {
    if (document.activeElement?.classList?.contains('no-spinner')) e.preventDefault();
  },
  { passive: false },
);
document.addEventListener('keydown', (e) => {
  if (
    document.activeElement?.classList?.contains('no-spinner') &&
    ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)
  )
    e.preventDefault();
});
document.addEventListener('DOMContentLoaded', () => {
  assignEvent();
  addProcessEvent();
  setHelpButtonTitles();
  resetAll();
  window.addEventListener(
    'load',
    () => {
      setTimeout(update_explanner_info, 1000);
    },
    { once: true },
  );
  new MutationObserver(() => addProcessEvent()).observe(document.body, {
    childList: true,
    subtree: true,
  });
  const footer = $('textFooter_program_no');
  if (footer) footer.dataset.address = currentPLC.feedbackAddress.name;
});
