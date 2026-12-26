// ============== CONFIGURACIÓN DE SUPABASE ==============
const SUPABASE_URL = "https://msngvspesxnavzekkehn.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_KhKXrRnChWSduetgBAqFGg_6B5ScVke";
// =======================================================

const MODE_STORAGE_KEY = "mis_finanzas_balance_mode";
const ACCOUNTS = ["ahorro", "agricola", "cuscatlan", "deudas"];
const VIATICO_PREFIX = "[Viático] ";

const CARD_LABELS = {
  agricola: "Tarjeta Agrícola",
  cuscatlan: "Tarjeta Cuscatlán",
};

const SOURCE_LABELS = {
  ahorro: "Cuenta de Ahorro",
  agricola: "Tarjeta Agrícola",
  cuscatlan: "Tarjeta Cuscatlán",
};

const EXPENSE_CATEGORIES = [
  { value: "comida", label: "Comida y Súper" },
  { value: "vehiculo", label: "Vehículo y Gasolina" },
  { value: "casa", label: "Casa y Servicios" },
  { value: "salud", label: "Salud y Farmacia" },
  { value: "transporte", label: "Transporte" },
  { value: "ocio", label: "Ocio y Salidas" },
  { value: "compras", label: "Compras y Personal" },
  { value: "suscripciones", label: "Suscripciones" },
  { value: "otros", label: "Otros gastos" },
];

function getCategoryLabel(categoryValue) {
  const found = EXPENSE_CATEGORIES.find((c) => c.value === categoryValue);
  return found ? found.label : categoryValue;
}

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

// Estado del modal de editar / solventar
let modalContext = {
  type: null, // "single" | "viaticos"
  movement: null,
  tab: "partial", // "partial" | "complete" | "edit"
  totalAmount: 0,
  isPositive: true,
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

const totalViaticosEl = document.getElementById("total-viaticos");
const countViaticosEl = document.getElementById("count-viaticos");
const settleViaticosBtn = document.getElementById("settle-viaticos-btn");

// Referencias del Modal
const debtModal = document.getElementById("debt-modal");
const modalCloseBtn = document.getElementById("modal-close-btn");
const modalCancelBtn = document.getElementById("modal-cancel-btn");
const modalTitleEl = document.getElementById("modal-title");
const modalSubtitleEl = document.getElementById("modal-subtitle");
const modalTabsEl = document.getElementById("modal-tabs");
const modalTabButtons = document.querySelectorAll(".modal-tab-btn");
const modalTabEditBtn = document.getElementById("modal-tab-edit");
const debtModalForm = document.getElementById("debt-modal-form");

const modalPartialSection = document.getElementById("modal-partial-section");
const modalPartialAmount = document.getElementById("modal-partial-amount");
const modalPartialPreview = document.getElementById("modal-partial-preview");

const modalCompleteSection = document.getElementById("modal-complete-section");
const modalCompleteText = document.getElementById("modal-complete-text");

const modalEditSection = document.getElementById("modal-edit-section");
const modalEditDesc = document.getElementById("modal-edit-desc");
const modalEditAmount = document.getElementById("modal-edit-amount");
const modalEditSign = document.getElementById("modal-edit-sign");
const modalEditViaticoWrap = document.getElementById("modal-edit-viatico-wrap");
const modalEditViatico = document.getElementById("modal-edit-viatico");

const modalSavingsWrap = document.getElementById("modal-savings-wrap");
const modalSyncSavings = document.getElementById("modal-sync-savings");
const modalSavingsLabel = document.getElementById("modal-savings-label");
const modalErrorEl = document.getElementById("modal-error");
const modalSubmitBtn = document.getElementById("modal-submit-btn");

init();

async function init() {
  bindUIEvents();

  if (
    !SUPABASE_URL.startsWith("https://") ||
    SUPABASE_ANON_KEY.includes("PEGA_AQUI")
  ) {
    showAuthScreen(
      "Falta pegar tu Publishable / anon key de Supabase en la línea 3 de app.js."
    );
    return;
  }

  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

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

    const categorySelect = form.querySelector(".category-select");
    if (categorySelect) {
      categorySelect.innerHTML =
        '<option value="" disabled selected>Categoría del gasto...</option>' +
        EXPENSE_CATEGORIES.map(
          (cat) => `<option value="${cat.value}">${cat.label}</option>`
        ).join("");
    }

    const signSelect = form.elements.sign;
    signSelect.addEventListener("change", () => updateFormToggles(form));
    updateFormToggles(form);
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

  // Eventos del apartado de viáticos y modal
  settleViaticosBtn.addEventListener("click", openViaticosSettleModal);
  modalCloseBtn.addEventListener("click", closeDebtModal);
  modalCancelBtn.addEventListener("click", closeDebtModal);

  debtModal.addEventListener("click", (event) => {
    if (event.target === debtModal) closeDebtModal();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !debtModal.classList.contains("hidden")) {
      closeDebtModal();
    }
  });

  modalTabButtons.forEach((btn) => {
    btn.addEventListener("click", () => setModalTab(btn.dataset.modalTab));
  });

  modalPartialAmount.addEventListener("input", updatePartialPreview);

  modalEditSign.addEventListener("change", () => {
    const isMeDeben = Number(modalEditSign.value) === 1;
    modalEditViaticoWrap.classList.toggle("hidden", !isMeDeben);
    if (!isMeDeben) modalEditViatico.checked = false;
  });

  debtModalForm.addEventListener("submit", handleDebtModalSubmit);
}

