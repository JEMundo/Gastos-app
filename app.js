// ============== CONFIGURACIÓN DE SUPABASE ==============
// Solo reemplaza la línea 4 con tu Publishable key (o anon public key) desde Project Settings > API Keys
const SUPABASE_URL = "https://msngvspesxnavzekkehn.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_KhKXrRnChWSduetgBAqFGg_6B5ScVke";
// =======================================================

const MODE_STORAGE_KEY = "mis_finanzas_balance_mode";
const ACCOUNTS = ["ahorro", "agricola", "cuscatlan", "deudas"];
const CARD_LABELS = {
  agricola: "Tarjeta Agrícola",
  cuscatlan: "Tarjeta Cuscatlán",
};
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

let supabaseClient = null;
let currentUser = null;
let activeMobileFilter = "all";

let state = {
  balanceMode: localStorage.getItem(MODE_STORAGE_KEY) || "total",
  movements: [],
};

// Referencias del DOM
const loadingScreen = document.getElementById("loading-screen");
const authScreen = document.getElementById("auth-screen");
const appShell = document.getElementById("app-shell");

const loginForm = document.getElementById("login-form");
const loginEmail = document.getElementById("login-email");
const loginPassword = document.getElementById("login-password");
const loginError = document.getElementById("login-error");
const loginBtn = document.getElementById("login-btn");

const statusPill = document.getElementById("status-pill");
const statusText = document.getElementById("status-text");
const refreshBtn = document.getElementById("refresh-btn");
const logoutBtn = document.getElementById("logout-btn");

const balanceLabelEl = document.getElementById("balance-label");
const balanceTotalEl = document.getElementById("balance-total");
const balanceHintEl = document.getElementById("balance-hint");
const modeButtons = document.querySelectorAll(".mode-btn");
const mobileTabButtons = document.querySelectorAll(".tab-btn");
const cardElements = document.querySelectorAll(".finance-card");
const forms = document.querySelectorAll(".card-form");

init();

async function init() {
  bindUIEvents();

  if (
    !SUPABASE_URL.startsWith("https://") ||
    SUPABASE_ANON_KEY.includes("PEGA_AQUI")
  ) {
    showAuthScreen(
      "Falta pegar tu Publishable / anon key de Supabase en la línea 4 de app.js."
    );
    return;
  }

  // Crea la conexión con tu proyecto en Supabase
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  // Revisa si ya existe una sesión guardada en este dispositivo
  const {
    data: { session },
    error,
  } = await supabaseClient.auth.getSession();

  if (error) {
    showAuthScreen("No se pudo verificar la sesión. Intenta recargar.");
    return;
  }

  if (session?.user) {
    await enterApp(session.user);
  } else {
    showAuthScreen();
  }

  // Escucha automáticamente cuando inicias o cierras sesión
  supabaseClient.auth.onAuthStateChange(async (_event, newSession) => {
    if (newSession?.user) {
      if (!currentUser || currentUser.id !== newSession.user.id) {
        await enterApp(newSession.user);
      }
    } else {
      currentUser = null;
      state.movements = [];
      showAuthScreen();
    }
  });
}

function bindUIEvents() {
  loginForm.addEventListener("submit", handleLogin);

  logoutBtn.addEventListener("click", async () => {
    if (!supabaseClient) return;
    await supabaseClient.auth.signOut();
  });

  refreshBtn.addEventListener("click", () => {
    fetchMovements();
  });

 forms.forEach((form) => {
    form.addEventListener("submit", handleAddMovement);

    const savingsToggle = form.querySelector(".savings-toggle");
    if (savingsToggle) {
      const signSelect = form.elements.sign;
      const updateToggleVisibility = () => {
        const isAbono = Number(signSelect.value) === 1;
        savingsToggle.classList.toggle("hidden", !isAbono);
      };
      signSelect.addEventListener("change", updateToggleVisibility);
      updateToggleVisibility();
    }
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.balanceMode = btn.dataset.mode;
      localStorage.setItem(MODE_STORAGE_KEY, state.balanceMode);
      render();
    });
  });

  mobileTabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeMobileFilter = btn.dataset.filter;
      mobileTabButtons.forEach((b) =>
        b.classList.toggle("active", b.dataset.filter === activeMobileFilter)
      );
      applyMobileFilter();
    });
  });
}

function showAuthScreen(errorMessage = "") {
  loadingScreen.classList.add("hidden");
  appShell.classList.add("hidden");
  authScreen.classList.remove("hidden");

  if (errorMessage) {
    loginError.textContent = errorMessage;
    loginError.classList.remove("hidden");
  } else {
    loginError.classList.add("hidden");
  }
}

