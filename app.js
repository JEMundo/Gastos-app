const STORAGE_KEY = "mis_finanzas_es_v2";

const ACCOUNTS = ["ahorro", "agricola", "cuscatlan", "deudas"];

const BALANCE_MODES = {
  total: {
    label: "BALANCE TOTAL",
    getHint: () => "Incluye ahorro, tarjetas, lo que te deben y lo que debes",
  },
  "without-receivables": {
    label: "BALANCE REAL (SIN POR COBRAR)",
    getHint: (stats) =>
      `Excluye ${formatCurrency(stats.meDeben)} que te deben · Sí descuenta lo que debes`,
  },
  "accounts-only": {
    label: "SOLO AHORRO Y TARJETAS",
    getHint: () => "Suma únicamente cuenta de ahorro y tarjetas de crédito",
  },
};

let state = loadState();
let activeMobileFilter = "all";

// Referencias del DOM
const balanceLabelEl = document.getElementById("balance-label");
const balanceTotalEl = document.getElementById("balance-total");
const balanceHintEl = document.getElementById("balance-hint");
const modeButtons = document.querySelectorAll(".mode-btn");
const mobileTabButtons = document.querySelectorAll(".tab-btn");
const cardElements = document.querySelectorAll(".finance-card");
const forms = document.querySelectorAll(".card-form");

init();

function init() {
  // Eventos de los 4 formularios
  forms.forEach((form) => {
    form.addEventListener("submit", handleAddMovement);
  });

  // Selector de tipo de balance
  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.balanceMode = btn.dataset.mode;
      saveState();
      render();
    });
  });

  // Pestañas rápidas para celular
  mobileTabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeMobileFilter = btn.dataset.filter;
      mobileTabButtons.forEach((b) =>
        b.classList.toggle("active", b.dataset.filter === activeMobileFilter)
      );
      applyMobileFilter();
    });
  });

  render();
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { balanceMode: "total", movements: [] };
    const parsed = JSON.parse(raw);
    return {
      balanceMode: parsed.balanceMode || "total",
      movements: Array.isArray(parsed.movements) ? parsed.movements : [],
    };
  } catch {
    return { balanceMode: "total", movements: [] };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function cleanZero(value) {
  return Math.abs(value) < 0.005 ? 0 : value;
}

function formatCurrency(value, showPlus = false) {
  const num = cleanZero(value);
  const abs = Math.abs(num).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (num < 0) return `-$${abs}`;
  if (num > 0 && showPlus) return `+$${abs}`;
  return `$${abs}`;
}

function formatShortDate(isoDate) {
  const date = new Date(isoDate);
  return date.toLocaleDateString("es-SV", {
    day: "numeric",
    month: "short",
  });
}

function handleAddMovement(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const account = form.dataset.account;
  const description = form.elements.description.value.trim();
  const rawAmount = parseFloat(form.elements.amount.value);
  const sign = Number(form.elements.sign.value);

  if (!description || isNaN(rawAmount) || rawAmount <= 0) return;

  const movement = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    account,
    description,
    amount: rawAmount * sign,
    createdAt: new Date().toISOString(),
  };

  state.movements.unshift(movement);
  saveState();
  render();

  form.elements.description.value = "";
  form.elements.amount.value = "";
  form.elements.description.focus();
}

function deleteMovement(id) {
  if (!confirm("¿Eliminar este movimiento?")) return;
  state.movements = state.movements.filter((m) => m.id !== id);
  saveState();
  render();
}

function computeStats() {
  const totals = {
    ahorro: 0,
    agricola: 0,
    cuscatlan: 0,
    deudas: 0,
    meDeben: 0,
    yoDebo: 0,
  };

  state.movements.forEach((m) => {
    if (totals[m.account] !== undefined) {
      totals[m.account] += m.amount;
    }
    if (m.account === "deudas") {
      if (m.amount > 0) totals.meDeben += m.amount;
      if (m.amount < 0) totals.yoDebo += m.amount;
    }
  });

  // Limpiar errores de punto flotante
  Object.keys(totals).forEach((k) => {
    totals[k] = cleanZero(totals[k]);
  });

  return totals;
}