function updateFormToggles(form) {
  const account = form.dataset.account;
  const sign = Number(form.elements.sign.value);
  const savingsToggle = form.querySelector(".savings-toggle");
  const viaticoToggle = form.querySelector(".viatico-toggle");
  const categorySelect = form.querySelector(".category-select");

  // Casilla "Descontar de Cuenta de Ahorro" solo en Abono (+) de tarjetas
  if (savingsToggle) {
    const showSavings = Boolean(CARD_LABELS[account]) && sign === 1;
    savingsToggle.classList.toggle("hidden", !showSavings);
  }

  // Casilla "Es viático":
  // - En Tarjetas y Ahorro: aparece cuando es Gasto (-) / Retiro (-)
  // - En Deudas: aparece cuando es Me deben (+)
  if (viaticoToggle) {
    const showViatico =
      account === "deudas" ? sign === 1 : sign === -1;
    viaticoToggle.classList.toggle("hidden", !showViatico);
    if (!showViatico && form.elements.isViatico) {
      form.elements.isViatico.checked = false;
    }
  }

  // Selector de categoría solo para Retiro (-) en Ahorro o Gasto (-) en Tarjetas
  if (categorySelect) {
    const showCategory = account !== "deudas" && sign === -1;
    categorySelect.classList.toggle("hidden", !showCategory);
    categorySelect.required = showCategory;
    if (!showCategory) {
      categorySelect.value = "";
    }
  }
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

// ============== UTILIDADES DE VIÁTICOS ==============

function isViaticoMovement(movement) {
  return (
    movement.account === "deudas" &&
    movement.amount > 0 &&
    movement.description.startsWith(VIATICO_PREFIX)
  );
}

function stripViaticoPrefix(text) {
  return text.startsWith(VIATICO_PREFIX)
    ? text.slice(VIATICO_PREFIX.length)
    : text;
}

function getPendingViaticos() {
  return state.movements.filter(isViaticoMovement);
}

// ============== OPERACIONES CON SUPABASE ==============

async function fetchMovements() {
  if (!supabaseClient || !currentUser) return;

  setSyncStatus("syncing", "Sincronizando...");

  const { data, error } = await supabaseClient
    .from("movements")
    .select("id, account, description, amount, category, created_at")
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
    category: row.category || null,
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

  const fixedAmount = Number(rawAmount.toFixed(2));
  const deductFromSavings =
    sign === 1 &&
    Boolean(form.elements.fromSavings?.checked) &&
    Boolean(CARD_LABELS[account]);

  const isViaticoFromSource =
    sign === -1 &&
    Boolean(form.elements.isViatico?.checked) &&
    Boolean(SOURCE_LABELS[account]);

  const isDirectViatico =
    account === "deudas" &&
    sign === 1 &&
    Boolean(form.elements.isViatico?.checked);

  const selectedCategory =
    sign === -1 && account !== "deudas" && form.elements.category?.value
      ? form.elements.category.value
      : null;

  const rowsToInsert = [];

  if (deductFromSavings) {
    rowsToInsert.push(
      {
        user_id: currentUser.id,
        account,
        description,
        amount: fixedAmount,
        category: null,
      },
      {
        user_id: currentUser.id,
        account: "ahorro",
        description: `Pago ${CARD_LABELS[account]}: ${description}`,
        amount: -fixedAmount,
        category: null,
      }
    );
  } else if (isViaticoFromSource) {
    rowsToInsert.push(
      {
        user_id: currentUser.id,
        account,
        description: `${description} (Viático)`,
        amount: -fixedAmount,
        category: selectedCategory,
      },
      {
        user_id: currentUser.id,
        account: "deudas",
        description: `${VIATICO_PREFIX}${SOURCE_LABELS[account]}: ${description}`,
        amount: fixedAmount,
        category: null,
      }
    );
  } else if (isDirectViatico) {
    rowsToInsert.push({
      user_id: currentUser.id,
      account: "deudas",
      description: `${VIATICO_PREFIX}${stripViaticoPrefix(description)}`,
      amount: fixedAmount,
      category: null,
    });
  } else {
    rowsToInsert.push({
      user_id: currentUser.id,
      account,
      description,
      amount: Number((fixedAmount * sign).toFixed(2)),
      category: selectedCategory,
    });
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "Guardando...";
  setSyncStatus("syncing", "Guardando...");

  const { data, error } = await supabaseClient
    .from("movements")
    .insert(rowsToInsert)
    .select("id, account, description, amount, category, created_at");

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
    category: row.category || null,
    createdAt: row.created_at,
  }));

  state.movements.unshift(...insertedRows);

  setSyncStatus("ok", "Conectado");
  render();

  form.elements.description.value = "";
  form.elements.amount.value = "";
  if (form.elements.category) form.elements.category.value = "";
  if (form.elements.isViatico) form.elements.isViatico.checked = false;
  if (form.elements.fromSavings) form.elements.fromSavings.checked = true;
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

