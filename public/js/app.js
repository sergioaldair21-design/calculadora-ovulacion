const THEME_STORAGE_KEY = 'ovulacion_theme';
const THEME_ORDER = ['light', 'dark', 'gray'];
const THEME_ICONS = {
  light: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
  dark: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
  gray: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3v18"/></svg>'
};
const THEME_META = {
  light: { label: 'Modo claro', nextLabel: 'Cambiar a modo oscuro' },
  dark: { label: 'Modo oscuro', nextLabel: 'Cambiar a modo gris' },
  gray: { label: 'Modo gris', nextLabel: 'Cambiar a modo claro' }
};

const VIEW_HASHES = {
  calculator: '#calculadora',
  projection: '#proyeccion',
  records: '#personas'
};
const VALID_VIEWS = ['calculator', 'projection', 'records'];
const memoryStorage = {};
let currentView = 'calculator';
let currentAuthMode = 'login';
let currentUser = null;
let savedRecords = [];
let editingRecordId = null;
let cycleDayData = [];
let cycleDayNodes = [];
let selectedCycleDayIdx = 0;

function getViewFromHash() {
  const hash = window.location && typeof window.location.hash === 'string'
    ? window.location.hash.toLowerCase()
    : '';
  if (hash === '#proyeccion') return 'projection';
  if (hash === '#personas') return 'records';
  return 'calculator';
}

function setActiveView(viewName, options = {}) {
  const target = VALID_VIEWS.includes(viewName) ? viewName : 'calculator';
  currentView = target;

  const panels = {
    calculator: document.getElementById('viewCalculator'),
    projection: document.getElementById('viewProjection'),
    records: document.getElementById('viewRecords')
  };
  const tabs = {
    calculator: document.getElementById('tabViewCalculator'),
    projection: document.getElementById('tabViewProjection'),
    records: document.getElementById('tabViewRecords')
  };

  VALID_VIEWS.forEach((name) => {
    const isActive = name === target;
    if (panels[name]) {
      panels[name].style.display = isActive ? 'block' : 'none';
    }
    if (tabs[name]) {
      if (tabs[name].classList && typeof tabs[name].classList.toggle === 'function') {
        tabs[name].classList.toggle('active', isActive);
      }
      tabs[name].setAttribute('aria-selected', isActive ? 'true' : 'false');
    }
  });

  if (!options.skipHash && window.location && window.history && typeof window.history.replaceState === 'function') {
    const nextHash = VIEW_HASHES[target];
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  }

  if (options.scroll !== false && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  return target;
}

function safeGetStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return Object.prototype.hasOwnProperty.call(memoryStorage, key) ? memoryStorage[key] : null;
  }
}

function safeSetStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    memoryStorage[key] = String(value);
  }
}

function applyTheme(theme) {
  const normalized = THEME_ORDER.includes(theme) ? theme : 'light';
  if (normalized === 'light') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', normalized);
  }

  const meta = THEME_META[normalized];
  const iconEl = document.getElementById('themeIcon');
  const labelEl = document.getElementById('themeLabel');
  const btn = document.getElementById('themeToggleBtn');

  if (iconEl) {
    iconEl.innerHTML = THEME_ICONS[normalized];
  }
  if (labelEl) {
    labelEl.textContent = meta.label;
  }
  if (btn) {
    btn.title = meta.nextLabel;
    btn.setAttribute('aria-label', meta.nextLabel);
  }

  safeSetStorage(THEME_STORAGE_KEY, normalized);
  return normalized;
}

function initTheme() {
  const saved = safeGetStorage(THEME_STORAGE_KEY);
  return applyTheme(saved || 'light');
}

function cycleTheme() {
  const active = document.documentElement.getAttribute('data-theme') || 'light';
  const idx = THEME_ORDER.indexOf(active);
  const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
  return applyTheme(next);
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setMessage(elementId, type, text) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.className = 'status-message';
  el.textContent = '';
  if (text) {
    el.classList.add(type === 'success' ? 'success' : 'error');
    el.textContent = text;
  }
}