function getMovementTag(account, amount) {
  if (account === "ahorro") return amount >= 0 ? "Ingreso" : "Retiro";
  if (account === "deudas") return amount >= 0 ? "Me deben" : "Yo debo";
  return amount >= 0 ? "Abono" : "Compra";
}

function applyMobileFilter() {
  cardElements.forEach((card) => {
    const show =
      activeMobileFilter === "all" || card.dataset.card === activeMobileFilter;
    card.classList.toggle("hidden", !show);
  });
}

function render() {
  const stats = computeStats();

  // 1. Calcular balance según el modo seleccionado
  let selectedBalance = 0;
  if (state.balanceMode === "total") {
    selectedBalance =
      stats.ahorro + stats.agricola + stats.cuscatlan + stats.deudas;
  } else if (state.balanceMode === "without-receivables") {
    selectedBalance =
      stats.ahorro + stats.agricola + stats.cuscatlan + stats.yoDebo;
  } else {
    selectedBalance = stats.ahorro + stats.agricola + stats.cuscatlan;
  }

  selectedBalance = cleanZero(selectedBalance);

  const modeConfig = BALANCE_MODES[state.balanceMode] || BALANCE_MODES.total;
  balanceLabelEl.textContent = modeConfig.label;
  balanceTotalEl.textContent = formatCurrency(selectedBalance);
  balanceTotalEl.classList.toggle("is-negative", selectedBalance < 0);
  balanceTotalEl.classList.toggle("is-positive", selectedBalance > 0);
  balanceHintEl.textContent = modeConfig.getHint(stats);

  modeButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === state.balanceMode);
  });

  // 2. Actualizar métricas de cada bloque
  document.getElementById("bal-ahorro").textContent = formatCurrency(stats.ahorro);

  const agricolaEl = document.getElementById("bal-agricola");
  agricolaEl.textContent = formatCurrency(stats.agricola);
  agricolaEl.classList.toggle("has-debt", stats.agricola < 0);

  const cuscatlanEl = document.getElementById("bal-cuscatlan");
  cuscatlanEl.textContent = formatCurrency(stats.cuscatlan);
  cuscatlanEl.classList.toggle("has-debt", stats.cuscatlan < 0);

  const deudasEl = document.getElementById("bal-deudas");
  deudasEl.textContent = formatCurrency(stats.deudas);
  deudasEl.classList.toggle("is-negative", stats.deudas < 0);

  document.getElementById("total-me-deben").textContent = formatCurrency(
    stats.meDeben,
    stats.meDeben > 0
  );
  document.getElementById("total-yo-debo").textContent = formatCurrency(stats.yoDebo);

  // 3. Dibujar listas de movimientos por bloque
  ACCOUNTS.forEach((account) => {
    const listEl = document.getElementById(`list-${account}`);
    const emptyEl = document.getElementById(`empty-${account}`);
    const items = state.movements.filter((m) => m.account === account);

    listEl.innerHTML = "";

    if (items.length === 0) {
      emptyEl.classList.remove("hidden");
      return;
    }

    emptyEl.classList.add("hidden");

    items.forEach((item) => {
      const li = document.createElement("li");
      li.className = "movement-item";

      const info = document.createElement("div");
      info.className = "movement-info";

      const desc = document.createElement("span");
      desc.className = "movement-desc";
      desc.textContent = item.description;

      const meta = document.createElement("span");
      meta.className = "movement-meta";
      meta.textContent = `${getMovementTag(account, item.amount)} · ${formatShortDate(item.createdAt)}`;

      info.append(desc, meta);

      const right = document.createElement("div");
      right.className = "movement-right";

      const amountSpan = document.createElement("span");
      amountSpan.className = `movement-amount ${item.amount >= 0 ? "pos" : "neg"}`;
      amountSpan.textContent = formatCurrency(item.amount, true);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-delete";
      delBtn.title = "Eliminar movimiento";
      delBtn.textContent = "✕";
      delBtn.addEventListener("click", () => deleteMovement(item.id));

      right.append(amountSpan, delBtn);
      li.append(info, right);
      listEl.appendChild(li);
    });
  });

  applyMobileFilter();
}