// ============== MODAL DE EDITAR / SOLVENTAR ==============

function openSingleDebtModal(movement) {
  const absAmount = Math.abs(movement.amount);
  const isPositive = movement.amount >= 0;
  const cleanDesc = stripViaticoPrefix(movement.description);

  modalContext = {
    type: "single",
    movement,
    tab: "partial",
    totalAmount: absAmount,
    isPositive,
  };

  modalTitleEl.textContent = "Editar o solventar";
  modalSubtitleEl.textContent = `${cleanDesc} · ${formatCurrency(movement.amount, true)}`;

  modalTabEditBtn.classList.remove("hidden");
  modalTabsEl.classList.remove("two-cols");

  modalPartialAmount.value = "";
  modalPartialAmount.max = absAmount.toFixed(2);
  modalPartialAmount.placeholder = `Máx. ${absAmount.toFixed(2)}`;

  modalEditDesc.value = cleanDesc;
  modalEditAmount.value = absAmount.toFixed(2);
  modalEditSign.value = isPositive ? "1" : "-1";
  modalEditViatico.checked = isViaticoMovement(movement);
  modalEditViaticoWrap.classList.toggle("hidden", !isPositive);

  modalSyncSavings.checked = true;
  modalSavingsLabel.textContent = isPositive
    ? "Sumar ingreso a Cuenta de Ahorro"
    : "Descontar retiro de Cuenta de Ahorro";

  modalCompleteText.textContent = isPositive
    ? `Se marcará como solventado por completo (${formatCurrency(absAmount)}) y se quitará de tus pendientes.`
    : `Se marcará como pagado por completo (${formatCurrency(absAmount)}) y se quitará de tus deudas.`;

  setModalError("");
  setModalTab("partial");
  debtModal.classList.remove("hidden");
  modalPartialAmount.focus();
}