function setAuthMode(mode) {
  currentAuthMode = mode === 'register' ? 'register' : 'login';
  const isRegister = currentAuthMode === 'register';

  document.getElementById('tabLogin').classList.toggle('active', !isRegister);
  document.getElementById('tabRegister').classList.toggle('active', isRegister);
  document.getElementById('authNameGroup').style.display = isRegister ? 'block' : 'none';
  document.getElementById('confirmPasswordGroup').style.display = isRegister ? 'block' : 'none';
  document.getElementById('authPasswordConfirm').required = isRegister;
  document.getElementById('authPassword').autocomplete = isRegister ? 'new-password' : 'current-password';
  document.getElementById('authSubmitBtn').textContent = isRegister ? 'Crear cuenta' : 'Iniciar sesión';
  setMessage('authMessage', 'error', '');
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message = payload?.error || 'Ocurrió un error al comunicarse con el servidor';
    const err = new Error(message);
    err.status = response.status;
    throw err;
  }

  return payload;
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  setMessage('authMessage', 'error', '');

  const email = document.getElementById('authEmail').value.trim().toLowerCase();
  const password = document.getElementById('authPassword').value;
  const name = document.getElementById('authName').value.trim();
  const confirmPassword = document.getElementById('authPasswordConfirm').value;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setMessage('authMessage', 'error', 'Ingresa un correo electrónico válido');
    return;
  }

  if (password.length < 6) {
    setMessage('authMessage', 'error', 'La contraseña debe tener al menos 6 caracteres');
    return;
  }

  if (currentAuthMode === 'register' && password !== confirmPassword) {
    setMessage('authMessage', 'error', 'Las contraseñas no coinciden');
    return;
  }

  const btn = document.getElementById('authSubmitBtn');
  btn.disabled = true;

  try {
    const endpoint = currentAuthMode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const body = currentAuthMode === 'register'
      ? { email, password, name }
      : { email, password };

    const data = await apiFetch(endpoint, {
      method: 'POST',
      body: JSON.stringify(body)
    });

    document.getElementById('authForm').reset();
    await setAuthenticatedUI(data.user);
  } catch (err) {
    setMessage('authMessage', 'error', err.message);
  } finally {
    btn.disabled = false;
  }
}

async function handleLogout() {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignorar errores de red al cerrar sesión localmente
  }
  setGuestUI();
}

function openAuthModal(mode = 'login') {
  setAuthMode(mode);
  const modal = document.getElementById('authModal');
  if (modal) {
    modal.style.display = 'flex';
  }
}

function closeAuthModal() {
  const modal = document.getElementById('authModal');
  if (modal) {
    modal.style.display = 'none';
  }
  setMessage('authMessage', 'error', '');
}

function handleModalBackdropClick(event) {
  if (event?.target?.id === 'authModal') {
    closeAuthModal();
  }
}

function setGuestUI() {
  currentUser = null;
  savedRecords = [];
  closeAuthModal();
  cancelEditRecord(true);

  document.getElementById('userSessionBar').style.display = 'none';
  document.getElementById('guestAuthButtons').style.display = 'inline-flex';
  document.getElementById('savePersonFields').style.display = 'none';
  document.getElementById('savePersonGuestPrompt').style.display = 'block';
  document.getElementById('recordsAuthedBody').style.display = 'none';
  document.getElementById('recordsGuestBanner').style.display = 'block';
  document.getElementById('recordsCount').textContent = '0';
  document.getElementById('navRecordsCount').textContent = '0';
  document.getElementById('recordsTableBody').innerHTML = '';
}

async function setAuthenticatedUI(user) {
  currentUser = user;
  closeAuthModal();

  const label = user?.name ? `${user.name} (${user.email})` : user?.email || 'Sesión activa';
  document.getElementById('sessionUserLabel').textContent = label;
  document.getElementById('guestAuthButtons').style.display = 'none';
  document.getElementById('userSessionBar').style.display = 'inline-flex';
  document.getElementById('savePersonGuestPrompt').style.display = 'none';
  document.getElementById('savePersonFields').style.display = 'block';
  document.getElementById('recordsGuestBanner').style.display = 'none';
  document.getElementById('recordsAuthedBody').style.display = 'block';

  await loadSavedRecords();
}