async function enterApp(user) {
  currentUser = user;
  loadingScreen.classList.add("hidden");
  authScreen.classList.add("hidden");
  appShell.classList.remove("hidden");
  await fetchMovements();
}

async function handleLogin(event) {
  event.preventDefault();
  if (!supabaseClient) return;

  loginError.classList.add("hidden");
  loginBtn.disabled = true;
  loginBtn.textContent = "Ingresando...";

  const { error } = await supabaseClient.auth.signInWithPassword({
    email: loginEmail.value.trim(),
    password: loginPassword.value,
  });

  loginBtn.disabled = false;
  loginBtn.textContent = "Iniciar sesión";

  if (error) {
    loginError.textContent = "Correo o contraseña incorrectos.";
    loginError.classList.remove("hidden");
    return;
  }

  loginPassword.value = "";
}

function setSyncStatus(type, text) {
  statusPill.classList.remove("is-syncing", "is-error");
  if (type === "syncing") statusPill.classList.add("is-syncing");
  if (type === "error") statusPill.classList.add("is-error");
  statusText.textContent = text;
}

// ============== OPERACIONES CON SUPABASE ==============

async function fetchMovements() {
  if (!supabaseClient || !currentUser) return;

  setSyncStatus("syncing", "Sincronizando...");

  const { data, error } = await supabaseClient
    .from("movements")
    .select("id, account, description, amount, created_at")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error cargando movimientos:", error);
    setSyncStatus("error", "Error de red");
    return;
  }

  state.movements = (data || []).map((row) => ({
    id: row.id,
    account: row.account,
    description: row.description,
    amount: Number(row.amount),
    createdAt: row.created_at,
  }));

  setSyncStatus("ok", "Conectado");
  render();
}

async function handleAddMovement(event) {
  event.preventDefault();
  if (!supabaseClient || !currentUser) return;

  const form = event.currentTarget;
  const submitBtn = form.querySelector('button[type="submit"]');
  const account = form.dataset.account;
  const description = form.elements.description.value.trim();
  const rawAmount = parseFloat(form.elements.amount.value);
  const sign = Number(form.elements.sign.value);

  if (!description || isNaN(rawAmount) || rawAmount <= 0) return;

  submitBtn.disabled = true;
  submitBtn.textContent = "Guardando...";
  setSyncStatus("syncing", "Guardando...");

const deductFromSavings =
    sign === 1 &&
    Boolean(form.elements.fromSavings?.checked) &&
    Boolean(CARD_LABELS[account]);

  const rowsToInsert = [
    {
      user_id: currentUser.id,
      account,
      description,
      amount: Number((rawAmount * sign).toFixed(2)),
    },
  ];

  if (deductFromSavings) {
    rowsToInsert.push({
      user_id: currentUser.id,
      account: "ahorro",
      description: `Pago ${CARD_LABELS[account]}: ${description}`,
      amount: Number((-rawAmount).toFixed(2)),
    });
  }

  const { data, error } = await supabaseClient
    .from("movements")
    .insert(rowsToInsert)
    .select("id, account, description, amount, created_at");

  submitBtn.disabled = false;
  submitBtn.textContent = "Agregar";

  if (error) {
    console.error("Error guardando movimiento:", error);
    setSyncStatus("error", "No se guardó");
    alert("Error al guardar en Supabase. Revisa tu conexión e intenta de nuevo.");
    return;
  }

  const insertedRows = (data || []).map((row) => ({
    id: row.id,
    account: row.account,
    description: row.description,
    amount: Number(row.amount),
    createdAt: row.created_at,
  }));

  state.movements.unshift(...insertedRows);

  setSyncStatus("ok", "Conectado");
  render();

  form.elements.description.value = "";
  form.elements.amount.value = "";
  form.elements.description.focus();
}

async function deleteMovement(id) {
  if (!supabaseClient || !currentUser) return;
  if (!confirm("¿Eliminar este movimiento?")) return;

  setSyncStatus("syncing", "Eliminando...");

  const { error } = await supabaseClient
    .from("movements")
    .delete()
    .eq("id", id);

  if (error) {
    console.error("Error eliminando movimiento:", error);
    setSyncStatus("error", "Error al borrar");
    alert("No se pudo eliminar el movimiento.");
    return;
  }

  state.movements = state.movements.filter((m) => m.id !== id);
  setSyncStatus("ok", "Conectado");
  render();
}

// ============== CÁLCULOS Y RENDERIZADO ==============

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

  // 1. Balance según el modo seleccionado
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

  // 2. Totales por bloque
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

  // 3. Listas de movimientos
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
// Registrar Service Worker para habilitar instalación PWA
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("No se pudo registrar el Service Worker:", err);
    });
  });
}