function openViaticosSettleModal() {
  const pending = getPendingViaticos();
  if (pending.length === 0) return;

  const total = cleanZero(
    pending.reduce((sum, item) => sum + item.amount, 0)
  );

  modalContext = {
    type: "viaticos",
    movement: null,
    tab: "complete",
    totalAmount: total,
    isPositive: true,
  };

  modalTitleEl.textContent = "Liquidar viáticos acumulados";
  modalSubtitleEl.textContent = `Total pendiente: ${formatCurrency(total)} (${pending.length} ${pending.length === 1 ? "movimiento" : "movimientos"})`;

  modalTabEditBtn.classList.add("hidden");
  modalTabsEl.classList.add("two-cols");

  modalPartialAmount.value = "";
  modalPartialAmount.max = total.toFixed(2);
  modalPartialAmount.placeholder = `Máx. ${total.toFixed(2)}`;

  modalSyncSavings.checked = true;
  modalSavingsLabel.textContent = "Sumar reintegro a Cuenta de Ahorro";

  modalCompleteText.textContent = `Se liquidarán los ${pending.length} viáticos acumulados por un total de ${formatCurrency(total)} y volverá a $0.00.`;

  setModalError("");
  setModalTab("complete");
  debtModal.classList.remove("hidden");
}

function closeDebtModal() {
  debtModal.classList.add("hidden");
  setModalError("");
}

function setModalError(message) {
  if (message) {
    modalErrorEl.textContent = message;
    modalErrorEl.classList.remove("hidden");
  } else {
    modalErrorEl.classList.add("hidden");
  }
}

function setModalTab(tab) {
  modalContext.tab = tab;
  setModalError("");

  modalTabButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.modalTab === tab);
  });

  modalPartialSection.classList.toggle("hidden", tab !== "partial");
  modalCompleteSection.classList.toggle("hidden", tab !== "complete");
  modalEditSection.classList.toggle("hidden", tab !== "edit");
  modalSavingsWrap.classList.toggle("hidden", tab === "edit");

  if (tab === "partial") {
    modalSubmitBtn.textContent = "Aplicar parcial";
    updatePartialPreview();
  } else if (tab === "complete") {
    modalSubmitBtn.textContent = "Solventar todo";
  } else {
    modalSubmitBtn.textContent = "Guardar cambios";
  }
}

function updatePartialPreview() {
  const val = parseFloat(modalPartialAmount.value);
  if (isNaN(val) || val <= 0) {
    modalPartialPreview.textContent = `Saldo actual pendiente: ${formatCurrency(modalContext.totalAmount)}`;
    return;
  }

  if (val > modalContext.totalAmount + 0.005) {
    modalPartialPreview.textContent = `El monto supera el saldo pendiente (${formatCurrency(modalContext.totalAmount)}).`;
    return;
  }

  const remaining = cleanZero(modalContext.totalAmount - val);
  if (remaining === 0) {
    modalPartialPreview.textContent =
      "Cubre el 100 %: se marcará como solventado por completo.";
  } else {
    modalPartialPreview.textContent = `Quedará pendiente: ${formatCurrency(remaining)}`;
  }
}