function setDefaultFormValues() {
  const today = new Date();
  const defaultDate = new Date(today);
  defaultDate.setDate(today.getDate() - 14);

  const yyyy = defaultDate.getFullYear();
  const mm = String(defaultDate.getMonth() + 1).padStart(2, '0');
  const dd = String(defaultDate.getDate()).padStart(2, '0');
  document.getElementById('lastPeriodDate').value = `${yyyy}-${mm}-${dd}`;
  document.getElementById('cycleLength').value = 28;
  document.getElementById('periodDuration').value = 5;
  document.getElementById('lutealPhase').value = 14;
  document.getElementById('cycleRegularity').value = 'regular';

  document.getElementById('cycleValue').textContent = '28 d';
  document.getElementById('periodValue').textContent = '5 d';
  document.getElementById('lutealValue').textContent = '14 d';
}

async function loadSavedRecords() {
  const refreshBtn = document.getElementById('refreshRecordsBtn');
  if (refreshBtn) refreshBtn.disabled = true;

  try {
    const data = await apiFetch('/api/records', { method: 'GET' });
    savedRecords = Array.isArray(data?.records) ? data.records : [];
    renderRecordsTable();
  } catch (err) {
    if (err.status === 401) {
      setGuestUI();
      return;
    }
    setMessage('recordFormMessage', 'error', err.message);
  } finally {
    if (refreshBtn) refreshBtn.disabled = false;
  }
}

