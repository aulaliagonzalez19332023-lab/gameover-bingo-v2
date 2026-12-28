'use strict';

(() => {
  const COLUMN_LETTERS = ['B', 'I', 'N', 'G', 'O'];
  const STATUS_LABELS = { available: 'Disponible', reserved: 'Reservada', sold: 'Vendida' };
  const NOTICE_TIMEOUT_MS = 9000;

  const state = {
    boards: [],
    counts: { available: 0, reserved: 0, sold: 0, total: 0 },
    pricePerBoard: null,
    currency: 'USD',
    round: null,
    filter: 'all',
    selected: new Set(),
    lastReservation: null,
    loading: false,
  };

  // El PIN vive solo en memoria: se pierde al recargar la página.
  let adminPin = null;
  let noticeTimer = null;

  const els = {
    headerPrice: document.getElementById('header-price'),
    headerRound: document.getElementById('header-round'),
    boards: document.getElementById('boards'),
    emptyState: document.getElementById('empty-state'),
    notice: document.getElementById('notice'),
    filters: document.getElementById('filters'),
    refresh: document.getElementById('refresh'),
    summaryCaption: document.getElementById('summary-caption'),
    summaryCount: document.getElementById('summary-count'),
    summaryUnit: document.getElementById('summary-unit'),
    summaryTotal: document.getElementById('summary-total'),
    clearSelection: document.getElementById('clear-selection'),
    copySummary: document.getElementById('copy-summary'),
    shareWhatsapp: document.getElementById('share-whatsapp'),
    reserve: document.getElementById('reserve'),
    openAdmin: document.getElementById('open-admin'),
    adminDialog: document.getElementById('admin-dialog'),
    adminClose: document.getElementById('admin-close'),
    adminLogin: document.getElementById('admin-login'),
    adminPanel: document.getElementById('admin-panel'),
    adminPinInput: document.getElementById('admin-pin'),
    adminEnter: document.getElementById('admin-enter'),
    adminCurrentPrice: document.getElementById('admin-current-price'),
    adminCurrency: document.getElementById('admin-currency'),
    adminMessage: document.getElementById('admin-message'),
    priceForm: document.getElementById('price-form'),
    priceInput: document.getElementById('price-input'),
    statusForm: document.getElementById('status-form'),
    statusIds: document.getElementById('status-ids'),
    statusValue: document.getElementById('status-value'),
    resetRound: document.getElementById('reset-round'),
  };

  class ApiError extends Error {
    constructor(message, status, payload) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.payload = payload || {};
    }
  }

  // ---------------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------------
  async function api(path, { method = 'GET', body, pin } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (pin) headers['X-Admin-PIN'] = pin;

    let response;
    try {
      response = await fetch(path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (error) {
      throw new ApiError('No se pudo conectar con el servidor.', 0, {});
    }

    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }

    if (!response.ok) {
      const details = data && data.error ? data.error : {};
      throw new ApiError(details.message || `Error ${response.status}`, response.status, details);
    }
    return data;
  }

  function formatMoney(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: state.currency || 'USD',
      }).format(value);
    } catch (error) {
      return `$${value.toFixed(2)}`;
    }
  }

  function parseIdsText(text) {
    return String(text || '')
      .split(/[\s,;]+/)
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean);
  }

  function showNotice(message, type) {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    els.notice.textContent = message;
    els.notice.className = `notice notice--${type}`;
    els.notice.hidden = false;
    if (type !== 'error') {
      noticeTimer = setTimeout(() => {
        els.notice.hidden = true;
      }, NOTICE_TIMEOUT_MS);
    }
  }

  function hideNotice() {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    els.notice.hidden = true;
  }

  function showAdminMessage(message, type) {
    els.adminMessage.textContent = message;
    els.adminMessage.className = `notice notice--${type}`;
    els.adminMessage.hidden = false;
  }

  function hideAdminMessage() {
    els.adminMessage.hidden = true;
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (error) {
        // Continúa con el método alternativo.
      }
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.className = 'sr-only';
    document.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch (error) {
      copied = false;
    }
    textarea.remove();
    return copied;
  }

  // ---------------------------------------------------------------------------
  // Resumen y WhatsApp
  // ---------------------------------------------------------------------------
  function activeSummary() {
    if (state.selected.size > 0) {
      const ids = [...state.selected].sort();
      const unitPrice = typeof state.pricePerBoard === 'number' ? state.pricePerBoard : 0;
      return {
        kind: 'selection',
        ids,
        quantity: ids.length,
        unitPrice,
        total: (Math.round(unitPrice * 100) * ids.length) / 100,
        currency: state.currency,
        round: state.round,
      };
    }
    if (state.lastReservation) {
      const reservation = state.lastReservation;
      return {
        kind: 'reservation',
        ids: reservation.selectedIds,
        quantity: reservation.quantity,
        unitPrice: reservation.unitPrice,
        total: reservation.total,
        currency: reservation.currency,
        round: reservation.round,
      };
    }
    return null;
  }

  function buildShareText(summary) {
    const title = summary.kind === 'reservation' ? 'Reserva de tablas' : 'Selección de tablas';
    return [
      `*GameOver Bingo* - ${title}`,
      `Tablas (${summary.quantity}): ${summary.ids.join(', ')}`,
      `Precio unitario: ${formatMoney(summary.unitPrice)}`,
      `Total: ${formatMoney(summary.total)}`,
      `Ronda: ${summary.round ?? '-'}`,
    ].join('\n');
  }

  function updateSummary() {
    const summary = activeSummary();
    const unitPrice = summary ? summary.unitPrice : state.pricePerBoard;

    els.summaryCaption.textContent =
      summary && summary.kind === 'reservation' ? 'Reservadas' : 'Tablas elegidas';
    els.summaryCount.textContent = String(summary ? summary.quantity : 0);
    els.summaryUnit.textContent = formatMoney(unitPrice);
    els.summaryTotal.textContent = formatMoney(summary ? summary.total : 0);

    const hasSummary = Boolean(summary);
    els.reserve.disabled = state.loading || state.selected.size === 0;
    els.copySummary.disabled = !hasSummary;
    els.clearSelection.disabled = !hasSummary;

    if (hasSummary) {
      els.shareWhatsapp.href = `https://wa.me/?text=${encodeURIComponent(buildShareText(summary))}`;
      els.shareWhatsapp.classList.remove('is-disabled');
      els.shareWhatsapp.setAttribute('aria-disabled', 'false');
    } else {
      els.shareWhatsapp.removeAttribute('href');
      els.shareWhatsapp.classList.add('is-disabled');
      els.shareWhatsapp.setAttribute('aria-disabled', 'true');
    }
  }

  // ---------------------------------------------------------------------------
  // Render de tablas
  // ---------------------------------------------------------------------------
  function renderHeader() {
    els.headerPrice.textContent = formatMoney(state.pricePerBoard);
    els.headerRound.textContent = state.round === null ? '—' : `#${state.round}`;
  }

  function renderFilters() {
    const buttons = els.filters.querySelectorAll('button[data-filter]');
    buttons.forEach((button) => {
      const filter = button.dataset.filter;
      const active = filter === state.filter;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      const counter = button.querySelector('[data-count]');
      if (counter) {
        const value = filter === 'all' ? state.counts.total : state.counts[filter];
        counter.textContent = String(value ?? 0);
      }
    });
  }

  function createBoardCard(board) {
    const card = document.createElement('article');
    card.className = `board-card board-card--${board.status}`;
    card.dataset.boardId = board.id;
    const available = board.status === 'available';
    if (state.selected.has(board.id)) card.classList.add('is-selected');

    const head = document.createElement('div');
    head.className = 'board-card__head';

    const label = document.createElement('label');
    label.className = 'board-card__check';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.dataset.boardId = board.id;
    checkbox.checked = state.selected.has(board.id);
    checkbox.disabled = !available;
    checkbox.setAttribute('aria-label', `Seleccionar tabla ${board.id}`);

    const idSpan = document.createElement('span');
    idSpan.className = 'board-card__id';
    idSpan.textContent = board.id;

    label.append(checkbox, idSpan);

    const badge = document.createElement('span');
    badge.className = `badge badge--${board.status}`;
    badge.textContent = STATUS_LABELS[board.status] || board.status;

    head.append(label, badge);

    const grid = document.createElement('div');
    grid.className = 'board-grid';
    COLUMN_LETTERS.forEach((letter) => {
      const letterCell = document.createElement('span');
      letterCell.className = 'board-grid__letter';
      letterCell.textContent = letter;
      grid.appendChild(letterCell);
    });
    board.numbers.forEach((row) => {
      row.forEach((cell) => {
        const cellEl = document.createElement('span');
        cellEl.className = 'board-grid__cell';
        if (cell === null) {
          cellEl.textContent = '★';
          cellEl.classList.add('board-grid__cell--free');
          cellEl.title = 'Centro libre';
          cellEl.setAttribute('aria-label', 'Centro libre');
        } else {
          cellEl.textContent = String(cell);
        }
        grid.appendChild(cellEl);
      });
    });

    card.append(head, grid);
    return card;
  }

  function renderBoards() {
    const boards =
      state.filter === 'all'
        ? state.boards
        : state.boards.filter((board) => board.status === state.filter);

    els.boards.textContent = '';
    const fragment = document.createDocumentFragment();
    boards.forEach((board) => fragment.appendChild(createBoardCard(board)));
    els.boards.appendChild(fragment);

    els.boards.hidden = boards.length === 0;
    els.emptyState.hidden = boards.length > 0;
  }

  function updateCardSelection(id) {
    const card = els.boards.querySelector(`.board-card[data-board-id="${id}"]`);
    if (!card) return;
    const selected = state.selected.has(id);
    card.classList.toggle('is-selected', selected);
    const checkbox = card.querySelector('input[type="checkbox"]');
    if (checkbox) checkbox.checked = selected;
  }

  function toggleBoard(id, forcedChecked) {
    const board = state.boards.find((item) => item.id === id);
    if (!board || board.status !== 'available') return;

    const shouldSelect = typeof forcedChecked === 'boolean' ? forcedChecked : !state.selected.has(id);
    if (shouldSelect) {
      state.selected.add(id);
      state.lastReservation = null;
    } else {
      state.selected.delete(id);
    }
    updateCardSelection(id);
    updateSummary();
  }

  function pruneSelection() {
    const available = new Set(
      state.boards.filter((board) => board.status === 'available').map((board) => board.id)
    );
    for (const id of [...state.selected]) {
      if (!available.has(id)) state.selected.delete(id);
    }
  }

  // ---------------------------------------------------------------------------
  // Carga de datos
  // ---------------------------------------------------------------------------
  async function loadBoards() {
    state.loading = true;
    els.boards.setAttribute('aria-busy', 'true');
    try {
      const data = await api('/api/boards');
      state.boards = data.boards;
      state.counts = data.counts;
      state.pricePerBoard = data.pricePerBoard;
      state.currency = data.currency;
      state.round = data.round;

      pruneSelection();
      renderHeader();
      renderFilters();
      renderBoards();
      syncAdminPrice();
    } catch (error) {
      showNotice(error.message || 'No se pudieron cargar las tablas.', 'error');
    } finally {
      state.loading = false;
      els.boards.setAttribute('aria-busy', 'false');
      updateSummary();
    }
  }

  // ---------------------------------------------------------------------------
  // Reserva
  // ---------------------------------------------------------------------------
  async function reserveSelection() {
    const ids = [...state.selected].sort();
    if (ids.length === 0 || state.loading) return;

    state.loading = true;
    els.reserve.disabled = true;
    const reserveLabels = [...els.reserve.querySelectorAll('.label-long, .label-short')];
    const originalLabels = reserveLabels.map((label) => label.textContent);
    reserveLabels.forEach((label) => {
      label.textContent = 'Reservando…';
    });

    try {
      const result = await api('/api/boards/select', {
        method: 'POST',
        body: { boardIds: ids },
      });
      state.lastReservation = result;
      state.selected.clear();
      showNotice(
        `Reserva confirmada: ${result.quantity} ${result.quantity === 1 ? 'tabla' : 'tablas'} por ${formatMoney(result.total)} (ronda ${result.round}).`,
        'success'
      );
      await loadBoards();
    } catch (error) {
      if (error.status === 409 && error.payload && Array.isArray(error.payload.conflicts)) {
        const occupied = error.payload.conflicts
          .map((item) => `${item.id} (${STATUS_LABELS[item.status] || item.status})`)
          .join(', ');
        showNotice(
          `Conflicto: las tablas ${occupied} ya estaban ocupadas. No se reservó ninguna. Actualizando la lista...`,
          'error'
        );
        await loadBoards();
      } else {
        showNotice(error.message || 'No se pudo completar la reserva.', 'error');
      }
    } finally {
      state.loading = false;
      reserveLabels.forEach((label, index) => {
        label.textContent = originalLabels[index];
      });
      updateSummary();
    }
  }

  // ---------------------------------------------------------------------------
  // Administración
  // ---------------------------------------------------------------------------
  function syncAdminPrice() {
    els.adminCurrentPrice.textContent = formatMoney(state.pricePerBoard);
    els.adminCurrency.textContent = state.currency || 'USD';
    if (
      adminPin &&
      state.pricePerBoard !== null &&
      document.activeElement !== els.priceInput
    ) {
      els.priceInput.value = String(state.pricePerBoard);
    }
  }

  function showAdminLogin() {
    els.adminLogin.hidden = false;
    els.adminPanel.hidden = true;
  }

  function showAdminPanel() {
    els.adminLogin.hidden = true;
    els.adminPanel.hidden = false;
    syncAdminPrice();
    if (state.pricePerBoard !== null) {
      els.priceInput.value = String(state.pricePerBoard);
    }
  }

  function openAdmin() {
    hideAdminMessage();
    if (adminPin) {
      showAdminPanel();
    } else {
      showAdminLogin();
    }
    if (typeof els.adminDialog.showModal === 'function') {
      els.adminDialog.showModal();
    } else {
      els.adminDialog.setAttribute('open', '');
    }
    if (adminPin) {
      els.priceInput.focus();
    } else {
      els.adminPinInput.focus();
    }
  }

  function closeAdmin() {
    if (typeof els.adminDialog.close === 'function') {
      els.adminDialog.close();
    } else {
      els.adminDialog.removeAttribute('open');
    }
  }

  function handleAdminError(error, fallbackMessage) {
    if (error.status === 401) {
      adminPin = null;
      showAdminLogin();
      showAdminMessage('El PIN no es válido o cambió. Ingresa el PIN de nuevo.', 'error');
      return;
    }
    let message = error.message || fallbackMessage;
    if (
      error.payload &&
      Array.isArray(error.payload.unknownIds) &&
      error.payload.unknownIds.length > 0
    ) {
      message += ` No existen: ${error.payload.unknownIds.join(', ')}.`;
    }
    showAdminMessage(message, 'error');
  }

  async function enterAdmin() {
    const pin = els.adminPinInput.value.trim();
    if (!pin) {
      showAdminMessage('Escribe el PIN de administración.', 'error');
      return;
    }
    els.adminEnter.disabled = true;
    try {
      const result = await api('/api/admin/verify', { pin });
      adminPin = pin;
      els.adminPinInput.value = '';
      showAdminPanel();
      showAdminMessage(
        `PIN verificado. Precio actual guardado en el servidor: ${formatMoney(result.pricePerBoard)}.`,
        'success'
      );
    } catch (error) {
      adminPin = null;
      showAdminLogin();
      showAdminMessage(
        error.status === 401 ? 'PIN incorrecto.' : error.message || 'No se pudo verificar el PIN.',
        'error'
      );
      els.adminPinInput.select();
    } finally {
      els.adminEnter.disabled = false;
    }
  }

  async function savePrice(event) {
    event.preventDefault();
    if (!adminPin) return;
    const raw = els.priceInput.value.trim();
    if (raw === '') {
      showAdminMessage('Escribe un precio válido.', 'error');
      return;
    }
    try {
      const result = await api('/api/admin/price', {
        method: 'PUT',
        body: { pricePerBoard: Number(raw) },
        pin: adminPin,
      });
      showAdminMessage(
        `Precio guardado y persistido: ${formatMoney(result.pricePerBoard)} por tabla. Recarga la página: el precio seguirá ahí.`,
        'success'
      );
      await loadBoards();
    } catch (error) {
      handleAdminError(error, 'No se pudo guardar el precio.');
    }
  }

  async function saveStatus(event) {
    event.preventDefault();
    if (!adminPin) return;
    const boardIds = parseIdsText(els.statusIds.value);
    if (boardIds.length === 0) {
      showAdminMessage('Escribe al menos un ID (por ejemplo 003, 007).', 'error');
      return;
    }
    const status = els.statusValue.value;
    try {
      const result = await api('/api/admin/boards/status', {
        method: 'POST',
        body: { boardIds, status },
        pin: adminPin,
      });
      const ids = result.updated.map((item) => item.id).join(', ');
      showAdminMessage(`Estado actualizado a "${STATUS_LABELS[status] || status}" para: ${ids}.`, 'success');
      els.statusIds.value = '';
      await loadBoards();
    } catch (error) {
      handleAdminError(error, 'No se pudo cambiar el estado.');
    }
  }

  async function resetRound() {
    if (!adminPin) return;
    const confirmed = window.confirm(
      '¿Reiniciar ronda? Todas las tablas volverán a estar disponibles. El precio se conserva.'
    );
    if (!confirmed) return;
    try {
      const result = await api('/api/admin/boards/status', {
        method: 'POST',
        body: { action: 'reset' },
        pin: adminPin,
      });
      state.lastReservation = null;
      showAdminMessage(
        `Ronda ${result.round} iniciada. Todas las tablas están disponibles otra vez. El precio se conserva: ${formatMoney(result.pricePerBoard)}.`,
        'success'
      );
      await loadBoards();
    } catch (error) {
      handleAdminError(error, 'No se pudo reiniciar la ronda.');
    }
  }

  // ---------------------------------------------------------------------------
  // Eventos
  // ---------------------------------------------------------------------------
  els.filters.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-filter]');
    if (!button) return;
    state.filter = button.dataset.filter;
    renderFilters();
    renderBoards();
  });

  els.boards.addEventListener('click', (event) => {
    const card = event.target.closest('.board-card');
    if (!card) return;
    if (event.target.closest('input, button, a, label, select')) return;
    toggleBoard(card.dataset.boardId);
  });

  els.boards.addEventListener('change', (event) => {
    const input = event.target.closest('input[type="checkbox"][data-board-id]');
    if (!input) return;
    toggleBoard(input.dataset.boardId, input.checked);
  });

  els.refresh.addEventListener('click', async () => {
    await loadBoards();
    if (!els.notice.hidden) return;
    showNotice('Tablas actualizadas.', 'info');
  });

  els.reserve.addEventListener('click', reserveSelection);

  els.clearSelection.addEventListener('click', () => {
    state.selected.clear();
    state.lastReservation = null;
    renderBoards();
    updateSummary();
  });

  els.copySummary.addEventListener('click', async () => {
    const summary = activeSummary();
    if (!summary) return;
    const copied = await copyText(buildShareText(summary));
    if (copied) {
      showNotice('Resumen copiado. Pégalo directamente en WhatsApp.', 'success');
    } else {
      showNotice('No se pudo copiar automáticamente. Copia los datos del resumen manualmente.', 'error');
    }
  });

  els.openAdmin.addEventListener('click', openAdmin);
  els.adminClose.addEventListener('click', closeAdmin);
  els.adminEnter.addEventListener('click', enterAdmin);
  els.adminPinInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      enterAdmin();
    }
  });
  els.priceForm.addEventListener('submit', savePrice);
  els.statusForm.addEventListener('submit', saveStatus);
  els.resetRound.addEventListener('click', resetRound);

  // ---------------------------------------------------------------------------
  // Inicio
  // ---------------------------------------------------------------------------
  updateSummary();
  loadBoards();
})();