async function handleDebtModalSubmit(event) {
  event.preventDefault();
  if (!supabaseClient || !currentUser) return;

  setModalError("");

  const { type, movement, tab, totalAmount, isPositive } = modalContext;
  const syncToSavings = modalSyncSavings.checked;

  // Validaciones previas antes de llamar a Supabase
  let partialValue = 0;
  if (tab === "partial") {
    partialValue = parseFloat(modalPartialAmount.value);
    if (isNaN(partialValue) || partialValue <= 0) {
      setModalError("Ingresa un monto válido mayor a $0.00.");
      return;
    }
    if (partialValue > totalAmount + 0.005) {
      setModalError(
        `El monto no puede ser mayor al saldo pendiente (${formatCurrency(totalAmount)}).`
      );
      return;
    }
    partialValue = Number(Math.min(partialValue, totalAmount).toFixed(2));
  }

  let editDesc = "";
  let editAmount = 0;
  let editSign = 1;
  if (tab === "edit") {
    editDesc = modalEditDesc.value.trim();
    editAmount = parseFloat(modalEditAmount.value);
    editSign = Number(modalEditSign.value);

    if (!editDesc || isNaN(editAmount) || editAmount <= 0) {
      setModalError("Completa una descripción y un monto mayor a $0.00.");
      return;
    }
    editAmount = Number(editAmount.toFixed(2));
  }

  modalSubmitBtn.disabled = true;
  modalSubmitBtn.textContent = "Guardando...";
  setSyncStatus("syncing", "Actualizando...");

  try {
    if (type === "single" && movement) {
      if (tab === "edit") {
        const finalDesc =
          editSign === 1 && modalEditViatico.checked
            ? `${VIATICO_PREFIX}${stripViaticoPrefix(editDesc)}`
            : stripViaticoPrefix(editDesc);

        const { error } = await supabaseClient
          .from("movements")
          .update({
            description: finalDesc,
            amount: Number((editAmount * editSign).toFixed(2)),
          })
          .eq("id", movement.id);

        if (error) throw error;
      } else {
        const isFullSettlement =
          tab === "complete" || cleanZero(totalAmount - partialValue) === 0;
        const settledAmount = isFullSettlement ? totalAmount : partialValue;
        const cleanDesc = stripViaticoPrefix(movement.description);

        if (isFullSettlement) {
          const { error } = await supabaseClient
            .from("movements")
            .delete()
            .eq("id", movement.id);
          if (error) throw error;
        } else {
          const remainingAbs = Number((totalAmount - settledAmount).toFixed(2));
          const remainingSigned = isPositive ? remainingAbs : -remainingAbs;
          const { error } = await supabaseClient
            .from("movements")
            .update({ amount: remainingSigned })
            .eq("id", movement.id);
          if (error) throw error;
        }

        if (syncToSavings) {
          const labelPrefix = isPositive
            ? isViaticoMovement(movement)
              ? "Reintegro viático"
              : "Reintegro"
            : "Pago deuda";

          const { error } = await supabaseClient.from("movements").insert({
            user_id: currentUser.id,
            account: "ahorro",
            description: `${labelPrefix}: ${cleanDesc}`,
            amount: isPositive ? settledAmount : -settledAmount,
          });
          if (error) throw error;
        }
      }
    } else if (type === "viaticos") {
      // Ordenamos del más antiguo al más reciente para ir solventando en orden
      const pending = [...getPendingViaticos()].sort(
        (a, b) => new Date(a.createdAt) - new Date(b.createdAt)
      );
      const isFullSettlement =
        tab === "complete" || cleanZero(totalAmount - partialValue) === 0;
      const settledAmount = isFullSettlement ? totalAmount : partialValue;

      if (isFullSettlement) {
        const ids = pending.map((item) => item.id);
        const { error } = await supabaseClient
          .from("movements")
          .delete()
          .in("id", ids);
        if (error) throw error;
      } else {
        let remainingToCover = settledAmount;
        const idsToDelete = [];
        let rowToUpdate = null;

        for (const item of pending) {
          if (remainingToCover <= 0.005) break;
          if (item.amount <= remainingToCover + 0.005) {
            idsToDelete.push(item.id);
            remainingToCover = cleanZero(remainingToCover - item.amount);
          } else {
            rowToUpdate = {
              id: item.id,
              newAmount: Number((item.amount - remainingToCover).toFixed(2)),
            };
            remainingToCover = 0;
          }
        }

        if (idsToDelete.length > 0) {
          const { error } = await supabaseClient
            .from("movements")
            .delete()
            .in("id", idsToDelete);
          if (error) throw error;
        }

        if (rowToUpdate) {
          const { error } = await supabaseClient
            .from("movements")
            .update({ amount: rowToUpdate.newAmount })
            .eq("id", rowToUpdate.id);
          if (error) throw error;
        }
      }

      if (syncToSavings) {
        const { error } = await supabaseClient.from("movements").insert({
          user_id: currentUser.id,
          account: "ahorro",
          description: isFullSettlement
            ? "Reintegro de viáticos"
            : "Reintegro parcial de viáticos",
          amount: settledAmount,
        });
        if (error) throw error;
      }
    }

    closeDebtModal();
    await fetchMovements();
  } catch (err) {
    console.error("Error actualizando deuda/viático:", err);
    setSyncStatus("error", "Error al actualizar");
    setModalError("No se pudo guardar en Supabase. Revisa tu conexión e intenta de nuevo.");
  } finally {
    modalSubmitBtn.disabled = false;
    setModalTab(modalContext.tab);
  }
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
    viaticos: 0,
    viaticosCount: 0,
  };

  state.movements.forEach((m) => {
    if (totals[m.account] !== undefined) {
      totals[m.account] += m.amount;
    }
    if (m.account === "deudas") {
      if (m.amount > 0) totals.meDeben += m.amount;
      if (m.amount < 0) totals.yoDebo += m.amount;
      if (isViaticoMovement(m)) {
        totals.viaticos += m.amount;
        totals.viaticosCount += 1;
      }
    }
  });

  ["ahorro", "agricola", "cuscatlan", "deudas", "meDeben", "yoDebo", "viaticos"].forEach(
    (k) => {
      totals[k] = cleanZero(totals[k]);
    }
  );

  return totals;
}