function renderRecordsTable() {
  const search = (document.getElementById('recordsSearch')?.value || '').trim().toLowerCase();
  const filtered = savedRecords.filter((rec) => {
    if (!search) return true;
    const haystack = [rec.person_name, rec.person_email, rec.notes]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(search);
  });

  document.getElementById('recordsCount').textContent = String(savedRecords.length);
  document.getElementById('navRecordsCount').textContent = String(savedRecords.length);

  const emptyEl = document.getElementById('recordsEmpty');
  const wrapEl = document.getElementById('recordsTableWrap');
  const tbody = document.getElementById('recordsTableBody');

  if (filtered.length === 0) {
    emptyEl.style.display = 'block';
    wrapEl.style.display = 'none';
    emptyEl.textContent = savedRecords.length === 0
      ? 'Aún no has guardado personas en tu cuenta. Completa los datos del ciclo, escribe un nombre y selecciona Guardar persona.'
      : 'No se encontraron personas que coincidan con la búsqueda.';
    tbody.innerHTML = '';
    return;
  }

  emptyEl.style.display = 'none';
  wrapEl.style.display = 'block';
  tbody.innerHTML = '';

  filtered.forEach((rec) => {
    const tr = document.createElement('tr');
    const isEditing = editingRecordId !== null && Number(rec.id) === editingRecordId;
    if (isEditing) {
      tr.className = 'is-editing';
    }

    const lmpFormatted = formatDate(parseInputDate(rec.last_period_date), { day: 'numeric', month: 'short', year: 'numeric' });
    const ovFormatted = formatDate(parseInputDate(rec.ovulation_date));
    const fStartFormatted = formatDate(parseInputDate(rec.fertile_start));
    const fEndFormatted = formatDate(parseInputDate(rec.fertile_end));
    const nextPeriodFormatted = formatDate(parseInputDate(rec.next_period_date));

    const editingBadge = isEditing ? '<span class="record-editing-tag">Editando</span>' : '';
    const emailLine = rec.person_email
      ? `<div class="record-sub">${escapeHtml(rec.person_email)}</div>`
      : '';
    const notesLine = rec.notes
      ? `<div class="record-sub">${escapeHtml(rec.notes)}</div>`
      : '';

    tr.innerHTML = `
      <td>
        <div class="record-person-name">${escapeHtml(rec.person_name)}${editingBadge}</div>
        ${emailLine}
        ${notesLine}
      </td>
      <td data-label="Última regla">
        ${lmpFormatted}
        <div class="record-sub">Ciclo ${Number(rec.cycle_length)} d · Regla ${Number(rec.period_duration)} d (${escapeHtml(rec.cycle_regularity)})</div>
      </td>
      <td data-label="Ovulación"><span class="cycle-ovulation-text">${ovFormatted}</span></td>
      <td data-label="Ventana fértil"><span class="cycle-fertile-text">${fStartFormatted} – ${fEndFormatted}</span></td>
      <td data-label="Próxima regla">${nextPeriodFormatted}</td>
      <td class="align-end">
        <div class="record-actions" style="justify-content: flex-end;">
          <button type="button" class="mini-btn" onclick="loadRecordIntoForm(${Number(rec.id)})">Cargar</button>
          <button type="button" class="mini-btn danger" onclick="deletePersonRecord(${Number(rec.id)})">Eliminar</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function loadRecordIntoForm(recordId) {
  const rec = savedRecords.find((item) => Number(item.id) === Number(recordId));
  if (!rec) return;

  editingRecordId = Number(rec.id);
  document.getElementById('lastPeriodDate').value = rec.last_period_date;
  document.getElementById('cycleLength').value = rec.cycle_length;
  document.getElementById('periodDuration').value = rec.period_duration;
  document.getElementById('lutealPhase').value = rec.luteal_phase;
  document.getElementById('cycleRegularity').value = rec.cycle_regularity;

  document.getElementById('cycleValue').textContent = `${rec.cycle_length} d`;
  document.getElementById('periodValue').textContent = `${rec.period_duration} d`;
  document.getElementById('lutealValue').textContent = `${rec.luteal_phase} d`;

  document.getElementById('personName').value = rec.person_name || '';
  document.getElementById('personEmail').value = rec.person_email || '';
  document.getElementById('personNotes').value = rec.notes || '';

  document.getElementById('saveRecordBtn').textContent = 'Actualizar registro';
  document.getElementById('cancelEditBtn').style.display = 'inline-block';
  setMessage('recordFormMessage', 'success', `Editando registro de ${rec.person_name}`);

  calcularOvulacion();
  if (savedRecords.length > 0) {
    renderRecordsTable();
  }
  setActiveView('calculator', { scroll: true });
}

function cancelEditRecord(silent = false) {
  editingRecordId = null;
  const nameEl = document.getElementById('personName');
  const emailEl = document.getElementById('personEmail');
  const notesEl = document.getElementById('personNotes');
  const saveBtn = document.getElementById('saveRecordBtn');
  const cancelBtn = document.getElementById('cancelEditBtn');

  if (nameEl) nameEl.value = '';
  if (emailEl) emailEl.value = '';
  if (notesEl) notesEl.value = '';
  if (saveBtn) saveBtn.textContent = 'Guardar persona';
  if (cancelBtn) cancelBtn.style.display = 'none';
  if (savedRecords.length > 0) {
    renderRecordsTable();
  }
  if (!silent) {
    setMessage('recordFormMessage', 'success', '');
  }
}

async function savePersonRecord() {
  setMessage('recordFormMessage', 'error', '');
  calcularOvulacion();

  const person_name = document.getElementById('personName').value.trim();
  const person_email = document.getElementById('personEmail').value.trim();
  const notes = document.getElementById('personNotes').value.trim();
  const last_period_date = document.getElementById('lastPeriodDate').value;
  const cycle_length = parseInt(document.getElementById('cycleLength').value, 10);
  const period_duration = parseInt(document.getElementById('periodDuration').value, 10);
  const luteal_phase = parseInt(document.getElementById('lutealPhase').value, 10);
  const cycle_regularity = document.getElementById('cycleRegularity').value;

  if (!person_name) {
    setMessage('recordFormMessage', 'error', 'Escribe el nombre de la persona para guardarla');
    return;
  }

  const saveBtn = document.getElementById('saveRecordBtn');
  saveBtn.disabled = true;

  try {
    const isEdit = editingRecordId !== null;
    const payload = {
      ...(isEdit ? { id: editingRecordId } : {}),
      person_name,
      person_email,
      last_period_date,
      cycle_length,
      period_duration,
      luteal_phase,
      cycle_regularity,
      notes
    };

    await apiFetch('/api/records', {
      method: isEdit ? 'PUT' : 'POST',
      body: JSON.stringify(payload)
    });

    cancelEditRecord(true);
    setMessage(
      'recordFormMessage',
      'success',
      isEdit ? 'Registro actualizado en tu cuenta' : 'Persona guardada en tu cuenta'
    );
    await loadSavedRecords();
  } catch (err) {
    setMessage('recordFormMessage', 'error', err.message);
  } finally {
    saveBtn.disabled = false;
  }
}

async function deletePersonRecord(recordId) {
  const rec = savedRecords.find((item) => Number(item.id) === Number(recordId));
  const label = rec ? rec.person_name : 'este registro';
  if (typeof window.confirm === 'function' && !window.confirm(`¿Eliminar a ${label} de la base de datos?`)) {
    return;
  }

  try {
    await apiFetch(`/api/records?id=${encodeURIComponent(recordId)}`, {
      method: 'DELETE'
    });
    if (editingRecordId === Number(recordId)) {
      cancelEditRecord(true);
    }
    setMessage('recordFormMessage', 'success', 'Registro eliminado');
    await loadSavedRecords();
  } catch (err) {
    setMessage('recordFormMessage', 'error', err.message);
  }
}

function updateCycleDisplay(val) {
  document.getElementById('cycleValue').textContent = val + ' d';
  if (document.getElementById('lastPeriodDate')?.value) {
    calcularOvulacion();
  }
}

function updatePeriodDisplay(val) {
  document.getElementById('periodValue').textContent = val + ' d';
  if (document.getElementById('lastPeriodDate')?.value) {
    calcularOvulacion();
  }
}

function updateLutealDisplay(val) {
  document.getElementById('lutealValue').textContent = val + ' d';
  if (document.getElementById('lastPeriodDate')?.value) {
    calcularOvulacion();
  }
}

function formatDate(date, options = { day: 'numeric', month: 'short' }) {
  // Espacios duros: una fecha corta nunca se parte en dos líneas
  return date.toLocaleDateString('es-ES', options).replace(/ /g, '\u00a0');
}

function formatDateFull(date) {
  return date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function formatMonthShort(date) {
  return date.toLocaleDateString('es-ES', { month: 'short' }).replace(/\./g, '');
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function parseInputDate(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function isSameLocalDay(a, b) {
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
}

function getDayPhaseMeta(dayIdx, periodDuration, ovulationDay) {
  const fertileStartDay = ovulationDay - 5;
  const overlapNote = dayIdx < periodDuration ? ' · coincide con la menstruación' : '';
  if (dayIdx === ovulationDay) {
    return {
      key: 'ovulation',
      className: 'phase-ovulation',
      dotColor: 'var(--phase-ovulation)',
      label: 'Día de ovulación',
      note: 'Máxima probabilidad de concepción' + overlapNote
    };
  }
  if (dayIdx === ovulationDay - 1 || dayIdx === ovulationDay + 1) {
    return {
      key: 'peak',
      className: 'phase-peak',
      dotColor: 'var(--phase-fertile)',
      label: 'Fertilidad máxima',
      note: (dayIdx < ovulationDay ? 'Día previo a la ovulación' : 'Último día de ventana fértil') + overlapNote
    };
  }
  if (dayIdx >= fertileStartDay && dayIdx < ovulationDay) {
    return {
      key: 'fertile',
      className: 'phase-fertile',
      dotColor: 'var(--phase-fertile)',
      label: 'Ventana fértil',
      note: 'Probabilidad alta de concepción' + overlapNote
    };
  }
  if (dayIdx < periodDuration) {
    return {
      key: 'menstruation',
      className: 'phase-menstruation',
      dotColor: 'var(--phase-period)',
      label: 'Menstruación',
      note: 'Días estimados de sangrado'
    };
  }
  if (dayIdx < fertileStartDay) {
    return {
      key: 'follicular',
      className: 'phase-follicular',
      dotColor: 'var(--phase-follicular)',
      label: 'Fase folicular',
      note: 'Baja probabilidad de embarazo'
    };
  }
  return {
    key: 'luteal',
    className: 'phase-luteal',
    dotColor: 'var(--phase-luteal)',
    label: 'Fase lútea',
    note: 'Baja probabilidad de embarazo'
  };
}

// Agrupa los días consecutivos de la misma fase; la suma siempre es cycleLength
function buildPhaseSegments(cycleLength, periodDuration, ovulationDay) {
  const segments = [];
  for (let i = 0; i < cycleLength; i++) {
    const meta = getDayPhaseMeta(i, periodDuration, ovulationDay);
    const isFertile = meta.key === 'fertile' || meta.key === 'peak';
    const className = isFertile ? 'phase-fertile' : meta.className;
    const label = isFertile ? 'Ventana fértil' : meta.label;
    const last = segments[segments.length - 1];
    if (last && last.class === className) {
      last.days += 1;
    } else {
      segments.push({ days: 1, class: className, title: label });
    }
  }
  return segments;
}

// Nunca antes de la próxima regla ni de 14 días tras la ovulación
function getTestDayInCycle(cycleLength, lutealPhase) {
  return cycleLength - lutealPhase + Math.max(14, lutealPhase);
}

function selectCycleDay(dayIdx) {
  if (!cycleDayData.length) return;
  const safeIdx = Math.max(0, Math.min(cycleDayData.length - 1, Number(dayIdx) || 0));
  selectedCycleDayIdx = safeIdx;

  for (let i = 0; i < cycleDayNodes.length; i++) {
    const node = cycleDayNodes[i];
    const active = i === safeIdx;
    if (node.classList && typeof node.classList.toggle === 'function') {
      node.classList.toggle('is-selected', active);
    }
    node.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  const info = cycleDayData[safeIdx];
  const inspector = document.getElementById('timelineScale');
  if (inspector && info) {
    const todayTag = info.isToday ? ' · Hoy' : '';
    const dateText = formatDateFull(info.date);
    const capDate = dateText.charAt(0).toUpperCase() + dateText.slice(1);
    inspector.innerHTML = `
      <div class="inspector-main">
        <span class="legend-dot" style="background-color: ${info.meta.dotColor};" aria-hidden="true"></span>
        <span class="inspector-phase">${info.meta.label}</span>
        <span class="inspector-day">Día ${safeIdx + 1} de ${cycleDayData.length}${todayTag}</span>
        <span class="inspector-date">${capDate}</span>
      </div>
      <span class="inspector-note">${info.meta.note}</span>
    `;
  }
}

function calcularOvulacion() {
  const dateInput = document.getElementById('lastPeriodDate').value;
  if (!dateInput) return;

  const lmp = parseInputDate(dateInput);
  const cycleLength = parseInt(document.getElementById('cycleLength').value, 10);
  const periodDuration = parseInt(document.getElementById('periodDuration').value, 10);
  const lutealPhase = parseInt(document.getElementById('lutealPhase').value, 10);
  const isIrregular = document.getElementById('cycleRegularity').value === 'irregular';

  const ovulationDayInCycle = cycleLength - lutealPhase;
  const ovulationDate = addDays(lmp, ovulationDayInCycle);

  const fertileStart = addDays(ovulationDate, -5);
  const fertileEnd = addDays(ovulationDate, 1);

  const peakStart = addDays(ovulationDate, -1);
  const peakEnd = ovulationDate;

  const nextPeriodDate = addDays(lmp, cycleLength);
  const cycleEndDate = addDays(lmp, cycleLength - 1);
  const testDate = addDays(lmp, getTestDayInCycle(cycleLength, lutealPhase));

  document.getElementById('emptyState').style.display = 'none';
  document.getElementById('resultsContent').style.display = 'block';

  const ovText = formatDateFull(ovulationDate);
  document.getElementById('resOvulationDate').textContent = ovText.charAt(0).toUpperCase() + ovText.slice(1);
  document.getElementById('resOvulationCycleDay').textContent =
    `Ciclo de ${cycleLength} días` + (isIrregular ? ' · aproximado por irregularidad' : '');

  const markerEl = document.getElementById('resCycleMarker');
  if (markerEl) {
    markerEl.innerHTML = `<span class="cycle-marker-dot" aria-hidden="true"></span><span>Día ${ovulationDayInCycle + 1} / ${cycleLength}</span>`;
  }

  const spanEl = document.getElementById('cycleSpanMeta');
  if (spanEl) {
    spanEl.textContent = `${formatDate(lmp)} – ${formatDate(cycleEndDate)} · ${cycleLength} días`;
  }

  document.getElementById('resFertileWindow').textContent = `${formatDate(fertileStart)} – ${formatDate(fertileEnd)}`;
  document.getElementById('resPeakFertile').textContent = `${formatDate(peakStart)} y ${formatDate(peakEnd)}`;
  document.getElementById('resNextPeriod').textContent = formatDate(nextPeriodDate, { day: 'numeric', month: 'short', year: 'numeric' });
  document.getElementById('resTestDate').textContent = `Desde ${formatDate(testDate)}`;

  renderTimeline(lmp, cycleLength, periodDuration, ovulationDayInCycle);
  renderFutureCycles(lmp, cycleLength, periodDuration, lutealPhase);
}

// En una sola columna los resultados quedan bajo el formulario: llevar hasta ellos
function scrollToResults() {
  if (!window.matchMedia('(max-width: 899px)').matches) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById('resultsContainer').scrollIntoView({
    behavior: reduceMotion ? 'auto' : 'smooth',
    block: 'start'
  });
}

function renderTimeline(lmp, cycleLength, periodDuration, ovulationDay) {
  const propBar = document.getElementById('cycleProportionalBar');
  const grid = document.getElementById('timelineBar');

  if (propBar) {
    propBar.innerHTML = '';
    buildPhaseSegments(cycleLength, periodDuration, ovulationDay).forEach((p) => {
      const seg = document.createElement('div');
      seg.className = `phase-segment ${p.class}`;
      seg.style.width = `${((p.days / cycleLength) * 100).toFixed(2)}%`;
      seg.title = `${p.title} (${p.days} ${p.days === 1 ? 'día' : 'días'})`;
      propBar.appendChild(seg);
    });
  }

  grid.innerHTML = '';
  cycleDayData = [];
  cycleDayNodes = [];
  const today = new Date();
  let prevMonth = -1;

  for (let i = 0; i < cycleLength; i++) {
    const dayDate = addDays(lmp, i);
    const meta = getDayPhaseMeta(i, periodDuration, ovulationDay);
    const isToday = isSameLocalDay(dayDate, today);
    const isMonthStart = i === 0 || dayDate.getMonth() !== prevMonth;
    prevMonth = dayDate.getMonth();

    cycleDayData.push({ date: dayDate, meta, isToday });

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cycle-day ${meta.className}`;
    btn.setAttribute('onclick', `selectCycleDay(${i})`);
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute(
      'aria-label',
      `Día ${i + 1}: ${formatDateFull(dayDate)}, ${meta.label}${isToday ? ', hoy' : ''}`
    );
    btn.title = `Día ${i + 1} · ${formatDate(dayDate)} · ${meta.label}${isToday ? ' (Hoy)' : ''}`;

    const indicator = i === ovulationDay
      ? '<span class="cycle-orbit-dot" aria-hidden="true"></span>'
      : (isToday ? '<span class="cycle-today-dot" aria-hidden="true"></span>' : '');
    const monthTag = isMonthStart
      ? `<span class="cycle-month-abbr">${formatMonthShort(dayDate)}</span>`
      : '';

    btn.innerHTML = `
      <span class="cycle-day-top">
        <span class="cycle-day-code">D${i + 1}</span>
        ${indicator}
      </span>
      <span class="cycle-day-bottom">
        <span class="cycle-date-num">${dayDate.getDate()}</span>
        ${monthTag}
      </span>
    `;

    grid.appendChild(btn);
    cycleDayNodes.push(btn);
  }

  selectCycleDay(ovulationDay);
}

function renderFutureCycles(baseLmp, cycleLength, periodDuration, lutealPhase) {
  const tbody = document.getElementById('futureCyclesBody');
  tbody.innerHTML = '';

  const listEl = document.getElementById('projectionTimelineList');
  if (listEl) {
    listEl.innerHTML = '';
  }

  const ovulationDayInCycle = cycleLength - lutealPhase;

  const nextCycleOvDate = addDays(addDays(baseLmp, cycleLength), ovulationDayInCycle);
  const previewEl = document.getElementById('nextCyclePreviewDate');
  if (previewEl) {
    previewEl.textContent = formatDate(nextCycleOvDate, { day: 'numeric', month: 'short' });
  }

  const summaryEl = document.getElementById('projectionParamsSummary');
  if (summaryEl) {
    const lmpText = formatDate(baseLmp, { day: 'numeric', month: 'short', year: 'numeric' });
    summaryEl.textContent = `Última regla: ${lmpText} · Ciclo: ${cycleLength} d · Regla: ${periodDuration} d · Fase lútea: ${lutealPhase} d`;
  }

  for (let i = 1; i <= 3; i++) {
    const cycleLmp = addDays(baseLmp, cycleLength * i);
    const cycleEnd = addDays(cycleLmp, cycleLength - 1);
    const ovDate = addDays(cycleLmp, ovulationDayInCycle);
    const fStart = addDays(ovDate, -5);
    const fEnd = addDays(ovDate, 1);
    const nextPeriod = addDays(cycleLmp, cycleLength);

    if (listEl) {
      const row = document.createElement('div');
      row.className = 'projection-row';
      const barSegments = buildPhaseSegments(cycleLength, periodDuration, ovulationDayInCycle)
        .map((seg) => {
          const pct = ((seg.days / cycleLength) * 100).toFixed(2);
          return `<div class="phase-segment ${seg.class}" style="width: ${pct}%;" title="${seg.title} (${seg.days} ${seg.days === 1 ? 'día' : 'días'})"></div>`;
        })
        .join('');

      row.innerHTML = `
        <div class="projection-row-head">
          <div class="projection-row-title">Ciclo ${i}</div>
          <div class="projection-row-range">${formatDate(cycleLmp)} – ${formatDate(cycleEnd)}</div>
        </div>
        <div class="proportional-bar" aria-hidden="true">${barSegments}</div>
        <div class="projection-row-ov">${formatDate(ovDate)}<span>Ovulación · día ${ovulationDayInCycle + 1}</span></div>
      `;
      listEl.appendChild(row);
    }

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><span class="cycle-month-label">Ciclo ${i}</span><span class="cycle-day-tag">Día ${ovulationDayInCycle + 1}</span></td>
      <td class="col-start-date">${formatDate(cycleLmp)}</td>
      <td><span class="cycle-ovulation-text">${formatDate(ovDate)}</span></td>
      <td><span class="cycle-fertile-text">${formatDate(fStart)} – ${formatDate(fEnd)}</span></td>
      <td class="align-end">${formatDate(nextPeriod)}</td>
    `;
    tbody.appendChild(tr);
  }
}

async function bootstrapApp() {
  initTheme();
  setDefaultFormValues();
  calcularOvulacion();
  setGuestUI();
  setActiveView(getViewFromHash(), { skipHash: true, scroll: false });

  if (window.location && window.location.protocol === 'file:') {
    return;
  }

  try {
    const session = await apiFetch('/api/auth/me', { method: 'GET' });
    if (session?.authenticated && session.user) {
      await setAuthenticatedUI(session.user);
    }
  } catch {
    // Mantener modo invitado si no hay sesión o backend local disponible
  }
}

if (typeof window.addEventListener === 'function') {
  window.addEventListener('hashchange', () => {
    setActiveView(getViewFromHash(), { skipHash: true, scroll: false });
  });
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    const modal = document.getElementById('authModal');
    if (modal && modal.style.display !== 'none') {
      closeAuthModal();
    }
  }
});

document.addEventListener('DOMContentLoaded', bootstrapApp);