function getMovementTag(account, amount, description = "") {
  if (account === "ahorro") return amount >= 0 ? "Ingreso" : "Retiro";
  if (account === "deudas") {
    if (amount > 0 && description.startsWith(VIATICO_PREFIX)) return "Viático";
    return amount >= 0 ? "Me deben" : "Yo debo";
  }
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

  // Acumulado de viáticos
  totalViaticosEl.textContent = formatCurrency(stats.viaticos);
  countViaticosEl.textContent =
    stats.viaticosCount === 1
      ? "1 pendiente"
      : `${stats.viaticosCount} pendientes`;
  settleViaticosBtn.disabled = stats.viaticos <= 0;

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
      const isViatico = isViaticoMovement(item);

      const li = document.createElement("li");
      li.className = `movement-item${isViatico ? " is-viatico" : ""}`;

      const info = document.createElement("div");
      info.className = "movement-info";

      const desc = document.createElement("span");
      desc.className = "movement-desc";
      desc.textContent = isViatico
        ? stripViaticoPrefix(item.description)
        : item.description;

      const meta = document.createElement("span");
      meta.className = "movement-meta";

      if (isViatico) {
        const badge = document.createElement("span");
        badge.className = "badge-viatico";
        badge.textContent = "Viático";
        const dateText = document.createElement("span");
        dateText.textContent = `· ${formatShortDate(item.createdAt)}`;
        meta.append(badge, dateText);
      } else if (item.category) {
        const catBadge = document.createElement("span");
        catBadge.className = "badge-category";
        catBadge.textContent = getCategoryLabel(item.category);
        const dateText = document.createElement("span");
        dateText.textContent = `· ${formatShortDate(item.createdAt)}`;
        meta.append(catBadge, dateText);
      } else {
        meta.textContent = `${getMovementTag(account, item.amount, item.description)} · ${formatShortDate(item.createdAt)}`;
      }

      info.append(desc, meta);

      const right = document.createElement("div");
      right.className = "movement-right";

      const amountSpan = document.createElement("span");
      amountSpan.className = `movement-amount ${item.amount >= 0 ? "pos" : "neg"}`;
      amountSpan.textContent = formatCurrency(item.amount, true);

      right.append(amountSpan);

      // Botón Editar / Solventar solo en Reintegros y Deudas
      if (account === "deudas") {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn-edit";
        editBtn.title = "Editar o solventar";
        editBtn.textContent = "✎";
        editBtn.addEventListener("click", () => openSingleDebtModal(item));
        right.append(editBtn);
      }

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-delete";
      delBtn.title = "Eliminar movimiento";
      delBtn.textContent = "✕";
      delBtn.addEventListener("click", () => deleteMovement(item.id));

      right.append(delBtn);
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