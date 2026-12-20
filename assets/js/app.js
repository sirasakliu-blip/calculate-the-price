'use strict';

const PRICES_JSON_URL = './prices-latest.json';
const STORAGE_KEY = 'kinrod_minimal_state_v4';

const DEFAULT_STATE = {
    income: null,
    fixed: null,
    internet: null,
    debt: null,
    oneOffExpense: null,
    oneOffNote: '',
    oneOffMonthKey: '',
    savings: null,
    fuelCost: null,
    fuelPeriod: 'week',
    monthScope: 'remaining',
    gender: '',
    age: null,
    weight: null,
    height: null,
    activity: null,
    goal: '',
    meals: null,
    targetWeight: null,
    pace: 'standard',
    planMode: 'cook',
    combineModes: true,
    planPeriod: 'month',
    eatEggPrice: 10,
    eatDrinkPerDay: 0,
    eatOutDates: [],
    eatOutDayPlans: {},
    eatOutCalendarMonthKey: '',
    eatOutCalendarTouched: false,
    storeMode: 'multi',
    selectedStores: ['lotus', 'makro', 'seven', 'cj'],
    selectedProteins: [],
    selectedExtras: [],
    packFilter: 'all',
    dessertPicks: {},
    treatVariants: {},
    treatCategory: 'all',
    priceCategory: 'all'
};

let state = { ...DEFAULT_STATE, dessertPicks: {}, treatVariants: {} };
let lastCalc = {};
let priceData = null;
let priceLoadState = 'loading'; // 'loading' | 'ready' | 'error'

function parseOptionalNum(raw, min, max) {
    if (raw === null || raw === undefined || String(raw).trim() === '') return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    return Math.min(max, Math.max(min, n));
}

function sanitizeState(raw) {
    const merged = { ...DEFAULT_STATE, ...(raw && typeof raw === 'object' ? raw : {}) };
    const validActivities = [1.2, 1.375, 1.55, 1.725];
    const validGoals = ['cut', 'maintain', 'bulk'];
    const validPaces = ['slow', 'standard', 'fast'];
    const validPeriods = ['day', 'week', 'month'];
    const allStoreKeys = ['lotus', 'makro', 'seven', 'cj'];
    const allProteinKeys = ['chicken_breast', 'pork_loin', 'pork_tenderloin', 'pork_mince', 'seafood', 'canned_tuna'];
    const allExtraKeys = ['eggs', 'rice', 'cabbage', 'canned_fish', 'chinese_cabbage', 'oil', 'soy_sauce', 'fish_sauce', 'oyster_sauce', 'seasoning_powder', 'chili_tomato_sauce', 'sugar', 'salt'];
    const validPackFilters = ['all', 'single', 'pack'];
    const validCategories = ['all', 'essential', 'seasoning', 'dessert', 'drink', 'noodle'];
    const validTreatCategories = ['all', 'dessert', 'drink', 'noodle'];

    const storeMode = merged.storeMode === 'single' ? 'single' : 'multi';
    let cleanStores = Array.isArray(merged.selectedStores)
        ? [...new Set(merged.selectedStores.filter(k => allStoreKeys.includes(k)))]
        : [...allStoreKeys];
    if (cleanStores.length === 0) cleanStores = storeMode === 'single' ? ['lotus'] : [...allStoreKeys];
    if (storeMode === 'single') cleanStores = [cleanStores[0]];

    const cleanProteins = Array.isArray(merged.selectedProteins)
        ? [...new Set(merged.selectedProteins.filter(k => allProteinKeys.includes(k)))]
        : [];

    const cleanExtras = Array.isArray(merged.selectedExtras)
        ? [...new Set(merged.selectedExtras.filter(k => allExtraKeys.includes(k)))]
        : [];

    const cleanPicks = {};
    if (merged.dessertPicks && typeof merged.dessertPicks === 'object') {
        Object.entries(merged.dessertPicks).forEach(([k, v]) => {
            const qty = Math.floor(Number(v));
            if (Number.isFinite(qty) && qty > 0 && qty <= 999) {
                cleanPicks[k] = qty;
            }
        });
    }

    const cleanVariants = {};
    if (merged.treatVariants && typeof merged.treatVariants === 'object') {
        Object.entries(merged.treatVariants).forEach(([k, v]) => {
            if (typeof k === 'string' && typeof v === 'string' && k.length < 64 && v.length < 64) {
                cleanVariants[k] = v;
            }
        });
    }

    const cleanDayPlans = {};
    if (merged.eatOutDayPlans && typeof merged.eatOutDayPlans === 'object') {
        Object.entries(merged.eatOutDayPlans).forEach(([k, plan]) => {
            const d = Number(k);
            if (!Number.isInteger(d) || d < 1 || d > 31 || !plan || typeof plan !== 'object') return;
            const rawCount = plan.eatOutCount !== undefined ? plan.eatOutCount : plan.mealCount;
            const mc = clampNum(rawCount, 0, 4, 1);
            const rawMeals = Array.isArray(plan.meals) ? plan.meals : [];
            const meals = [];
            for (let i = 0; i < 4; i++) {
                const m = rawMeals[i] || {};
                const p = clampNum(m.price, 0, 500, i === 0 ? 50 : 45);
                meals.push({ price: p, egg: p > 0 ? Boolean(m.egg) : false });
            }
            cleanDayPlans[String(d)] = {
                eatOutCount: mc,
                meals,
                drink: clampNum(plan.drink, 0, 500, 0)
            };
        });
    }

    const actNum = merged.activity === null || merged.activity === '' ? null : Number(merged.activity);
    const mealsNum = merged.meals === null || merged.meals === '' ? null : Number(merged.meals);

    const currentCalKey = getCalendarMonthInfo().monthKey;
    const savedOneOffKey = typeof merged.oneOffMonthKey === 'string' ? merged.oneOffMonthKey : '';
    const isSameOneOffMonth = !savedOneOffKey || savedOneOffKey === currentCalKey;

    return {
        income: parseOptionalNum(merged.income, 0, 10000000),
        fixed: parseOptionalNum(merged.fixed, 0, 10000000),
        internet: parseOptionalNum(merged.internet, 0, 1000000),
        debt: parseOptionalNum(merged.debt, 0, 10000000),
        oneOffExpense: isSameOneOffMonth ? parseOptionalNum(merged.oneOffExpense, 0, 10000000) : null,
        oneOffNote: isSameOneOffMonth && typeof merged.oneOffNote === 'string' ? merged.oneOffNote.slice(0, 60) : '',
        oneOffMonthKey: currentCalKey,
        savings: parseOptionalNum(merged.savings, 0, 10000000),
        fuelCost: parseOptionalNum(merged.fuelCost, 0, 1000000),
        fuelPeriod: merged.fuelPeriod === 'month' ? 'month' : 'week',
        monthScope: merged.monthScope === 'full' ? 'full' : 'remaining',
        gender: merged.gender === 'male' || merged.gender === 'female' ? merged.gender : '',
        age: parseOptionalNum(merged.age, 12, 100),
        weight: parseOptionalNum(merged.weight, 25, 250),
        height: parseOptionalNum(merged.height, 100, 230),
        activity: validActivities.includes(actNum) ? actNum : null,
        goal: validGoals.includes(merged.goal) ? merged.goal : '',
        meals: mealsNum === 2 || mealsNum === 3 ? mealsNum : null,
        targetWeight: parseOptionalNum(merged.targetWeight, 25, 250),
        pace: validPaces.includes(merged.pace) ? merged.pace : 'standard',
        planMode: merged.planMode === 'eatout' ? 'eatout' : 'cook',
        combineModes: merged.combineModes !== false,
        planPeriod: validPeriods.includes(merged.planPeriod) ? merged.planPeriod : DEFAULT_STATE.planPeriod,
        eatEggPrice: clampNum(merged.eatEggPrice, 0, 100, DEFAULT_STATE.eatEggPrice),
        eatDrinkPerDay: clampNum(merged.eatDrinkPerDay, 0, 500, 0),
        eatOutDates: Array.isArray(merged.eatOutDates)
            ? [...new Set(merged.eatOutDates.map(Number).filter(d => Number.isInteger(d) && d >= 1 && d <= 31))].sort((a, b) => a - b)
            : [],
        eatOutDayPlans: cleanDayPlans,
        eatOutCalendarMonthKey: typeof merged.eatOutCalendarMonthKey === 'string' ? merged.eatOutCalendarMonthKey : '',
        eatOutCalendarTouched: Boolean(merged.eatOutCalendarTouched),
        storeMode,
        selectedStores: cleanStores,
        selectedProteins: cleanProteins,
        selectedExtras: cleanExtras,
        packFilter: validPackFilters.includes(merged.packFilter) ? merged.packFilter : DEFAULT_STATE.packFilter,
        dessertPicks: cleanPicks,
        treatVariants: cleanVariants,
        treatCategory: validTreatCategories.includes(merged.treatCategory) ? merged.treatCategory : DEFAULT_STATE.treatCategory,
        priceCategory: validCategories.includes(merged.priceCategory) ? merged.priceCategory : DEFAULT_STATE.priceCategory
    };
}

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        state = raw ? sanitizeState(JSON.parse(raw)) : sanitizeState(DEFAULT_STATE);
    } catch (e) {
        console.warn('localStorage load failed:', e);
        state = sanitizeState(DEFAULT_STATE);
    }
    syncInputs();
}

function saveState() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
        console.warn('localStorage save failed:', e);
    }
}

function updateTargetWeightVisibility() {
    const wrap = document.getElementById('target-weight-wrap');
    const targetInput = document.getElementById('in-target-weight');
    if (!wrap || !targetInput) return;

    const show = state.goal === 'cut' || state.goal === 'bulk';
    wrap.classList.toggle('hidden', !show);

    if (state.goal === 'cut') {
        targetInput.placeholder = state.weight ? `เช่น ${Math.max(35, Math.round(state.weight - 5))}` : 'ใส่น้ำหนักที่อยากลดไปถึง';
    } else if (state.goal === 'bulk') {
        targetInput.placeholder = state.weight ? `เช่น ${Math.round(state.weight + 5)}` : 'ใส่น้ำหนักที่อยากเพิ่มไปถึง';
    }
}

function syncInputs() {
    document.getElementById('in-income').value = state.income !== null ? state.income : '';
    document.getElementById('in-fixed').value = state.fixed !== null ? state.fixed : '';
    const netEl = document.getElementById('in-internet');
    if (netEl) netEl.value = state.internet !== null ? state.internet : '';
    const debtEl = document.getElementById('in-debt');
    if (debtEl) debtEl.value = state.debt !== null ? state.debt : '';
    const oneOffEl = document.getElementById('in-oneoff');
    if (oneOffEl) oneOffEl.value = state.oneOffExpense !== null ? state.oneOffExpense : '';
    const oneOffNoteEl = document.getElementById('in-oneoff-note');
    if (oneOffNoteEl) oneOffNoteEl.value = state.oneOffNote || '';
    document.getElementById('in-savings').value = state.savings !== null ? state.savings : '';
    const fuelEl = document.getElementById('in-fuel');
    if (fuelEl) fuelEl.value = state.fuelCost !== null ? state.fuelCost : '';
    const fuelPeriodEl = document.getElementById('in-fuel-period');
    if (fuelPeriodEl) fuelPeriodEl.value = state.fuelPeriod;
    const monthScopeEl = document.getElementById('in-month-scope');
    if (monthScopeEl) monthScopeEl.value = state.monthScope;
    document.getElementById('in-gender').value = state.gender;
    document.getElementById('in-age').value = state.age !== null ? state.age : '';
    document.getElementById('in-weight').value = state.weight !== null ? state.weight : '';
    document.getElementById('in-height').value = state.height !== null ? state.height : '';
    document.getElementById('in-activity').value = state.activity !== null ? String(state.activity) : '';
    document.getElementById('in-goal').value = state.goal;
    document.getElementById('in-meals').value = state.meals !== null ? String(state.meals) : '';
    document.getElementById('in-target-weight').value = state.targetWeight !== null ? state.targetWeight : '';
    document.getElementById('in-pace').value = state.pace;
    const eatEggPriceEl = document.getElementById('in-eat-egg-price');
    if (eatEggPriceEl) eatEggPriceEl.value = state.eatEggPrice;
    const combineEl = document.getElementById('in-combine-modes');
    if (combineEl) combineEl.checked = state.combineModes !== false;
    updateTargetWeightVisibility();
    setPlanMode(state.planMode, false);
    setPlanPeriod(state.planPeriod, false);
    renderEatOutControlsUI();
    renderStoreSelectorUI();
    renderIngredientPillsUI();
    setPackFilter(state.packFilter, false);
    setTreatCategory(state.treatCategory, false);
    setPriceCategory(state.priceCategory, false);
}

function switchTab(tabId) {
    ['calc', 'plan', 'prices'].forEach(id => {
        document.getElementById('tab-' + id).classList.add('hidden');
        document.getElementById('tab-btn-' + id).className = 'tab-inactive whitespace-nowrap py-3 text-xs sm:text-sm transition';
    });
    document.getElementById('tab-' + tabId).classList.remove('hidden');
    document.getElementById('tab-btn-' + tabId).className = 'tab-active whitespace-nowrap py-3 text-xs sm:text-sm transition';

    if (tabId === 'plan') renderShoppingList();
    if (tabId === 'prices') renderPriceTable();
}

function getActiveCalendarDays() {
    const cal = getCalendarMonthInfo();
    return state.monthScope === 'full' ? cal.daysInMonth : cal.remainingDays;
}

function getPlanPeriodDays() {
    return state.planPeriod === 'day' ? 1 : (state.planPeriod === 'month' ? getActiveCalendarDays() : 7);
}

function setPlanMode(mode, shouldRender = true) {
    const validMode = mode === 'eatout' ? 'eatout' : 'cook';
    state.planMode = validMode;
    ['cook', 'eatout'].forEach(m => {
        const btn = document.getElementById('plan-mode-' + m);
        if (!btn) return;
        btn.className = m === validMode
            ? 'px-3 py-1.5 rounded bg-surface text-ink border border-line font-semibold transition'
            : 'px-3 py-1.5 rounded text-muted hover:text-ink border border-transparent transition';
    });
    const cookSec = document.getElementById('plan-cook-section');
    const eatSec = document.getElementById('plan-eatout-section');
    const dessertCard = document.getElementById('dessert-card');
    if (cookSec) cookSec.classList.toggle('hidden', validMode !== 'cook');
    if (eatSec) eatSec.classList.toggle('hidden', validMode !== 'eatout');
    if (dessertCard) dessertCard.classList.toggle('hidden', validMode !== 'cook');
    if (shouldRender) {
        saveState();
        renderShoppingList();
    }
}

function renderCalendarLabelsUI() {
    const cal = getCalendarMonthInfo();
    const optRem = document.getElementById('opt-scope-remaining');
    if (optRem) {
        optRem.textContent = `นับจากวันนี้ (${cal.today} - ${cal.daysInMonth} ${cal.monthShort} · เหลือ ${cal.remainingDays} วัน)`;
    }
    const optFull = document.getElementById('opt-scope-full');
    if (optFull) {
        optFull.textContent = `เต็มเดือน${cal.monthName} (${cal.daysInMonth} วัน)`;
    }
    const calHint = document.getElementById('out-calendar-hint');
    if (calHint) {
        calHint.textContent = `อ้างอิงปฏิทินจริง: วันนี้ ${cal.todayLabel} (เดือน${cal.monthName}มี ${cal.daysInMonth} วัน · เหลือ ${cal.remainingDays} วันถึงสิ้นเดือน)`;
    }
    const periodMonthBtn = document.getElementById('period-month');
    if (periodMonthBtn) {
        periodMonthBtn.textContent = state.monthScope === 'full'
            ? `เต็มเดือน (${cal.daysInMonth} วัน)`
            : `ถึงสิ้นเดือน (${cal.remainingDays} วัน)`;
    }
    const btnRem = document.getElementById('eat-scope-remaining');
    if (btnRem) {
        btnRem.textContent = `ถึงสิ้นเดือน (${cal.remainingDays} วัน)`;
        btnRem.className = state.monthScope === 'remaining'
            ? 'px-3 py-1.5 rounded bg-surface text-ink border border-line font-semibold transition'
            : 'px-3 py-1.5 rounded text-muted hover:text-ink border border-transparent transition';
    }
    const btnFull = document.getElementById('eat-scope-full');
    if (btnFull) {
        btnFull.textContent = `เต็มเดือน${cal.monthShort} (${cal.daysInMonth} วัน)`;
        btnFull.className = state.monthScope === 'full'
            ? 'px-3 py-1.5 rounded bg-surface text-ink border border-line font-semibold transition'
            : 'px-3 py-1.5 rounded text-muted hover:text-ink border border-transparent transition';
    }
}

function renderEatOutControlsUI() {
    renderCalendarLabelsUI();
}

function setMonthScope(scope) {
    state.monthScope = scope === 'full' ? 'full' : 'remaining';
    const sel = document.getElementById('in-month-scope');
    if (sel) sel.value = state.monthScope;
    renderEatOutControlsUI();
    saveState();
    calculateAll();
    if (!document.getElementById('tab-plan').classList.contains('hidden')) {
        renderShoppingList();
    }
}

function onEatOutInputChange() {
    const eggPriceEl = document.getElementById('in-eat-egg-price');
    if (eggPriceEl && eggPriceEl.value !== '') {
        state.eatEggPrice = clampNum(eggPriceEl.value, 0, 100, 10);
    }
    saveState();
    renderShoppingList();
}

function setPlanPeriod(period, shouldRender = true) {
    const validPeriod = ['day', 'week', 'month'].includes(period) ? period : 'week';
    state.planPeriod = validPeriod;
    ['day', 'week', 'month'].forEach(p => {
        const btn = document.getElementById('period-' + p);
        if (!btn) return;
        btn.className = p === validPeriod
            ? 'px-3 py-1.5 rounded bg-surface text-ink border border-line font-semibold transition'
            : 'px-3 py-1.5 rounded text-muted hover:text-ink border border-transparent transition';
    });
    if (shouldRender) {
        saveState();
        calculateAll();
        renderShoppingList();
    }
}

function getActiveStoresParam() {
    if (!Array.isArray(state.selectedStores) || state.selectedStores.length === 0) {
        return ['lotus', 'makro', 'seven', 'cj'];
    }
    return state.selectedStores;
}

function renderStoreSelectorUI(weeklySingleCost = null, weeklyAllCost = null) {
    ['multi', 'single'].forEach(m => {
        const btn = document.getElementById('mode-' + m);
        if (!btn) return;
        btn.className = m === state.storeMode
            ? 'px-3 py-1 rounded bg-surface text-ink border border-line font-semibold transition'
            : 'px-3 py-1 rounded text-muted hover:text-ink border border-transparent transition';
    });

    const active = getActiveStoresParam();
    ['lotus', 'makro', 'seven', 'cj'].forEach(s => {
        const btn = document.getElementById('store-' + s);
        if (!btn) return;
        const isSelected = active.includes(s);
        btn.className = isSelected
            ? 'px-3 py-1 rounded-md border border-brandBorder bg-brandSoft text-brandHover font-semibold transition'
            : 'px-3 py-1 rounded-md border border-line bg-surface text-muted hover:text-ink transition';
    });

    const hintEl = document.getElementById('store-mode-hint');
    if (!hintEl) return;

    if (state.storeMode === 'single') {
        const storeName = STORE_LABELS[active[0]] || active[0];
        if (weeklySingleCost !== null && weeklyAllCost !== null) {
            const extra = Math.round(weeklySingleCost - weeklyAllCost);
            if (extra <= 0) {
                hintEl.textContent = `โหมดซื้อห้างเดียวจบ: ${storeName} (~${Math.round(weeklySingleCost).toLocaleString('th-TH')} ฿/สัปดาห์) เป็นห้างที่ถูกที่สุดอยู่แล้ว ทั้งประหยัดเงินและประหยัดค่าน้ำมัน`;
            } else {
                hintEl.textContent = `โหมดซื้อห้างเดียวจบ: ${storeName} (~${Math.round(weeklySingleCost).toLocaleString('th-TH')} ฿/สัปดาห์) ต่างจากแยกซื้อหลายห้าง +${extra.toLocaleString('th-TH')} ฿/สัปดาห์ แต่ช่วยประหยัดค่าน้ำมันและเวลาเดินทาง`;
            }
        } else {
            hintEl.textContent = `โหมดซื้อห้างเดียวจบ: คำนวณและแสดงเฉพาะสินค้าที่มีขายใน ${storeName} เพื่อช่วยประหยัดค่าน้ำมันและเวลาเดินทาง`;
        }
    } else {
        const names = active.map(k => STORE_LABELS[k] || k).join(', ');
        hintEl.textContent = `โหมดเทียบหลายห้าง (${active.length} ห้าง): เทียบราคาถูกที่สุดจาก ${names} — กดชื่อห้างเพื่อเลือกเฉพาะห้างที่สะดวกเดินทาง`;
    }
}

function setStoreMode(mode) {
    const validMode = mode === 'single' ? 'single' : 'multi';
    state.storeMode = validMode;
    if (validMode === 'single') {
        const current = getActiveStoresParam();
        state.selectedStores = [current.includes('lotus') ? 'lotus' : current[0]];
    } else {
        if (state.selectedStores.length <= 1) {
            state.selectedStores = ['lotus', 'makro', 'seven', 'cj'];
        }
    }
    saveState();
    renderStoreSelectorUI();
    calculateAll();
    renderPriceTable();
    if (!document.getElementById('tab-plan').classList.contains('hidden')) {
        renderShoppingList();
    }
}

function toggleStore(storeKey) {
    if (!['lotus', 'makro', 'seven', 'cj'].includes(storeKey)) return;
    if (state.storeMode === 'single') {
        state.selectedStores = [storeKey];
    } else {
        const exists = state.selectedStores.includes(storeKey);
        if (exists) {
            if (state.selectedStores.length > 1) {
                state.selectedStores = state.selectedStores.filter(s => s !== storeKey);
            }
        } else {
            state.selectedStores = [...state.selectedStores, storeKey];
        }
    }
    saveState();
    renderStoreSelectorUI();
    calculateAll();
    renderPriceTable();
    if (!document.getElementById('tab-plan').classList.contains('hidden')) {
        renderShoppingList();
    }
}

const PROTEIN_PILL_LABELS = {
    chicken_breast: 'อกไก่',
    pork_loin: 'หมูสันนอก',
    pork_tenderloin: 'หมูสันใน',
    pork_mince: 'หมูสับ',
    seafood: 'อาหารทะเล',
    canned_tuna: 'ทูน่ากระป๋อง'
};

const EXTRA_PILL_LABELS = {
    eggs: 'ไข่ไก่',
    rice: 'ข้าวสาร',
    cabbage: 'กะหล่ำปลีสด',
    canned_fish: 'ปลากระป๋อง',
    chinese_cabbage: 'ผักกาดขาว',
    oil: 'น้ำมันพืช',
    soy_sauce: 'ซีอิ๊วขาว / ฝาเขียว',
    fish_sauce: 'น้ำปลา',
    oyster_sauce: 'ซอสหอยนางรม',
    seasoning_powder: 'ผงปรุงรส',
    chili_tomato_sauce: 'ซอสพริก / มะเขือเทศ',
    sugar: 'น้ำตาลทราย',
    salt: 'เกลือป่น'
};

function renderIngredientPillsUI() {
    const activeProteins = Array.isArray(state.selectedProteins) ? state.selectedProteins : [];
    Object.entries(PROTEIN_PILL_LABELS).forEach(([key, label]) => {
        const btn = document.getElementById('protein-' + key);
        if (!btn) return;
        const on = activeProteins.includes(key);
        btn.textContent = on ? label : `+ ${label}`;
        btn.className = on
            ? 'px-3 py-1.5 sm:py-1 rounded-md border border-brandBorder bg-brandSoft text-brandHover font-semibold transition'
            : 'px-3 py-1.5 sm:py-1 rounded-md border border-line bg-surface text-muted hover:text-ink transition';
    });

    const activeExtras = Array.isArray(state.selectedExtras) ? state.selectedExtras : [];
    Object.entries(EXTRA_PILL_LABELS).forEach(([key, label]) => {
        const btn = document.getElementById('extra-' + key);
        if (!btn) return;
        const on = activeExtras.includes(key);
        btn.textContent = on ? label : `+ ${label}`;
        btn.className = on
            ? 'px-3 py-1.5 sm:py-1 rounded-md border border-brandBorder bg-brandSoft text-brandHover font-semibold transition'
            : 'px-3 py-1.5 sm:py-1 rounded-md border border-line bg-surface text-muted hover:text-ink transition';
    });
}

function toggleProtein(key) {
    if (!PROTEIN_PILL_LABELS[key]) return;
    const current = Array.isArray(state.selectedProteins) ? state.selectedProteins : [];
    if (current.includes(key)) {
        state.selectedProteins = current.filter(k => k !== key);
    } else {
        state.selectedProteins = [...current, key];
    }
    saveState();
    renderIngredientPillsUI();
    calculateAll();
    renderShoppingList();
}

function toggleExtra(key) {
    if (!EXTRA_PILL_LABELS[key]) return;
    const current = Array.isArray(state.selectedExtras) ? state.selectedExtras : [];
    if (current.includes(key)) {
        state.selectedExtras = current.filter(k => k !== key);
    } else {
        state.selectedExtras = [...current, key];
    }
    saveState();
    renderIngredientPillsUI();
    calculateAll();
    renderShoppingList();
}

function setPackFilter(mode, shouldRender = true) {
    const validMode = ['all', 'single', 'pack'].includes(mode) ? mode : 'all';
    state.packFilter = validMode;
    ['treat-pack-', 'price-pack-'].forEach(prefix => {
        ['all', 'single', 'pack'].forEach(m => {
            const btn = document.getElementById(prefix + m);
            if (!btn) return;
            btn.className = m === validMode
                ? 'px-3 py-1 rounded bg-surface text-ink border border-line font-semibold transition'
                : 'px-3 py-1 rounded text-muted hover:text-ink border border-transparent transition';
        });
    });
    if (shouldRender) {
        saveState();
        renderShoppingList();
        renderPriceTable();
    }
}

function setTreatCategory(cat, shouldRender = true) {
    const validCat = ['all', 'dessert', 'drink', 'noodle'].includes(cat) ? cat : 'all';
    state.treatCategory = validCat;
    ['all', 'dessert', 'drink', 'noodle'].forEach(c => {
        const btn = document.getElementById('treat-' + c);
        if (!btn) return;
        btn.className = c === validCat
            ? 'px-3 py-1 rounded bg-surface text-ink border border-line font-semibold transition'
            : 'px-3 py-1 rounded text-muted hover:text-ink border border-transparent transition';
    });
    if (shouldRender) {
        saveState();
        renderShoppingList();
    }
}

function setPriceCategory(cat, shouldRender = true) {
    const validCat = ['all', 'essential', 'seasoning', 'dessert', 'drink', 'noodle'].includes(cat) ? cat : 'all';
    state.priceCategory = validCat;
    ['all', 'essential', 'seasoning', 'dessert', 'drink', 'noodle'].forEach(c => {
        const btn = document.getElementById('cat-' + c);
        if (!btn) return;
        btn.className = c === validCat
            ? 'px-3 py-1 rounded bg-surface text-ink border border-line font-semibold transition'
            : 'px-3 py-1 rounded text-muted hover:text-ink border border-transparent transition';
    });
    if (shouldRender) {
        saveState();
        renderPriceTable();
    }
}

function onInputChange() {
    const rawGender = document.getElementById('in-gender').value;
    const rawActivity = document.getElementById('in-activity').value;
    const rawGoal = document.getElementById('in-goal').value;
    const rawMeals = document.getElementById('in-meals').value;
    const rawPace = document.getElementById('in-pace').value;

    state.income = parseOptionalNum(document.getElementById('in-income').value, 0, 10000000);
    state.fixed = parseOptionalNum(document.getElementById('in-fixed').value, 0, 10000000);
    const netEl = document.getElementById('in-internet');
    if (netEl) state.internet = parseOptionalNum(netEl.value, 0, 1000000);
    const debtEl = document.getElementById('in-debt');
    if (debtEl) state.debt = parseOptionalNum(debtEl.value, 0, 10000000);
    const oneOffEl = document.getElementById('in-oneoff');
    if (oneOffEl) state.oneOffExpense = parseOptionalNum(oneOffEl.value, 0, 10000000);
    const oneOffNoteEl = document.getElementById('in-oneoff-note');
    if (oneOffNoteEl) state.oneOffNote = String(oneOffNoteEl.value || '').slice(0, 60);
    state.oneOffMonthKey = getCalendarMonthInfo().monthKey;
    state.savings = parseOptionalNum(document.getElementById('in-savings').value, 0, 10000000);
    const fuelEl = document.getElementById('in-fuel');
    if (fuelEl) state.fuelCost = parseOptionalNum(fuelEl.value, 0, 1000000);
    const fuelPeriodEl = document.getElementById('in-fuel-period');
    if (fuelPeriodEl) state.fuelPeriod = fuelPeriodEl.value === 'month' ? 'month' : 'week';
    const monthScopeEl = document.getElementById('in-month-scope');
    if (monthScopeEl) state.monthScope = monthScopeEl.value === 'full' ? 'full' : 'remaining';
    state.gender = rawGender === 'male' || rawGender === 'female' ? rawGender : '';
    state.age = parseOptionalNum(document.getElementById('in-age').value, 12, 100);
    state.weight = parseOptionalNum(document.getElementById('in-weight').value, 25, 250);
    state.height = parseOptionalNum(document.getElementById('in-height').value, 100, 230);
    state.activity = rawActivity === '' ? null : clampNum(rawActivity, 1.2, 1.725, null);
    state.goal = ['cut', 'maintain', 'bulk'].includes(rawGoal) ? rawGoal : '';
    state.meals = rawMeals === '2' ? 2 : (rawMeals === '3' ? 3 : null);
    state.targetWeight = parseOptionalNum(document.getElementById('in-target-weight').value, 25, 250);
    state.pace = ['slow', 'standard', 'fast'].includes(rawPace) ? rawPace : 'standard';

    updateTargetWeightVisibility();
    renderEatOutControlsUI();
    saveState();
    calculateAll();
}

async function loadPrices() {
    const errorBanner = document.getElementById('price-error-banner');
    const errorDetail = document.getElementById('price-error-detail');
    const updatedAtEl = document.getElementById('price-updated-at');

    priceLoadState = 'loading';
    errorBanner.classList.add('hidden');
    updatedAtEl.textContent = 'กำลังโหลดข้อมูลราคาล่าสุด...';

    try {
        const response = await fetch(PRICES_JSON_URL, { cache: 'no-cache' });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} ${response.statusText}`);
        }
        const data = await response.json();
        if (!data || !Array.isArray(data.items) || data.items.length === 0) {
            throw new Error('โครงสร้างข้อมูลราคาไม่ถูกต้อง');
        }

        priceData = data;
        priceLoadState = 'ready';
        errorBanner.classList.add('hidden');
    } catch (err) {
        console.error('Failed to load prices-latest.json:', err);
        priceData = null;
        priceLoadState = 'error';
        errorBanner.classList.remove('hidden');
        if (window.location.protocol === 'file:') {
            errorDetail.textContent = 'เบราว์เซอร์ไม่อนุญาตให้ใช้ fetch() เมื่อเปิดไฟล์โดยตรง (file://) กรุณาเปิดผ่านเว็บเซิร์ฟเวอร์ เช่น VS Code Live Server หรือ Deploy บน GitHub Pages / Vercel';
        } else {
            errorDetail.textContent = 'ไม่สามารถเชื่อมต่อหรืออ่านไฟล์ prices-latest.json ได้ในขณะนี้ กรุณากดลองโหลดใหม่อีกครั้ง';
        }
        updatedAtEl.textContent = 'ไม่สามารถโหลดข้อมูลราคาได้';
    }

    calculateAll();
    renderPriceTable();
    if (!document.getElementById('tab-plan').classList.contains('hidden')) {
        renderShoppingList();
    }
}

function calculateAll() {
    const result = computeBudgetAndNutrition(state);

    // 1. Render Financial Budget
    renderCalendarLabelsUI();
    const tierBadge = document.getElementById('budget-tier-badge');
    const tierDesc = document.getElementById('out-budget-desc');
    const monthLabelEl = document.getElementById('out-budget-month-label');
    if (monthLabelEl) {
        monthLabelEl.textContent = result.monthScope === 'full'
            ? `เต็มเดือน${result.cal.monthName} (${result.monthDays} วัน)`
            : `ถึงสิ้นเดือน (${result.cal.today}–${result.cal.endOfMonthLabel} · ${result.monthDays} วัน)`;
    }
    const fuelHintEl = document.getElementById('out-fuel-monthly-hint');
    if (fuelHintEl) {
        if (result.monthlyFuel > 0) {
            fuelHintEl.textContent = state.fuelPeriod === 'week'
                ? `คิดเป็น ~${formatMoney(result.monthlyFuel)} สำหรับ ${result.monthDays} วัน — หักจากงบค่าอาหารแล้ว`
                : `หักค่าน้ำมัน ${formatMoney(result.monthlyFuel)} ออกจากงบค่าอาหารแล้ว`;
        } else {
            fuelHintEl.textContent = 'ไม่บังคับ — เช่น ค่าน้ำมันสัปดาห์ละ 100 ฿ จะหักตามจำนวนวันจริงให้อัตโนมัติ';
        }
    }

    const oneOffHintEl = document.getElementById('out-oneoff-hint');
    if (oneOffHintEl) {
        oneOffHintEl.textContent = result.oneOffExpense > 0
            ? `หักเฉพาะเดือน${result.cal.monthName} ${result.cal.thaiYear} (${result.oneOffNote ? result.oneOffNote + ' ' : ''}${formatMoney(result.oneOffExpense)}) — ขึ้นเดือนใหม่จะรีเซ็ตเป็น 0 อัตโนมัติ`
            : `เฉพาะเดือน${result.cal.monthName} ${result.cal.thaiYear} — เมื่อขึ้นเดือนใหม่ระบบจะรีเซ็ตเป็น 0 ให้อัตโนมัติ`;
    }

    if (!result.hasBudget) {
        document.getElementById('out-budget-month').textContent = '-';
        document.getElementById('out-budget-week').textContent = '-';
        document.getElementById('out-budget-day').textContent = '-';
        tierBadge.textContent = 'รอกรอกข้อมูล';
        tierBadge.className = 'text-xs font-medium text-muted bg-canvas border border-line px-2.5 py-0.5 rounded-full';
        tierDesc.textContent = 'กรอกรายรับ ค่าใช้จ่ายคงที่ เป้าหมายเงินเก็บ และค่าน้ำมันทางซ้าย เพื่อคำนวณงบค่าอาหารที่เหลือใช้จริง';
    } else {
        document.getElementById('out-budget-month').textContent = formatMoney(result.monthlyBudget);
        document.getElementById('out-budget-week').textContent = formatMoney(result.weeklyBudget);
        document.getElementById('out-budget-day').textContent = Math.round(result.dailyBudget).toLocaleString('th-TH') + ' ฿';

        const deductedParts = [];
        if (result.internet > 0) deductedParts.push(`เน็ต ${formatMoney(result.internet)}`);
        if (result.debt > 0) deductedParts.push(`หนี้/ผ่อน ${formatMoney(result.debt)}`);
        if (result.oneOffExpense > 0) deductedParts.push(`เฉพาะเดือนนี้${result.oneOffNote ? ` (${result.oneOffNote})` : ''} ${formatMoney(result.oneOffExpense)}`);
        if (result.monthlyFuel > 0) deductedParts.push(`น้ำมัน ~${formatMoney(result.monthlyFuel)}`);
        const fuelNoteSuffix = deductedParts.length > 0 ? ` (หัก ${deductedParts.join(' · ')} แล้ว)` : '';
        if (result.dailyBudget < 60) {
            tierBadge.textContent = 'งบน้อยมาก';
            tierBadge.className = 'text-xs font-medium text-ink bg-canvas border border-line px-2.5 py-0.5 rounded-full';
            tierDesc.textContent = `งบต่ำกว่า 60 บาท/วัน${fuelNoteSuffix}: จำเป็นต้องทำอาหารกินเองทั้งหมด เน้นวัตถุดิบหลักราคาประหยัด ได้แก่ ข้าวสาร ไข่ไก่ อกไก่แพ็กใหญ่ และผักหัวที่เก็บได้นาน`;
        } else if (result.dailyBudget <= 120) {
            tierBadge.textContent = 'งบประหยัด';
            tierBadge.className = 'text-xs font-medium text-brandHover bg-brandSoft border border-brandBorder px-2.5 py-0.5 rounded-full';
            tierDesc.textContent = `งบ 60–120 บาท/วัน${fuelNoteSuffix}: จัดสารอาหารได้ครบถ้วนและโปรตีนถึงเป้าหมายได้จริง แนะนำทำกินเองเป็นหลักและซื้อกับข้าวสลับได้บางมื้อ`;
        } else {
            tierBadge.textContent = 'งบสบาย';
            tierBadge.className = 'text-xs font-medium text-brandHover bg-brandSoft border border-brandBorder px-2.5 py-0.5 rounded-full';
            tierDesc.textContent = `งบมากกว่า 120 บาท/วัน${fuelNoteSuffix}: สามารถเลือกวัตถุดิบหรือซื้อข้าวกินตามร้านได้หลากหลาย โดยยังคงคุมงบประมาณรายเดือนได้`;
        }
    }

    // 2. Render Nutrition & Actionable Guide
    const targetWarnEl = document.getElementById('target-weight-warning');
    const guideBadge = document.getElementById('guide-timeline-badge');
    const guideSummaryRow = document.getElementById('guide-summary-row');
    const guideEmptyMsg = document.getElementById('guide-empty-msg');
    const guideStepsList = document.getElementById('guide-steps-list');
    const rcBox = document.getElementById('rc-box');
    const rcStatus = document.getElementById('rc-status');
    const rcMsg = document.getElementById('rc-message');

    if (!result.hasNutrition) {
        document.getElementById('out-bmr').innerHTML = `- <span class="text-xs font-normal text-muted">kcal</span>`;
        document.getElementById('out-tdee').innerHTML = `- <span class="text-xs font-normal text-muted">kcal</span>`;
        document.getElementById('out-target-kcal').innerHTML = `- <span class="text-xs font-normal">kcal</span>`;
        document.getElementById('out-per-meal-kcal').textContent = 'กรอกข้อมูลร่างกายเพื่อคำนวณ';
        document.getElementById('safe-floor-notice').classList.add('hidden');
        document.getElementById('out-p-ratio').textContent = '';
        document.getElementById('out-protein').textContent = '-';
        document.getElementById('out-protein-pct').textContent = '-';
        document.getElementById('out-carbs').textContent = '-';
        document.getElementById('out-carbs-pct').textContent = '-';
        document.getElementById('out-fat').textContent = '-';
        document.getElementById('out-fat-pct').textContent = '-';

        targetWarnEl.classList.add('hidden');
        guideBadge.textContent = 'รอข้อมูลร่างกาย';
        guideBadge.className = 'text-xs font-medium text-muted bg-canvas border border-line px-2.5 py-0.5 rounded-full';
        guideSummaryRow.classList.add('hidden');
        guideEmptyMsg.classList.remove('hidden');
        guideStepsList.classList.add('hidden');
        document.getElementById('age-height-box').classList.add('hidden');

        lastCalc = {
            hasBudget: result.hasBudget,
            hasNutrition: false,
            monthDays: result.monthDays,
            monthlyFuel: result.monthlyFuel,
            monthlyBudget: result.monthlyBudget,
            weeklyBudget: result.weeklyBudget,
            dailyBudget: result.dailyBudget,
            dailyCost: null,
            plan: null
        };
        rcBox.className = 'bg-surface border border-line rounded-lg p-5';
        rcStatus.textContent = 'รอกรอกข้อมูล';
        rcStatus.className = 'text-xs font-medium text-muted';
        rcMsg.textContent = 'กรอกข้อมูลการเงินและข้อมูลร่างกายให้ครบทางซ้าย เพื่อให้ระบบคำนวณต้นทุนวัตถุดิบจริงและตรวจสอบความเป็นจริงให้คุณ';

        if (!document.getElementById('tab-plan').classList.contains('hidden')) {
            renderShoppingList();
        }
        return;
    }

    document.getElementById('out-bmr').innerHTML = `${Math.round(result.bmr).toLocaleString('th-TH')} <span class="text-xs font-normal text-muted">kcal</span>`;
    document.getElementById('out-tdee').innerHTML = `${Math.round(result.tdee).toLocaleString('th-TH')} <span class="text-xs font-normal text-muted">kcal</span>`;
    document.getElementById('out-target-kcal').innerHTML = `${Math.round(result.targetKcal).toLocaleString('th-TH')} <span class="text-xs font-normal">kcal</span>`;
    document.getElementById('out-per-meal-kcal').textContent = `เฉลี่ย ${Math.round(result.targetKcal / state.meals).toLocaleString('th-TH')} kcal/มื้อ`;

    document.getElementById('safe-floor-notice').classList.toggle('hidden', !result.safeFloorTriggered);

    document.getElementById('out-p-ratio').textContent = `(${result.proteinRatio} g/กก.)`;
    document.getElementById('out-protein').textContent = result.proteinG;
    document.getElementById('out-protein-pct').textContent = result.pPct + '%';
    document.getElementById('out-carbs').textContent = result.carbsG;
    document.getElementById('out-carbs-pct').textContent = result.cPct + '%';
    document.getElementById('out-fat').textContent = result.fatG;
    document.getElementById('out-fat-pct').textContent = result.fPct + '%';

    // Target weight warning & Guide Card
    if (result.targetWarning) {
        targetWarnEl.textContent = result.targetWarning;
        targetWarnEl.classList.remove('hidden');
    } else {
        targetWarnEl.classList.add('hidden');
    }

    guideEmptyMsg.classList.add('hidden');
    guideStepsList.classList.remove('hidden');
    guideStepsList.innerHTML = result.guideSteps.map((step, idx) => `
        <li class="flex items-start gap-2.5">
            <span class="w-5 h-5 rounded-full bg-brandSoft border border-brandBorder text-brandHover text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5">${idx + 1}</span>
            <span>${escapeHtml(step)}</span>
        </li>
    `).join('');

    if (state.goal === 'maintain') {
        guideBadge.textContent = 'โหมดรักษาน้ำหนัก';
        guideBadge.className = 'text-xs font-medium text-brandHover bg-brandSoft border border-brandBorder px-2.5 py-0.5 rounded-full';
        guideSummaryRow.classList.remove('hidden');
        document.getElementById('guide-weight-delta').textContent = `คงที่ ${state.weight} กก.`;
        document.getElementById('guide-eta').textContent = 'ต่อเนื่องรายสัปดาห์';
        document.getElementById('guide-bmi').textContent = `${result.currentBmi.toFixed(1)}`;
    } else if (result.validTarget) {
        const verb = state.goal === 'cut' ? 'ลด' : 'เพิ่ม';
        const months = (result.estimatedWeeks / 4.3).toFixed(1);
        guideBadge.textContent = `${verb} ~${result.weeklyRateKg.toFixed(2)} กก./สัปดาห์`;
        guideBadge.className = 'text-xs font-medium text-brandHover bg-brandSoft border border-brandBorder px-2.5 py-0.5 rounded-full';
        guideSummaryRow.classList.remove('hidden');
        document.getElementById('guide-weight-delta').textContent = `${state.weight} -> ${result.targetWeight} กก. (${verb} ${result.weightDelta.toFixed(1)} กก.)`;
        document.getElementById('guide-eta').textContent = `~${result.estimatedWeeks} สัปดาห์ (~${months} เดือน)`;
        document.getElementById('guide-bmi').textContent = `${result.currentBmi.toFixed(1)} -> ${result.targetBmi.toFixed(1)}`;
    } else {
        guideBadge.textContent = state.goal === 'cut' ? 'ใส่เป้าน้ำหนักเพื่อดูระยะเวลา' : 'ใส่เป้าน้ำหนักเพื่อดูระยะเวลา';
        guideBadge.className = 'text-xs font-medium text-muted bg-canvas border border-line px-2.5 py-0.5 rounded-full';
        guideSummaryRow.classList.add('hidden');
    }

    // Render Age Stage & Height Growth Guide
    const ageBox = document.getElementById('age-height-box');
    if (result.ageStage) {
        ageBox.classList.remove('hidden');
        document.getElementById('age-stage-label').textContent = `ช่วงวัยของคุณ: ${result.ageStage.stageLabel}`;
        const hBadge = document.getElementById('age-height-badge');
        hBadge.textContent = result.ageStage.statusBadge;
        hBadge.className = result.ageStage.canGrowTaller
            ? 'text-[11px] font-medium text-brandHover bg-brandSoft border border-brandBorder px-2.5 py-0.5 rounded-full'
            : 'text-[11px] font-medium text-muted bg-canvas border border-line px-2.5 py-0.5 rounded-full';
        document.getElementById('age-height-summary').textContent = result.ageStage.summary;
        document.getElementById('age-height-tips').innerHTML = result.ageStage.tips
            .map(tip => `<li>${escapeHtml(tip)}</li>`)
            .join('');
    } else {
        ageBox.classList.add('hidden');
    }

    // 3. Shopping Plan & Reality Check
    const activeStores = getActiveStoresParam();
    const periodDays = getPlanPeriodDays();
    const shopping = computeShoppingPlan(result, priceData, activeStores, state.selectedProteins, state.selectedExtras, periodDays);
    const weeklyShopping = periodDays === 7
        ? shopping
        : computeShoppingPlan(result, priceData, activeStores, state.selectedProteins, state.selectedExtras, 7);
    const allStoresWeekly = state.storeMode === 'single' && weeklyShopping && !weeklyShopping.emptySelection
        ? computeShoppingPlan(result, priceData, 'all', state.selectedProteins, state.selectedExtras, 7)
        : null;
    renderStoreSelectorUI(
        weeklyShopping && !weeklyShopping.emptySelection ? weeklyShopping.periodCheckoutCost : null,
        allStoresWeekly && !allStoresWeekly.emptySelection ? allStoresWeekly.periodCheckoutCost : null
    );

    if (!shopping) {
        lastCalc = {
            hasBudget: result.hasBudget,
            hasNutrition: true,
            emptySelection: false,
            monthDays: result.monthDays,
            monthlyFuel: result.monthlyFuel,
            monthlyBudget: result.monthlyBudget,
            weeklyBudget: result.weeklyBudget,
            dailyBudget: result.dailyBudget,
            dailyCost: null,
            plan: null
        };
        if (priceLoadState === 'loading') {
            rcBox.className = 'bg-surface border border-line rounded-lg p-5';
            rcStatus.textContent = 'กำลังโหลดราคา';
            rcStatus.className = 'text-xs font-medium text-muted';
            rcMsg.textContent = 'กำลังดึงข้อมูลราคาล่าสุดจาก prices-latest.json เพื่อคำนวณต้นทุนวัตถุดิบจริง...';
        } else {
            rcBox.className = 'bg-surface border border-red-300 rounded-lg p-5';
            rcStatus.textContent = 'ไม่มีข้อมูลราคา';
            rcStatus.className = 'text-xs font-medium text-red-700';
            rcMsg.textContent = 'ไม่สามารถคำนวณต้นทุนวัตถุดิบได้เนื่องจากโหลดไฟล์ prices-latest.json ไม่สำเร็จ แต่ระบบยังคงคำนวณงบประมาณและสารอาหารเป้าหมายให้ตามปกติ';
        }
        if (!document.getElementById('tab-plan').classList.contains('hidden')) {
            renderShoppingList();
        }
        return;
    }

    if (shopping.emptySelection) {
        lastCalc = {
            hasBudget: result.hasBudget,
            hasNutrition: true,
            emptySelection: true,
            monthDays: result.monthDays,
            monthlyFuel: result.monthlyFuel,
            monthlyBudget: result.monthlyBudget,
            weeklyBudget: result.weeklyBudget,
            dailyBudget: result.dailyBudget,
            dailyCost: null,
            plan: [],
            proteinNote: ''
        };
        rcBox.className = 'bg-surface border border-brandBorder rounded-lg p-5';
        rcStatus.textContent = 'รอเลือกวัตถุดิบ';
        rcStatus.className = 'text-xs font-medium text-brandHover';
        rcMsg.textContent = 'กรอกข้อมูลร่างกายเรียบร้อยแล้ว กดปุ่มด้านล่างไปที่แท็บ "แผนอาหาร & ของต้องซื้อ" เพื่อติ๊กเลือกเนื้อสัตว์และวัตถุดิบที่คุณอยากกินเอง ระบบจะคำนวณปริมาณและต้นทุนจริงให้ทันที';
        if (!document.getElementById('tab-plan').classList.contains('hidden')) {
            renderShoppingList();
        }
        return;
    }

    lastCalc = {
        hasBudget: result.hasBudget,
        hasNutrition: true,
        emptySelection: false,
        monthDays: result.monthDays,
        monthlyFuel: result.monthlyFuel,
        monthlyBudget: result.monthlyBudget,
        weeklyBudget: result.weeklyBudget,
        dailyBudget: result.dailyBudget,
        targetKcal: result.targetKcal,
        proteinG: result.proteinG,
        dailyCost: shopping.dailyCost,
        periodCheckoutCost: shopping.periodCheckoutCost,
        periodDays,
        plan: shopping.plan,
        proteinNote: shopping.proteinNote || ''
    };

    const diff = result.dailyBudget - shopping.dailyCost;
    if (!result.hasBudget) {
        rcBox.className = 'bg-surface border border-line rounded-lg p-5';
        rcStatus.textContent = 'รอกรอกงบการเงิน';
        rcStatus.className = 'text-xs font-medium text-muted';
        rcMsg.textContent = `ต้นทุนวัตถุดิบจริงตามเป้าหมายร่างกายของคุณอยู่ที่ประมาณ ${Math.round(shopping.dailyCost)} บาท/วัน กรุณากรอกรายรับและค่าใช้จ่ายทางซ้ายเพื่อเทียบกับงบที่มี`;
    } else if (result.dailyBudget <= 0) {
        rcBox.className = 'bg-surface border border-red-300 rounded-lg p-5';
        rcStatus.textContent = 'งบไม่เพียงพอ';
        rcStatus.className = 'text-xs font-medium text-red-700';
        rcMsg.textContent = 'ค่าใช้จ่ายคงที่และเป้าหมายเงินเก็บสูงกว่าหรือเท่ากับรายรับ กรุณาปรับลดเป้าหมายเงินเก็บเพื่อให้มีงบค่าอาหารที่ใช้งานได้จริง';
    } else if (diff < 0) {
        rcBox.className = 'bg-surface border border-amber-300 rounded-lg p-5';
        rcStatus.textContent = 'เกินงบประมาณ';
        rcStatus.className = 'text-xs font-medium text-amber-700';
        rcMsg.textContent = `ต้นทุนวัตถุดิบจริงเพื่อให้ได้โปรตีน ${result.proteinG} กรัม/วัน อยู่ที่ประมาณ ${Math.round(shopping.dailyCost)} บาท/วัน ซึ่งเกินงบที่คุณมีอยู่ ${Math.round(Math.abs(diff))} บาท/วัน แนะนำให้ปรับลดสัดส่วนโปรตีนลงชั่วคราวหรือเพิ่มงบค่าอาหาร`;
    } else {
        const weeklyBudgetRounded = Math.round(result.dailyBudget * 7);
        const weeklyCostRounded = Math.round(shopping.dailyCost * 7);
        const weeklyDiffRounded = Math.round(diff * 7);
        rcBox.className = 'bg-surface border border-brandBorder rounded-lg p-5';
        rcStatus.textContent = 'ใช้งานได้จริง';
        rcStatus.className = 'text-xs font-medium text-brandHover';
        rcMsg.textContent = `งบประมาณ ${weeklyBudgetRounded.toLocaleString('th-TH')} บาท/สัปดาห์ (${Math.round(result.dailyBudget)} บาท/วัน) เพียงพอสำหรับแผนอาหารตามเป้าหมาย (ต้นทุนของจำเป็น ~${weeklyCostRounded.toLocaleString('th-TH')} บาท/สัปดาห์) เหลือส่วนต่างสัปดาห์ละประมาณ ${weeklyDiffRounded.toLocaleString('th-TH')} บาท สำหรับเครื่องปรุง ของหวาน เครื่องดื่ม หรือมื้อสลับแก้เบื่อ`;
    }

    if (!document.getElementById('tab-plan').classList.contains('hidden')) {
        renderShoppingList();
    }
}

let lastSummaryText = '';

let activeEditCalDay = null;
let selectedCalDays = new Set();
let calMultiSelectMode = false;
let calDragActive = false;
let calDragStartDay = null;
let calDidDragRange = false;

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('mouseup', () => {
        if (calDragActive) {
            calDragActive = false;
            calDragStartDay = null;
        }
    });
}

function createDefaultDayPlanObj(eatOutCount = 1) {
    return {
        eatOutCount: clampNum(eatOutCount, 0, 4, 1),
        meals: [
            { price: 50, egg: false },
            { price: 45, egg: false },
            { price: 45, egg: false },
            { price: 45, egg: false }
        ],
        drink: 0
    };
}

function ensureDayPlansMap(cal) {
    if (state.eatOutCalendarMonthKey !== cal.monthKey) {
        state.eatOutDayPlans = {};
        state.eatOutCalendarMonthKey = cal.monthKey;
    }
    if (!state.eatOutDayPlans || typeof state.eatOutDayPlans !== 'object') {
        state.eatOutDayPlans = {};
    }
}

function getOrCreateActiveDayPlan(cal, dayNum) {
    ensureDayPlansMap(cal);
    const key = String(dayNum);
    if (!state.eatOutDayPlans[key] || typeof state.eatOutDayPlans[key] !== 'object') {
        state.eatOutDayPlans[key] = createDefaultDayPlanObj(1);
    }
    const plan = state.eatOutDayPlans[key];
    if (plan.eatOutCount === undefined) {
        plan.eatOutCount = clampNum(plan.mealCount, 0, 4, 1);
    }
    if (!Array.isArray(plan.meals) || plan.meals.length < 4) {
        const def = createDefaultDayPlanObj(1).meals;
        plan.meals = def.map((m, i) => (plan.meals && plan.meals[i] ? { ...plan.meals[i] } : { ...m }));
    }
    return plan;
}

function resolveActiveDay(cal) {
    const startDay = state.monthScope === 'full' ? 1 : cal.today;
    if (activeEditCalDay && activeEditCalDay >= startDay && activeEditCalDay <= cal.daysInMonth) {
        return activeEditCalDay;
    }
    activeEditCalDay = cal.today >= startDay ? cal.today : startDay;
    return activeEditCalDay;
}

function getTargetEditDays(cal) {
    const startDay = state.monthScope === 'full' ? 1 : cal.today;
    const valid = [...selectedCalDays]
        .map(Number)
        .filter(d => Number.isInteger(d) && d >= startDay && d <= cal.daysInMonth)
        .sort((a, b) => a - b);
    if (valid.length > 0) return valid;
    const single = resolveActiveDay(cal);
    selectedCalDays = new Set([single]);
    return [single];
}

function formatSelectedDaysLabel(days, cal) {
    if (!days || days.length === 0) return '-';
    if (days.length === 1) {
        return `วันที่ ${days[0]} ${cal.monthShort} ${cal.thaiYear}${days[0] === cal.today ? ' (วันนี้)' : ''}`;
    }
    let isContiguous = true;
    for (let i = 1; i < days.length; i++) {
        if (days[i] !== days[i - 1] + 1) { isContiguous = false; break; }
    }
    if (isContiguous) {
        return `วันที่ ${days[0]}–${days[days.length - 1]} ${cal.monthShort} (${days.length} วันพร้อมกัน)`;
    }
    const preview = days.length <= 6 ? days.join(', ') : `${days.slice(0, 5).join(', ')}...`;
    return `${days.length} วันพร้อมกัน (วันที่ ${preview} ${cal.monthShort})`;
}

function toggleCalMultiSelectMode() {
    calMultiSelectMode = !calMultiSelectMode;
    renderShoppingList();
}

function clearCalMultiSelection() {
    const cal = getCalendarMonthInfo();
    const d = resolveActiveDay(cal);
    selectedCalDays = new Set([d]);
    calMultiSelectMode = false;
    renderShoppingList();
}

function selectCalDayRange(fromDay, toDay, cal) {
    const startDay = state.monthScope === 'full' ? 1 : cal.today;
    const lo = Math.max(startDay, Math.min(fromDay, toDay));
    const hi = Math.min(cal.daysInMonth, Math.max(fromDay, toDay));
    selectedCalDays = new Set();
    for (let d = lo; d <= hi; d++) selectedCalDays.add(d);
    activeEditCalDay = lo;
}

function onCalDayMouseDown(dayNum, ev) {
    const cal = getCalendarMonthInfo();
    const startDay = state.monthScope === 'full' ? 1 : cal.today;
    const d = Number(dayNum);
    if (!Number.isInteger(d) || d < startDay || d > cal.daysInMonth) return;

    if (ev && ev.shiftKey && activeEditCalDay) {
        selectCalDayRange(activeEditCalDay, d, cal);
        calDidDragRange = true;
        renderShoppingList();
        return;
    }

    if (calMultiSelectMode || (ev && (ev.ctrlKey || ev.metaKey))) {
        if (selectedCalDays.has(d) && selectedCalDays.size > 1) {
            selectedCalDays.delete(d);
        } else {
            selectedCalDays.add(d);
        }
        activeEditCalDay = d;
        calDidDragRange = true;
        renderShoppingList();
        return;
    }

    // เริ่มลากคลุมดำด้วยเมาส์
    calDragActive = true;
    calDragStartDay = d;
    calDidDragRange = false;
    activeEditCalDay = d;
    selectedCalDays = new Set([d]);
    renderShoppingList();
}

function onCalDayMouseEnter(dayNum) {
    if (!calDragActive || calDragStartDay === null) return;
    const cal = getCalendarMonthInfo();
    const d = Number(dayNum);
    if (!Number.isInteger(d)) return;
    if (d !== calDragStartDay) calDidDragRange = true;
    selectCalDayRange(calDragStartDay, d, cal);
    renderShoppingList();
}

function toggleEatOutDay(dayNum, ev) {
    if (calDidDragRange) {
        calDidDragRange = false;
        return;
    }
    const cal = getCalendarMonthInfo();
    const startDay = state.monthScope === 'full' ? 1 : cal.today;
    const d = Number(dayNum);
    if (!Number.isInteger(d) || d < startDay || d > cal.daysInMonth) return;

    if (ev && ev.shiftKey && activeEditCalDay) {
        selectCalDayRange(activeEditCalDay, d, cal);
    } else if (calMultiSelectMode || (ev && (ev.ctrlKey || ev.metaKey))) {
        if (selectedCalDays.has(d) && selectedCalDays.size > 1) {
            selectedCalDays.delete(d);
        } else {
            selectedCalDays.add(d);
        }
        activeEditCalDay = d;
    } else {
        activeEditCalDay = d;
        selectedCalDays = new Set([d]);
    }
    renderShoppingList();
}

function setActiveDayMealCount(count) {
    const cal = getCalendarMonthInfo();
    const days = getTargetEditDays(cal);
    const nextCount = clampNum(count, 0, 4, 1);
    days.forEach(d => {
        const plan = getOrCreateActiveDayPlan(cal, d);
        plan.eatOutCount = nextCount;
    });
    state.eatOutCalendarTouched = true;
    saveState();
    renderShoppingList();
}

function setActiveDayMealPrice(mealIdx, price) {
    const cal = getCalendarMonthInfo();
    const days = getTargetEditDays(cal);
    const p = clampNum(price, 0, 500, 45);
    days.forEach(d => {
        const plan = getOrCreateActiveDayPlan(cal, d);
        if (!plan.meals[mealIdx]) return;
        plan.meals[mealIdx].price = p;
        if (p <= 0) plan.meals[mealIdx].egg = false;
    });
    state.eatOutCalendarTouched = true;
    saveState();
    renderShoppingList();
}

function onActiveDayMealPriceInput(mealIdx) {
    const el = document.getElementById('in-day-meal-price-' + mealIdx);
    if (!el) return;
    const cal = getCalendarMonthInfo();
    const days = getTargetEditDays(cal);
    const p = el.value === '' ? 0 : clampNum(el.value, 0, 500, 0);
    days.forEach(d => {
        const plan = getOrCreateActiveDayPlan(cal, d);
        if (!plan.meals[mealIdx]) return;
        plan.meals[mealIdx].price = p;
        if (p <= 0) plan.meals[mealIdx].egg = false;
    });
    state.eatOutCalendarTouched = true;
    saveState();
    renderShoppingList();
}

function toggleActiveDayMealEgg(mealIdx, checkedVal) {
    const cal = getCalendarMonthInfo();
    const days = getTargetEditDays(cal);
    const isChecked = typeof checkedVal === 'boolean'
        ? checkedVal
        : Boolean(document.getElementById('in-day-meal-egg-' + mealIdx)?.checked);
    days.forEach(d => {
        const plan = getOrCreateActiveDayPlan(cal, d);
        if (!plan.meals[mealIdx]) return;
        plan.meals[mealIdx].egg = isChecked && plan.meals[mealIdx].price > 0;
    });
    state.eatOutCalendarTouched = true;
    saveState();
    renderShoppingList();
}

function onActiveDayDrinkInput() {
    const el = document.getElementById('in-day-drink');
    if (!el) return;
    const cal = getCalendarMonthInfo();
    const days = getTargetEditDays(cal);
    const drinkVal = el.value === '' ? 0 : clampNum(el.value, 0, 500, 0);
    days.forEach(d => {
        const plan = getOrCreateActiveDayPlan(cal, d);
        plan.drink = drinkVal;
    });
    state.eatOutCalendarTouched = true;
    saveState();
    renderShoppingList();
}

function copyActiveDayPlanToAllEatOut() {
    const cal = getCalendarMonthInfo();
    const startDay = state.monthScope === 'full' ? 1 : cal.today;
    const d = resolveActiveDay(cal);
    const src = getOrCreateActiveDayPlan(cal, d);
    for (let targetDay = startDay; targetDay <= cal.daysInMonth; targetDay++) {
        state.eatOutDayPlans[String(targetDay)] = {
            eatOutCount: src.eatOutCount,
            meals: src.meals.map(m => ({ price: m.price, egg: m.egg })),
            drink: src.drink
        };
    }
    state.eatOutCalendarMonthKey = cal.monthKey;
    state.eatOutCalendarTouched = true;
    saveState();
    renderShoppingList();
}

function applyEatOutCalendarPreset(preset) {
    const cal = getCalendarMonthInfo();
    const startDay = state.monthScope === 'full' ? 1 : cal.today;
    const targetMeals = clampNum(state.meals, 2, 4, 3);
    ensureDayPlansMap(cal);
    for (let d = startDay; d <= cal.daysInMonth; d++) {
        const dow = new Date(cal.year, cal.monthIndex, d).getDay(); // 0=Sun, 6=Sat
        let count = 1;
        if (preset === 'hybrid1') count = 1;
        else if (preset === 'weekdays') count = (dow >= 1 && dow <= 5) ? 1 : 2;
        else if (preset === 'all') count = targetMeals;
        else if (preset === 'none') count = 0;
        state.eatOutDayPlans[String(d)] = createDefaultDayPlanObj(count);
    }
    state.eatOutCalendarMonthKey = cal.monthKey;
    state.eatOutCalendarTouched = true;
    saveState();
    renderShoppingList();
}

function renderEatOutCalendar(eo) {
    const grid = document.getElementById('eat-cal-grid');
    if (!grid) return;
    const cal = eo.cal;
    const startDay = state.monthScope === 'full' ? 1 : cal.today;
    const targetDays = getTargetEditDays(cal);
    const targetSet = new Set(targetDays);
    const activeDay = targetDays[0];
    const isMulti = targetDays.length > 1;
    const eggPrice = clampNum(state.eatEggPrice, 0, 100, 10);

    const multiBtn = document.getElementById('eat-cal-multi-btn');
    if (multiBtn) {
        multiBtn.textContent = calMultiSelectMode ? 'กำลังเลือกหลายวัน (กดเพื่อปิด)' : 'เลือกหลายวัน (มือถือ/คลิกหลายวัน)';
        multiBtn.className = calMultiSelectMode
            ? 'px-2.5 py-1 rounded border border-brand bg-brand text-white font-semibold transition'
            : 'px-2.5 py-1 rounded border border-line bg-surface text-muted hover:text-ink transition';
    }

    const titleEl = document.getElementById('eat-cal-title');
    if (titleEl) {
        titleEl.textContent = `ปฏิทินเดือน${cal.monthName} ${cal.thaiYear} (คลิกหรือลากคลุมหลายวันเพื่อตั้งราคาพร้อมกัน)`;
    }
    const counterEl = document.getElementById('eat-cal-counter');
    if (counterEl) {
        counterEl.textContent = `สรุปรายเดือน (${eo.totalActiveDays} วัน): กินร้าน ${eo.totalEatOutMeals} มื้อ (${formatMoney(eo.monthlyTotal)}) · ทำกินเอง ${eo.totalCookMeals} มื้อ`;
    }

    let html = '';
    for (let i = 0; i < cal.firstWeekday; i++) {
        html += '<div></div>';
    }
    for (let d = 1; d <= cal.daysInMonth; d++) {
        const isPast = d < startDay;
        const isToday = d === cal.today;
        const isSelected = !isPast && targetSet.has(d);
        const detail = eo.perDayDetails && eo.perDayDetails[String(d)];

        if (isPast) {
            html += `<div class="py-1.5 px-1 rounded-md border border-line/50 bg-canvas text-center opacity-40 select-none">
                <div class="text-xs font-medium text-muted tabular">${d}</div>
                <div class="text-[9px] text-muted">ผ่านแล้ว</div>
            </div>`;
        } else {
            const eatCount = detail ? detail.eatOutCount : 1;
            const cookCount = detail ? detail.cookMealCount : 2;
            const dayTotal = detail ? Math.round(detail.total) : 50;
            const cls = isSelected
                ? 'border-brand bg-blue-100/80 text-brandHover font-semibold ring-2 ring-brand'
                : (eatCount > 0
                    ? 'border-brandBorder bg-brandSoft text-brandHover font-semibold'
                    : 'border-line bg-surface text-ink hover:border-brandBorder');
            const todayRing = !isSelected && isToday ? ' ring-1 ring-brand/60' : '';
            let subLine = 'ทำเองล้วน';
            if (eatCount > 0 && cookCount > 0) {
                subLine = `ร้าน${eatCount}·เอง${cookCount} (${dayTotal}฿)`;
            } else if (eatCount > 0) {
                subLine = `ร้าน${eatCount}มื้อ (${dayTotal}฿)`;
            }
            html += `<button type="button" id="cal-day-${d}" onmousedown="onCalDayMouseDown(${d}, event)" onmouseenter="onCalDayMouseEnter(${d})" onclick="toggleEatOutDay(${d}, event)" class="py-1.5 px-1 rounded-md border ${cls}${todayRing} text-center transition cursor-pointer select-none">
                <div class="text-xs tabular">${d}${isToday ? '<span class="text-[9px] font-normal ml-0.5">วันนี้</span>' : ''}</div>
                <div class="text-[9px] leading-tight mt-0.5 tabular">${subLine}</div>
            </button>`;
        }
    }
    grid.innerHTML = html;

    // Render Per-Day Hybrid Meal Planner Panel (Supports Single Day & Multi-Day Batch Apply!)
    const detail = (eo.perDayDetails && eo.perDayDetails[String(activeDay)]) || {
        eatOutCount: 1,
        cookMealCount: Math.max(0, eo.targetMealsPerDay - 1),
        meals: createDefaultDayPlanObj(1).meals.slice(0, 1),
        drink: 0,
        total: 50
    };

    const titleEditor = document.getElementById('cal-editor-title');
    if (titleEditor) {
        titleEditor.textContent = isMulti
            ? `กำลังแก้พร้อมกัน ${formatSelectedDaysLabel(targetDays, cal)}`
            : `แผนอาหารเฉพาะ${formatSelectedDaysLabel(targetDays, cal)}`;
    }
    const hintEditor = document.getElementById('cal-editor-hint');
    if (hintEditor) {
        hintEditor.textContent = isMulti
            ? `กดเลือกจำนวนมื้อหรือราคา (40฿ / 50฿ / +ไข่) ด้านล่าง จะอัปเดตทั้ง ${targetDays.length} วันที่คลุมไว้พร้อมกันทันที`
            : 'ลากเมาส์คลุมหลายวันบนปฏิทิน หรือ Shift+คลิก เพื่อตั้งราคาพร้อมกันทีเดียวได้เลย';
    }
    const clearSelBtn = document.getElementById('day-clear-selection-btn');
    if (clearSelBtn) {
        clearSelBtn.classList.toggle('hidden', !isMulti);
    }

    [0, 1, 2, 3, 4].forEach(c => {
        const b = document.getElementById('day-meal-count-' + c);
        if (!b) return;
        b.className = detail.eatOutCount === c
            ? 'px-2.5 py-1 rounded border border-brandBorder bg-brandSoft text-brandHover font-semibold transition'
            : 'px-2.5 py-1 rounded border border-line bg-surface text-muted hover:text-ink transition';
    });

    const totalBadge = document.getElementById('cal-day-total-badge');
    if (totalBadge) {
        if (detail.eatOutCount === 0) {
            totalBadge.textContent = `วันที่ ${activeDay}: ทำกินเอง ${detail.cookMealCount} มื้อ (0 ฿)`;
        } else if (detail.cookMealCount > 0) {
            totalBadge.textContent = `กินร้าน ${detail.eatOutCount} มื้อ (${Math.round(detail.total)} ฿) + ทำเอง ${detail.cookMealCount} มื้อ`;
        } else {
            totalBadge.textContent = `กินร้าน ${detail.eatOutCount} มื้อ (${Math.round(detail.total)} ฿)`;
        }
    }

    const cookNotice = document.getElementById('day-cook-notice');
    const eatBody = document.getElementById('day-eatout-body');
    if (cookNotice) cookNotice.classList.toggle('hidden', detail.eatOutCount > 0);
    if (eatBody) eatBody.classList.toggle('hidden', detail.eatOutCount === 0);

    if (detail.eatOutCount === 0) return;

    const drinkInput = document.getElementById('in-day-drink');
    if (drinkInput && document.activeElement !== drinkInput) {
        drinkInput.value = detail.drink > 0 ? detail.drink : '';
    }

    const mealsGrid = document.getElementById('day-meals-grid');
    if (mealsGrid) {
        mealsGrid.innerHTML = detail.meals.map((m, idx) => {
            const p = clampNum(m.price, 0, 500, 45);
            const hasEgg = p > 0 && Boolean(m.egg);
            const sub = p + (hasEgg ? eggPrice : 0);
            const qBtns = [40, 45, 50, 55, 60].map(q => {
                const on = p === q;
                const c = on
                    ? 'border-brandBorder bg-brandSoft text-brandHover font-semibold'
                    : 'border-line bg-surface text-muted hover:text-ink';
                return `<button type="button" onclick="setActiveDayMealPrice(${idx}, ${q})" class="px-2 py-0.5 rounded border ${c} text-[11px] transition">${q}฿</button>`;
            }).join('');
            return `
                <div class="border border-line bg-surface rounded-md p-2.5 space-y-2">
                    <div class="flex items-center justify-between gap-1">
                        <span class="text-xs font-semibold text-ink">มื้อกินร้านที่ ${idx + 1}</span>
                        <span class="text-xs font-semibold text-brandHover tabular">${sub} ฿</span>
                    </div>
                    <div class="flex flex-wrap gap-1">${qBtns}</div>
                    <div class="flex items-center justify-between gap-2 pt-0.5">
                        <input id="in-day-meal-price-${idx}" type="number" min="0" max="500" step="5" value="${p}" oninput="onActiveDayMealPriceInput(${idx})"
                            class="w-20 rounded border border-line bg-surface px-2 py-1 text-xs text-ink tabular focus:outline-none focus:border-brand transition" placeholder="ราคา">
                        <label class="inline-flex items-center gap-1.5 text-[11px] text-ink cursor-pointer select-none">
                            <input id="in-day-meal-egg-${idx}" type="checkbox" ${hasEgg ? 'checked' : ''} onchange="toggleActiveDayMealEgg(${idx}, this.checked)"
                                class="rounded border-line text-brand focus:ring-brand">
                            <span>+ไข่ (${eggPrice}฿)</span>
                        </label>
                    </div>
                </div>
            `;
        }).join('');
    }
}

function onCombineModesToggle() {
    const el = document.getElementById('in-combine-modes');
    state.combineModes = el ? Boolean(el.checked) : true;
    saveState();
    renderShoppingList();
}

function copyPlanSummary() {
    if (!lastSummaryText) return;
    const btn = document.getElementById('summary-copy-btn');
    const setCopied = () => {
        if (!btn) return;
        btn.textContent = 'คัดลอกแล้ว';
        setTimeout(() => { btn.textContent = 'คัดลอกสรุป'; }, 1800);
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(lastSummaryText).then(setCopied).catch(() => {});
    } else {
        setCopied();
    }
}

function buildSurvivalAndSavingsAdvice({ hasBudget, activeDays, foodBudget, totalPlanCost, dailyBudget, savings, isCombined }) {
    if (!hasBudget) return [];
    const advice = [];
    const diff = foodBudget - totalPlanCost;
    const comfortableDaily = 110; // เกณฑ์กินดีอยู่ดีไม่ฝืนเกินไปในไทย (ครบโปรตีน สลับเมนูได้)
    const comfortableTotal = Math.max(totalPlanCost, comfortableDaily * activeDays);
    const currentSavings = Number(savings) > 0 ? Number(savings) : 0;

    if (diff < 0) {
        const deficit = Math.ceil(Math.abs(diff));
        const comfortNeed = Math.ceil(Math.max(deficit, comfortableTotal - foodBudget));

        if (currentSavings > 0) {
            if (currentSavings >= comfortNeed && comfortNeed > deficit) {
                advice.push(
                    `ปรับเงินเก็บเพื่อไม่ให้ฝืน: ตอนนี้ตั้งเงินเก็บไว้ ${formatMoney(currentSavings)} แต่งบอาหารขาดอยู่ ${formatMoney(deficit)} — ลดเงินเก็บลงขั้นต่ำ ${formatMoney(deficit)} (เหลือเก็บ ${formatMoney(currentSavings - deficit)}) เพื่อให้พอดีแผนนี้ หรือลดลง ${formatMoney(comfortNeed)} (เหลือเก็บ ${formatMoney(currentSavings - comfortNeed)}) เพื่อให้งบอยู่ที่ ~${comfortableDaily} ฿/วัน กินดีอยู่ดีไม่เครียด`
                );
            } else if (currentSavings >= deficit) {
                advice.push(
                    `ปรับเงินเก็บให้พออยู่รอด: ตอนนี้ตั้งเงินเก็บไว้ ${formatMoney(currentSavings)} แต่งบอาหารขาดอยู่ ${formatMoney(deficit)} — แนะนำลดเงินเก็บลงมา ${formatMoney(deficit)} (เหลือเก็บ ${formatMoney(currentSavings - deficit)}) จะทำให้แผนนี้พอดีงบและอยู่รอดได้จริงโดยไม่ฝืน`
                );
            } else {
                const stillShort = deficit - currentSavings;
                advice.push(
                    `ปรับเงินเก็บชั่วคราว: แม้จะลดเงินเก็บทั้งหมด ${formatMoney(currentSavings)} ลงเป็น 0 ฿ งบก็ยังขาดอีก ${formatMoney(stillShort)} — แนะนำพักการเก็บเงินชั่วคราวและลดค่าอาหารลงให้ได้วันละ ~${Math.ceil(stillShort / activeDays)} ฿`
                );
            }
        } else {
            advice.push(
                `งบอาหารขาดอยู่ ${formatMoney(deficit)} (ยังไม่ได้ตั้งเงินเก็บให้ลดได้) — จำเป็นต้องลดค่าอาหารลงเฉลี่ยวันละ ~${Math.ceil(deficit / activeDays)} ฿ หรือหารายได้เสริม/ลดค่าใช้จ่ายคงที่`
            );
        }

        if (isCombined) {
            advice.push('วิธีคุมให้อยู่ในวงเงิน: หากทำกินเองอยู่แล้ว ให้ลดจำนวนมื้อซื้อข้าวกินตามร้านลงเหลือเฉพาะมื้อที่จำเป็น (เช่น มื้อกลางวันวันทำงาน) หรือเลือกจานธรรมดา 40–45 ฿ งดเพิ่มไข่ในวันปกติ');
        } else if (state.planMode === 'eatout') {
            advice.push('วิธีอยู่รอดในวงเงินเดิม: ปรับลดราคาต่อจานเป็นธรรมดา 40–45 ฿ ลดความถี่การเพิ่มไข่ หรือสลับหุงข้าว+ไข่ไก่ทำกินเองในมื้อเย็นจะช่วยประหยัดได้วันละ 30–60 ฿');
        } else {
            advice.push('วิธีอยู่รอดในวงเงินเดิม: เน้นวัตถุดิบโปรตีนคุ้มราคา เช่น อกไก่ ไข่ไก่ยกแผง ปลากระป๋อง และข้าวสารยกถุง (ของแห้ง/ไข่ยกแผงที่ซื้อรอบนี้สามารถเก็บกินต่อสัปดาห์หน้าได้)');
        }
    } else if (dailyBudget < 100 && currentSavings > 0) {
        const extraForComfort = Math.min(currentSavings, Math.ceil((comfortableDaily * activeDays) - foodBudget));
        advice.push(
            `คำแนะนำเพื่อกินดีอยู่ดีไม่ฝืนเกินไป: แผนนี้พออยู่รอดได้ แต่งบเฉลี่ย ${Math.round(dailyBudget)} ฿/วัน ค่อนข้างตึง หากรู้สึกเบื่อหรือฝืนเกินไป แนะนำลดเงินเก็บลงมาอีกประมาณ ${formatMoney(extraForComfort)} (จาก ${formatMoney(currentSavings)} เหลือ ${formatMoney(currentSavings - extraForComfort)}) เพื่อเพิ่มงบอาหารเป็น ~${comfortableDaily} ฿/วัน จะช่วยให้กินครบหมู่และคุมแผนได้ต่อเนื่องระยะยาว`
        );
        advice.push('วิธีประคองงบให้สบายขึ้น: ซื้อของสดรอบละ 7 วันเพื่อไม่ให้เน่าเสีย และกันเงินคงเหลือไว้สำหรับมื้ออร่อยสลับแก้เบื่อสัปดาห์ละ 1–2 มื้อ');
    } else {
        const dailyCap = totalPlanCost > 0 ? Math.round(totalPlanCost / activeDays) : Math.round(dailyBudget);
        advice.push(
            `สัดส่วนเงินเก็บและค่าอาหารสมดุลดีมาก: เงินเก็บ ${formatMoney(currentSavings)} ไม่ตึงจนเกินไป และยังมีงบค่าอาหารเฉลี่ย ${Math.round(dailyBudget)} ฿/วัน เพียงพอให้กินดีอยู่ดีครบหมู่`
        );
        advice.push(
            `วิธีรักษาวินัยให้รอดครบ ${activeDays} วัน: คุมค่าใช้จ่ายอาหารให้อยู่ราว ${dailyCap} ฿/วัน และกันเงินเหลือสุทธิ +${formatMoney(diff)} ไว้เป็นงบสำรองฉุกเฉินหรือเก็บออมเพิ่มปลายเดือน`
        );
    }

    return advice;
}

function renderPlanSummary(ctx) {
    const titleEl = document.getElementById('summary-title');
    const subEl = document.getElementById('summary-subtitle');
    const badgeEl = document.getElementById('summary-status-badge');
    const stripEl = document.getElementById('summary-money-strip');
    const bulletsEl = document.getElementById('summary-bullets');
    if (!titleEl || !bulletsEl) return;

    const cal = getCalendarMonthInfo();
    const activeDays = state.monthScope === 'full' ? cal.daysInMonth : cal.remainingDays;
    const rangeLabel = state.monthScope === 'full'
        ? `เต็มเดือน${cal.monthName} (${cal.daysInMonth} วัน)`
        : `${cal.today}–${cal.endOfMonthLabel} (เหลือ ${cal.remainingDays} วัน)`;
    const combineOn = state.combineModes !== false;
    const modeLabel = combineOn
        ? 'รวมวงเงิน ทำกินเอง + กินตามร้าน'
        : (state.planMode === 'eatout' ? 'เฉพาะโหมดซื้อข้าวกินตามร้าน' : 'เฉพาะโหมดซื้อวัตถุดิบทำกินเอง');

    titleEl.textContent = `สรุปแผนภาพรวมของคุณ (${modeLabel})`;
    subEl.textContent = `อ้างอิงปฏิทินจริง: วันนี้ ${cal.todayLabel} · ช่วงคำนวณ ${rangeLabel}`;

    const bullets = [];
    let badgeText = 'รอข้อมูล';
    let badgeClass = 'text-xs font-medium text-muted bg-canvas border border-line px-2.5 py-0.5 rounded-full';

    // คำนวณยอดทั้ง 2 โหมดในช่วงวันจริงเดียวกัน: นำมื้อทำกินเองจริง (effectiveCookDays) + มื้อกินตามร้านจริงมารวมในวงเงินเดียวกัน
    const eoLive = ctx.eo || computeEatingOutPlan(state, lastCalc);
    renderEatOutCalendar(eoLive);
    const hasCookSelection = Boolean(lastCalc.hasNutrition && lastCalc.plan && !lastCalc.emptySelection && lastCalc.plan.length > 0);
    const cookDaysToCalc = eoLive.effectiveCookDays;
    let cookCostActiveDays = 0;
    let cookStoresList = '';
    if (hasCookSelection && cookDaysToCalc > 0) {
        const cookPeriodPlan = computeShoppingPlan(computeBudgetAndNutrition(state), priceData, getActiveStoresParam(), state.selectedProteins, state.selectedExtras, cookDaysToCalc);
        if (cookPeriodPlan && !cookPeriodPlan.emptySelection) {
            cookCostActiveDays = cookPeriodPlan.periodCheckoutCost || 0;
            cookStoresList = [...new Set((cookPeriodPlan.plan || []).map(i => i.store))].join(', ');
        }
    }

    let treatTotalActive = 0;
    let treatCountActive = 0;
    const activeStoresForSum = getActiveStoresParam();
    getDessertItems().forEach(item => {
        const q = Number(state.dessertPicks[item.id]) || 0;
        if (q > 0) {
            const best = getEffectiveStorePrice(item, activeStoresForSum);
            if (best) {
                treatTotalActive += best.price * q;
                treatCountActive += q;
            }
        }
    });

    if (combineOn) {
        const fuelVal = lastCalc.monthlyFuel || 0;
        const eatOutCost = eoLive.monthlyTotal;
        const cookWithTreats = cookCostActiveDays + (hasCookSelection ? treatTotalActive : 0);
        const combinedTotal = cookWithTreats + eatOutCost;
        const combinedDiff = eoLive.monthlyBudget - combinedTotal;

        stripEl.classList.remove('hidden');
        document.getElementById('sum-food-budget').textContent = eoLive.hasBudget ? formatMoney(eoLive.monthlyBudget) : '-';
        document.getElementById('sum-fuel-cost').textContent = fuelVal > 0 ? formatMoney(fuelVal) : '0 ฿';
        document.getElementById('sum-plan-cost-label').textContent = `ยอดรวมทั้งหมด (${activeDays} วัน)`;
        document.getElementById('sum-plan-cost').textContent = formatMoney(combinedTotal);

        const netBox = document.getElementById('sum-net-box');
        const netLabel = document.getElementById('sum-net-label');
        const netVal = document.getElementById('sum-net-val');

        const extraDeductNotes = [];
        if (state.internet > 0) extraDeductNotes.push(`เน็ต ${formatMoney(state.internet)}`);
        if (state.debt > 0) extraDeductNotes.push(`หนี้/ผ่อน ${formatMoney(state.debt)}`);
        if (state.oneOffExpense > 0) extraDeductNotes.push(`เฉพาะเดือนนี้${state.oneOffNote ? ` (${state.oneOffNote})` : ''} ${formatMoney(state.oneOffExpense)}`);
        if (fuelVal > 0) extraDeductNotes.push(`น้ำมัน ~${formatMoney(fuelVal)}`);
        const deductSuffix = extraDeductNotes.length > 0 ? ` · หัก ${extraDeductNotes.join(', ')} แล้ว` : '';

        if (!eoLive.hasBudget) {
            badgeText = 'รอกรอกงบ';
            netBox.className = 'border border-line rounded-md p-2.5 bg-canvas';
            netLabel.className = 'text-[11px] text-muted';
            netLabel.textContent = 'เงินคงเหลือสุทธิ';
            netVal.className = 'text-sm font-bold text-muted tabular mt-0.5';
            netVal.textContent = '-';
            bullets.push('ยังไม่ได้กรอกรายรับ — กลับไปแท็บ "คำนวณงบ & เป้าหมาย" เพื่อกรอกรายรับ ค่าใช้จ่ายคงที่ ค่าเน็ต หนี้/ผ่อน และค่าน้ำมัน เพื่อดูว่ายอดรวมทั้ง 2 โหมดอยู่ในวงเงินหรือไม่');
        } else if (combinedDiff >= 0) {
            badgeText = combinedDiff >= 300 ? 'อยู่ในวงเงิน · อยู่รอดสบาย' : 'อยู่ในวงเงิน · พอดีงบ';
            badgeClass = 'text-xs font-medium text-brandHover bg-brandSoft border border-brandBorder px-2.5 py-0.5 rounded-full';
            netBox.className = 'border border-brandBorder rounded-md p-2.5 bg-brandSoft';
            netLabel.className = 'text-[11px] text-brand font-medium';
            netLabel.textContent = 'เงินคงเหลือสุทธิ';
            netVal.className = 'text-sm font-bold text-brandHover tabular mt-0.5';
            netVal.textContent = '+' + formatMoney(combinedDiff);
            bullets.push(`งบค่าอาหารที่มี ${formatMoney(eoLive.monthlyBudget)} สำหรับ ${activeDays} วัน (เฉลี่ย ${Math.round(eoLive.dailyBudget)} ฿/วัน${deductSuffix})`);
            bullets.push(`สรุปผล: ยอดรวมทั้งหมด ${formatMoney(combinedTotal)} อยู่ในวงเงิน และเหลือเงินสุทธิ ${formatMoney(combinedDiff)}`);
        } else {
            badgeText = 'เกินวงเงิน';
            badgeClass = 'text-xs font-medium text-amber-700 bg-amber-50 border border-amber-300 px-2.5 py-0.5 rounded-full';
            netBox.className = 'border border-amber-300 rounded-md p-2.5 bg-amber-50/40';
            netLabel.className = 'text-[11px] text-amber-700 font-medium';
            netLabel.textContent = 'เกินวงเงินอยู่';
            netVal.className = 'text-sm font-bold text-amber-700 tabular mt-0.5';
            netVal.textContent = formatMoney(combinedDiff);
            bullets.push(`งบค่าอาหารที่มี ${formatMoney(eoLive.monthlyBudget)} แต่ยอดรวมทั้ง 2 โหมดอยู่ที่ ${formatMoney(combinedTotal)} (เกินวงเงิน ${formatMoney(Math.abs(combinedDiff))}) — แนะนำปรับลดจำนวนมื้อกินตามร้าน หรือเอาติ๊ก "รวมยอดทำกินเอง + กินตามร้าน" ออกหากต้องการดูแยกทีละโหมด`);
        }

        const cookBreakdown = hasCookSelection && eoLive.totalCookMeals > 0
            ? `ทำกินเองตลอด ${activeDays} วัน (${eoLive.totalCookMeals} มื้อ) = ${formatMoney(cookCostActiveDays)} (${cookStoresList})${treatCountActive > 0 ? ` + ของหวาน/น้ำ ${formatMoney(treatTotalActive)}` : ''}`
            : (eoLive.totalCookMeals === 0 ? 'ทำกินเอง 0 มื้อ (0 ฿)' : `ทำกินเอง ${eoLive.totalCookMeals} มื้อ (ยังไม่ได้เลือกวัตถุดิบ)`);
        const eatBreakdown = `กินตามร้านตลอด ${activeDays} วัน (${eoLive.totalEatOutMeals} มื้อ) = ${formatMoney(eatOutCost)}`;
        bullets.push(`รายละเอียดยอดรวมรายเดือน (${activeDays} วัน): ${cookBreakdown} + ${eatBreakdown} = รวม ${formatMoney(combinedTotal)}`);
        if (lastCalc.hasNutrition && lastCalc.targetKcal) {
            bullets.push(`เป้าหมายร่างกายของคุณ: ~${Math.round(lastCalc.targetKcal).toLocaleString('th-TH')} kcal/วัน · โปรตีน ${lastCalc.proteinG} g/วัน`);
        }
    } else if (ctx.mode === 'eatout') {
        const eo = ctx.eo;
        const fuelVal = lastCalc.monthlyFuel || 0;
        stripEl.classList.remove('hidden');
        document.getElementById('sum-food-budget').textContent = eo.hasBudget ? formatMoney(eo.monthlyBudget) : '-';
        document.getElementById('sum-fuel-cost').textContent = fuelVal > 0 ? formatMoney(fuelVal) : '0 ฿';
        document.getElementById('sum-plan-cost-label').textContent = `ค่าข้าวตามร้าน (${eo.monthDays} วัน)`;
        document.getElementById('sum-plan-cost').textContent = formatMoney(eo.monthlyTotal);

        const netBox = document.getElementById('sum-net-box');
        const netLabel = document.getElementById('sum-net-label');
        const netVal = document.getElementById('sum-net-val');

        if (!eo.hasBudget) {
            badgeText = 'รอกรอกงบ';
            netBox.className = 'border border-line rounded-md p-2.5 bg-canvas';
            netLabel.className = 'text-[11px] text-muted';
            netLabel.textContent = 'เงินคงเหลือสุทธิ';
            netVal.className = 'text-sm font-bold text-muted tabular mt-0.5';
            netVal.textContent = '-';
            bullets.push('ยังไม่ได้กรอกรายรับ — กลับไปแท็บ "คำนวณงบ & เป้าหมาย" เพื่อกรอกรายรับ ค่าใช้จ่ายคงที่ และค่าน้ำมัน ระบบจะสรุปว่าอยู่รอดครบเดือนไหมทันที');
        } else if (eo.monthlyDiff >= 0) {
            badgeText = eo.monthlyDiff >= 300 ? 'ผ่านเกณฑ์ · อยู่รอดสบาย' : 'ผ่านเกณฑ์ · พอดีงบ';
            badgeClass = 'text-xs font-medium text-brandHover bg-brandSoft border border-brandBorder px-2.5 py-0.5 rounded-full';
            netBox.className = 'border border-brandBorder rounded-md p-2.5 bg-brandSoft';
            netLabel.className = 'text-[11px] text-brand font-medium';
            netLabel.textContent = 'เงินคงเหลือสุทธิ';
            netVal.className = 'text-sm font-bold text-brandHover tabular mt-0.5';
            netVal.textContent = '+' + formatMoney(eo.monthlyDiff);
            bullets.push(`งบค่าอาหารที่มี ${formatMoney(eo.monthlyBudget)} สำหรับ ${eo.monthDays} วัน (เฉลี่ย ${Math.round(eo.dailyBudget)} ฿/วัน${fuelVal > 0 ? ` · หักค่าน้ำมันแล้ว ~${formatMoney(fuelVal)}` : ''})`);
            bullets.push(`สรุปผล: อยู่รอดครบ ${eo.monthDays} วัน และเหลือเงินเก็บเพิ่มอีก ${formatMoney(eo.monthlyDiff)}`);
        } else {
            badgeText = 'เกินงบประมาณ';
            badgeClass = 'text-xs font-medium text-amber-700 bg-amber-50 border border-amber-300 px-2.5 py-0.5 rounded-full';
            netBox.className = 'border border-amber-300 rounded-md p-2.5 bg-amber-50/40';
            netLabel.className = 'text-[11px] text-amber-700 font-medium';
            netLabel.textContent = 'ขาดงบประมาณ';
            netVal.className = 'text-sm font-bold text-amber-700 tabular mt-0.5';
            netVal.textContent = formatMoney(eo.monthlyDiff);
            bullets.push(`งบค่าอาหารที่มี ${formatMoney(eo.monthlyBudget)} แต่ค่าข้าวรวม ${formatMoney(eo.monthlyTotal)} (เกินงบ ${formatMoney(Math.abs(eo.monthlyDiff))})`);
            if (eo.smartMixHint) bullets.push(eo.smartMixHint);
        }

        const drinkText = eo.drinkPerDay > 0 ? ` + น้ำ ${eo.drinkPerDay} ฿` : '';
        bullets.push(`สิ่งที่ต้องคุมทุกวัน: ${eo.mealBreakdownText}${drinkText} = ไม่เกิน ${Math.round(eo.dailyTotal)} ฿/วัน`);
        if (lastCalc.hasNutrition && lastCalc.targetKcal) {
            bullets.push(`เทียบเป้าหุ่นของคุณ: แผนข้าวร้านได้ ~${eo.estDailyKcal.toLocaleString('th-TH')} kcal / โปรตีน ~${eo.estDailyProtein} g (เป้าของคุณ ${Math.round(lastCalc.targetKcal).toLocaleString('th-TH')} kcal / โปรตีน ${lastCalc.proteinG} g)`);
        }
    } else {
        const fuelVal = lastCalc.monthlyFuel || 0;
        const hasPlan = Boolean(lastCalc.hasNutrition && lastCalc.plan && !lastCalc.emptySelection && lastCalc.plan.length > 0);
        const treatTotal = ctx.treatTotal || 0;
        const treatCount = ctx.treatCount || 0;
        const budgetTotal = ctx.budgetTotal || 0;
        const foodCost = ctx.costTotal || 0;
        const grandCost = foodCost + treatTotal;
        const netLeft = budgetTotal - grandCost;
        const periodLabel = ctx.labelText || '';

        if (lastCalc.hasBudget || hasPlan) {
            stripEl.classList.remove('hidden');
            document.getElementById('sum-food-budget').textContent = lastCalc.hasBudget ? formatMoney(budgetTotal) : '-';
            document.getElementById('sum-fuel-cost').textContent = fuelVal > 0 ? `${formatMoney(fuelVal)} (${activeDays} วัน)` : '0 ฿';
            document.getElementById('sum-plan-cost-label').textContent = `ยอดจ่ายจริง (${periodLabel})`;
            document.getElementById('sum-plan-cost').textContent = hasPlan ? formatMoney(grandCost) : '-';

            const netBox = document.getElementById('sum-net-box');
            const netLabel = document.getElementById('sum-net-label');
            const netVal = document.getElementById('sum-net-val');

            if (!lastCalc.hasBudget || !hasPlan) {
                netBox.className = 'border border-line rounded-md p-2.5 bg-canvas';
                netLabel.className = 'text-[11px] text-muted';
                netLabel.textContent = 'เงินคงเหลือสุทธิ';
                netVal.className = 'text-sm font-bold text-muted tabular mt-0.5';
                netVal.textContent = '-';
            } else if (netLeft >= 0) {
                badgeText = 'ผ่านเกณฑ์ · พอซื้อครบ';
                badgeClass = 'text-xs font-medium text-brandHover bg-brandSoft border border-brandBorder px-2.5 py-0.5 rounded-full';
                netBox.className = 'border border-brandBorder rounded-md p-2.5 bg-brandSoft';
                netLabel.className = 'text-[11px] text-brand font-medium';
                netLabel.textContent = 'เงินคงเหลือสุทธิ';
                netVal.className = 'text-sm font-bold text-brandHover tabular mt-0.5';
                netVal.textContent = '+' + formatMoney(netLeft);
            } else {
                badgeText = 'เกินงบประมาณ';
                badgeClass = 'text-xs font-medium text-amber-700 bg-amber-50 border border-amber-300 px-2.5 py-0.5 rounded-full';
                netBox.className = 'border border-amber-300 rounded-md p-2.5 bg-amber-50/40';
                netLabel.className = 'text-[11px] text-amber-700 font-medium';
                netLabel.textContent = 'ขาดงบประมาณ';
                netVal.className = 'text-sm font-bold text-amber-700 tabular mt-0.5';
                netVal.textContent = formatMoney(netLeft);
            }
        } else {
            stripEl.classList.add('hidden');
        }

        if (!lastCalc.hasNutrition) {
            badgeText = 'รอข้อมูลร่างกาย';
            bullets.push('กรอกข้อมูลร่างกายและเป้าหมายในแท็บ "คำนวณงบ & เป้าหมาย" เพื่อคำนวณปริมาณวัตถุดิบที่ต้องซื้อ หรือสลับไป "โหมดซื้อข้าวกินตามร้าน" ด้านบนหากต้องการคิดค่าข้าวต่อมื้อทันที');
        } else if (!hasPlan) {
            badgeText = 'รอเลือกวัตถุดิบ';
            badgeClass = 'text-xs font-medium text-brandHover bg-brandSoft border border-brandBorder px-2.5 py-0.5 rounded-full';
            bullets.push('กดปุ่ม + ด้านล่างเพื่อเลือกเนื้อสัตว์ ข้าว ไข่ ผัก หรือเครื่องปรุงที่คุณอยากซื้อ ระบบจะสรุปจำนวนแพ็คและยอดจ่ายจริงหน้าแคชเชียร์ให้ทันที');
        } else {
            const storesUsed = [...new Set(lastCalc.plan.map(i => i.store))].join(', ');
            bullets.push(`แผนซื้อของ (${periodLabel}): วัตถุดิบ ${lastCalc.plan.length} รายการ ที่ ${storesUsed} ยอดจ่ายจริงหน้าแคชเชียร์ ${formatMoney(foodCost)}${treatCount > 0 ? ` + ของหวาน/เครื่องดื่ม ${treatCount} ชิ้น (${formatMoney(treatTotal)}) = รวม ${formatMoney(grandCost)}` : ''}`);
            if (lastCalc.hasBudget) {
                bullets.push(netLeft >= 0
                    ? `สรุปผล: งบ ${formatMoney(budgetTotal)} พอซื้อครบทุกรายการ และยังเหลือเงินสุทธิ ${formatMoney(netLeft)}`
                    : `สรุปผล: ยอดซื้อจริงเกินงบรอบนี้อยู่ ${formatMoney(Math.abs(netLeft))} (หมายเหตุ: ของแห้ง/ไข่ยกแผงที่ซื้อรอบนี้สามารถเก็บไว้กินข้ามสัปดาห์ได้)`);
            } else {
                bullets.push('กรอกรายรับในแท็บแรกเพื่อให้ระบบเทียบยอดซื้อจริงกับงบประมาณของคุณ');
            }
            if (lastCalc.targetKcal) {
                bullets.push(`เป้าหมายโภชนาการ: ~${Math.round(lastCalc.targetKcal).toLocaleString('th-TH')} kcal/วัน · โปรตีน ${lastCalc.proteinG} g/วัน`);
            }
        }
    }

    badgeEl.textContent = badgeText;
    badgeEl.className = badgeClass;
    bulletsEl.innerHTML = bullets.map(b => `<li>${escapeHtml(b)}</li>`).join('');

    // Render Survival & Savings Adjustment Coach Box
    const coachBox = document.getElementById('summary-coach-box');
    const coachList = document.getElementById('summary-coach-list');
    let coachAdvice = [];
    if (coachBox && coachList) {
        let evalFoodBudget = eoLive.monthlyBudget;
        let evalPlanCost = 0;
        let evalDays = activeDays;
        let evalDailyBudget = eoLive.dailyBudget;
        if (combineOn) {
            evalPlanCost = cookCostActiveDays + (hasCookSelection ? treatTotalActive : 0) + eoLive.monthlyTotal;
        } else if (ctx.mode === 'eatout') {
            evalPlanCost = eoLive.monthlyTotal;
        } else {
            evalDays = getPlanPeriodDays();
            evalFoodBudget = ctx.budgetTotal || 0;
            evalPlanCost = (ctx.costTotal || 0) + (ctx.treatTotal || 0);
            evalDailyBudget = lastCalc.dailyBudget || 0;
        }
        coachAdvice = buildSurvivalAndSavingsAdvice({
            hasBudget: Boolean(lastCalc.hasBudget),
            activeDays: evalDays,
            foodBudget: evalFoodBudget,
            totalPlanCost: evalPlanCost,
            dailyBudget: evalDailyBudget,
            savings: state.savings || 0,
            isCombined: combineOn
        });
        if (coachAdvice.length > 0) {
            coachBox.classList.remove('hidden');
            coachList.innerHTML = coachAdvice.map(a => `<li>${escapeHtml(a)}</li>`).join('');
        } else {
            coachBox.classList.add('hidden');
            coachList.innerHTML = '';
        }
    }

    lastSummaryText = `${titleEl.textContent}\n${subEl.textContent}\nสถานะ: ${badgeText}\n`
        + bullets.map(b => `- ${b}`).join('\n')
        + (coachAdvice.length > 0 ? '\nคำแนะนำ:\n' + coachAdvice.map(a => `- ${a}`).join('\n') : '');
}

function renderEatOutPlan() {
    const eo = computeEatingOutPlan(state, lastCalc);
    renderEatOutControlsUI();
    renderEatOutCalendar(eo);
    const periodRangeLabel = eo.monthScope === 'full'
        ? `เต็มเดือน${eo.cal.monthName} (${eo.totalActiveDays} วัน)`
        : `${eo.cal.today}–${eo.cal.endOfMonthLabel} (เหลือ ${eo.totalActiveDays} วัน)`;

    document.getElementById('eatout-budget-label').textContent = `งบค่าอาหารที่มี (${periodRangeLabel})`;
    document.getElementById('eatout-budget-val').textContent = eo.hasBudget ? formatMoney(eo.monthlyBudget) : '-';
    const fuelNoteEl = document.getElementById('eatout-fuel-note');
    if (fuelNoteEl) {
        if (!eo.hasBudget) {
            fuelNoteEl.textContent = 'กรอกรายรับในแท็บแรกเพื่อเทียบงบจริง';
        } else if (lastCalc.monthlyFuel > 0) {
            fuelNoteEl.textContent = `เฉลี่ย ${Math.round(eo.dailyBudget)} ฿/วัน (หักค่าน้ำมัน ~${formatMoney(lastCalc.monthlyFuel)} แล้ว)`;
        } else {
            fuelNoteEl.textContent = `เฉลี่ย ${Math.round(eo.dailyBudget)} ฿/วัน (${formatMoney(eo.weeklyBudget)}/สัปดาห์)`;
        }
    }

    document.getElementById('eatout-cost-label').textContent = `ค่าข้าวตามร้านรวม (${eo.monthDays} วัน)`;
    document.getElementById('eatout-cost-val').textContent = formatMoney(eo.monthlyTotal);
    document.getElementById('eatout-cost-breakdown').textContent =
        `${Math.round(eo.dailyTotal).toLocaleString('th-TH')} ฿/วัน · ${formatMoney(eo.weeklyTotal)}/สัปดาห์`;

    const diffCard = document.getElementById('eatout-diff-card');
    const diffLabel = document.getElementById('eatout-diff-label');
    const diffVal = document.getElementById('eatout-diff-val');
    const macroEst = document.getElementById('eatout-macro-est');
    if (macroEst) {
        macroEst.textContent = `ประเมินสารอาหาร ~${eo.estDailyKcal.toLocaleString('th-TH')} kcal · โปรตีน ~${eo.estDailyProtein} g/วัน`;
    }

    if (!eo.hasBudget) {
        diffCard.className = 'border border-line rounded-md p-4 bg-canvas';
        diffLabel.textContent = 'ส่วนต่างงบประมาณ (รอกรอกงบ)';
        diffLabel.className = 'text-xs text-muted';
        diffVal.textContent = '-';
        diffVal.className = 'text-xl font-bold text-muted tabular mt-1';
    } else if (eo.monthlyDiff >= 0) {
        diffCard.className = 'border border-brandBorder rounded-md p-4 bg-brandSoft';
        diffLabel.textContent = `อยู่รอดครบ ${eo.monthDays} วัน (คงเหลือ)`;
        diffLabel.className = 'text-xs text-brand font-medium';
        diffVal.textContent = '+' + formatMoney(eo.monthlyDiff);
        diffVal.className = 'text-xl font-bold text-brandHover tabular mt-1';
    } else {
        diffCard.className = 'border border-amber-300 rounded-md p-4 bg-amber-50/40';
        diffLabel.textContent = `เกินงบประมาณ (${eo.monthDays} วัน)`;
        diffLabel.className = 'text-xs text-amber-700 font-medium';
        diffVal.textContent = formatMoney(eo.monthlyDiff);
        diffVal.className = 'text-xl font-bold text-amber-700 tabular mt-1';
    }

    const hintEl = document.getElementById('eatout-smart-hint');
    if (hintEl) {
        if (eo.smartMixHint) {
            hintEl.textContent = eo.smartMixHint;
            hintEl.classList.remove('hidden');
        } else {
            hintEl.classList.add('hidden');
        }
    }

    const subEl = document.getElementById('eatout-table-sub');
    if (subEl) {
        subEl.textContent = `คำนวณจาก ${eo.mealsPerDay} มื้อ/วัน · ${eo.monthDays} วัน${eo.drinkPerDay > 0 ? ` · รวมค่าน้ำ ${eo.drinkPerDay} ฿/วัน` : ''}`;
    }
    const thMonth = document.getElementById('eatout-th-month');
    if (thMonth) thMonth.textContent = `รวม ${eo.monthDays} วัน`;

    const tbody = document.getElementById('eatout-compare-tbody');
    if (tbody) {
        tbody.innerHTML = eo.comparisonRows.map(row => {
            const isCurrent = row.mealPrice === eo.mealPrice && row.eggsPerDay === eo.eggCountPerDay;
            let statusHtml = '<span class="text-xs text-muted">-</span>';
            if (row.status === 'ok') {
                statusHtml = `<span class="text-xs font-medium text-brandHover bg-brandSoft border border-brandBorder px-2 py-0.5 rounded-full whitespace-nowrap">อยู่รอด (+${formatMoney(row.monthlyDiff)})</span>`;
            } else if (row.status === 'tight') {
                statusHtml = `<span class="text-xs font-medium text-ink bg-canvas border border-line px-2 py-0.5 rounded-full whitespace-nowrap">พอดีงบ (+${formatMoney(row.monthlyDiff)})</span>`;
            } else if (row.status === 'over') {
                statusHtml = `<span class="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded-full whitespace-nowrap">เกินงบ ${formatMoney(row.monthlyDiff)}</span>`;
            }
            return `
                <tr class="${isCurrent ? 'bg-brandSoft/50' : 'hover:bg-canvas/60'} transition">
                    <td class="py-2.5 px-4 text-xs sm:text-sm font-medium text-ink">
                        ${escapeHtml(row.label)}${isCurrent ? '<span class="ml-1.5 text-[10px] font-semibold text-brandHover bg-surface border border-brandBorder px-1.5 py-0.5 rounded">แผนปัจจุบัน</span>' : ''}
                    </td>
                    <td class="py-2.5 px-4 text-right text-xs sm:text-sm text-ink tabular whitespace-nowrap">${formatMoney(row.dailyCost)}</td>
                    <td class="py-2.5 px-4 text-right text-xs sm:text-sm text-muted tabular whitespace-nowrap">${formatMoney(row.weeklyCost)}</td>
                    <td class="py-2.5 px-4 text-right text-xs sm:text-sm font-semibold text-ink tabular whitespace-nowrap">${formatMoney(row.monthlyCost)}</td>
                    <td class="py-2.5 px-4 text-right whitespace-nowrap">${statusHtml}</td>
                </tr>
            `;
        }).join('');
    }

    renderPlanSummary({ mode: 'eatout', eo });
}

function renderShoppingList() {
    if (state.planMode === 'eatout') {
        renderEatOutPlan();
        return;
    }

    const cal = getCalendarMonthInfo();
    const activeMonthDays = state.monthScope === 'full' ? cal.daysInMonth : cal.remainingDays;
    const mult = state.planPeriod === 'day' ? 1 : (state.planPeriod === 'week' ? 7 : activeMonthDays);
    const labelText = state.planPeriod === 'day'
        ? 'รายวัน'
        : (state.planPeriod === 'week'
            ? 'รายสัปดาห์ (7 วัน)'
            : (state.monthScope === 'full' ? `เต็มเดือน${cal.monthName} (${activeMonthDays} วัน)` : `ถึงสิ้นเดือน (${cal.today}–${cal.endOfMonthLabel} · ${activeMonthDays} วัน)`));

    const proteinNoteEl = document.getElementById('plan-protein-note');
    if (proteinNoteEl) {
        if (lastCalc.proteinNote) {
            proteinNoteEl.textContent = lastCalc.proteinNote;
            proteinNoteEl.classList.remove('hidden');
        } else {
            proteinNoteEl.classList.add('hidden');
        }
    }

    const freshnessNotice = document.getElementById('plan-freshness-notice');
    if (freshnessNotice) {
        if (!lastCalc.hasNutrition || !lastCalc.plan) {
            freshnessNotice.classList.add('hidden');
        } else if (state.planPeriod === 'month') {
            freshnessNotice.classList.remove('hidden');
            freshnessNotice.textContent = 'คำแนะนำการซื้อรายเดือน: ของสด (อกไก่ ไข่ไก่ ผักสด) ไม่ควรซื้อตุนทีเดียว 30 วันเพราะจะเน่าเสีย ระบบจึงแบ่งปริมาณซื้อจริงเป็น "รอบละ 7 วัน (4 รอบ/เดือน)" ให้คู่กับยอดรวมทั้งเดือน ส่วนของแห้ง (ข้าวสาร ปลากระป๋อง) สามารถซื้อยกถุง/ยกแพ็คตุนได้';
        } else if (state.planPeriod === 'week') {
            freshnessNotice.classList.remove('hidden');
            freshnessNotice.textContent = 'รอบซื้อที่แนะนำ (7 วัน): เหมาะกับการซื้อของสด (อกไก่ ไข่ไก่ ผักสด) ใส่ตู้เย็นสัปดาห์ละ 1 ครั้ง เพื่อความสดใหม่ไม่เน่าเสีย ส่วนข้าวสารและปลากระป๋องสามารถซื้อยกถุง/ยกแพ็คเก็บไว้กินได้หลายสัปดาห์';
        } else {
            freshnessNotice.classList.add('hidden');
        }
    }

    const budgetTotal = (lastCalc.dailyBudget || 0) * mult;
    document.getElementById('plan-budget-label').textContent = `งบประมาณที่มี (${labelText})`;
    document.getElementById('plan-budget-val').textContent = lastCalc.hasBudget ? formatMoney(budgetTotal) : '-';

    const diffCard = document.getElementById('plan-diff-card');
    const diffLabel = document.getElementById('plan-diff-label');
    const diffVal = document.getElementById('plan-diff-val');
    const tbody = document.getElementById('shopping-list-tbody');

    if (!lastCalc.hasNutrition || !lastCalc.plan || lastCalc.emptySelection) {
        document.getElementById('plan-cost-val').textContent = '-';
        diffCard.className = 'border border-line rounded-md p-4 bg-canvas';
        diffLabel.textContent = 'ส่วนต่างงบประมาณ';
        diffLabel.className = 'text-xs text-muted';
        diffVal.textContent = '-';
        diffVal.className = 'text-xl font-bold text-muted tabular mt-1';
        let emptyText = '';
        if (!lastCalc.hasNutrition) {
            emptyText = 'กรุณากรอกข้อมูลร่างกายและเป้าหมายในแท็บ "คำนวณงบ & เป้าหมาย" ก่อน เพื่อคำนวณรายการของต้องซื้อ';
        } else if (lastCalc.emptySelection) {
            emptyText = 'ยังไม่ได้เลือกวัตถุดิบ — กดปุ่ม + ด้านบนเพื่อเลือกเนื้อสัตว์ ข้าว ไข่ ผัก หรือเครื่องปรุงที่คุณอยากกิน ระบบจะคำนวณปริมาณและราคาให้อัตโนมัติ';
        } else if (priceLoadState === 'loading') {
            emptyText = 'กำลังโหลดข้อมูลราคาเพื่อคำนวณรายการของต้องซื้อ...';
        } else {
            emptyText = 'ไม่สามารถแสดงรายการต้นทุนได้ เนื่องจากโหลดไฟล์ prices-latest.json ไม่สำเร็จ';
        }
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="py-8 px-4 text-center text-xs text-muted">${emptyText}</td>
            </tr>
        `;
        renderDessertSection(null, labelText);
        renderPlanSummary({ mode: 'cook', budgetTotal, costTotal: 0, treatTotal: 0, treatCount: 0, labelText });
        return;
    }

    const costTotal = typeof lastCalc.periodCheckoutCost === 'number'
        ? lastCalc.periodCheckoutCost
        : (lastCalc.dailyCost * mult);
    document.getElementById('plan-cost-val').textContent = formatMoney(costTotal);

    if (!lastCalc.hasBudget) {
        diffCard.className = 'border border-line rounded-md p-4 bg-canvas';
        diffLabel.textContent = 'ส่วนต่างงบประมาณ (รอกรอกงบ)';
        diffLabel.className = 'text-xs text-muted';
        diffVal.textContent = '-';
        diffVal.className = 'text-xl font-bold text-muted tabular mt-1';
    } else {
        const diff = budgetTotal - costTotal;
        if (diff >= 0) {
            diffCard.className = 'border border-brandBorder rounded-md p-4 bg-brandSoft';
            diffLabel.textContent = 'คงเหลือจากงบประมาณ (พอซื้อ)';
            diffLabel.className = 'text-xs text-brand font-medium';
            diffVal.textContent = '+' + formatMoney(diff);
            diffVal.className = 'text-xl font-bold text-brandHover tabular mt-1';
        } else {
            diffCard.className = 'border border-amber-300 rounded-md p-4 bg-amber-50/40';
            diffLabel.textContent = 'เกินงบประมาณที่มี';
            diffLabel.className = 'text-xs text-amber-700 font-medium';
            diffVal.textContent = formatMoney(diff);
            diffVal.className = 'text-xl font-bold text-amber-700 tabular mt-1';
        }
    }

    const fmtQty = (q, unit) => {
        if (unit === 'ฟอง') return `${Math.ceil(q)} ${unit}`;
        if (unit === 'ขวด' || unit === 'ซอง' || unit === 'ถุง') return `${Math.max(1, Math.ceil(q))} ${unit}`;
        if (unit === 'กระป๋อง') return `${Number.isInteger(q) ? q : q.toFixed(1)} ${unit}`;
        return `${q.toFixed(2)} ${unit}`;
    };

    tbody.innerHTML = lastCalc.plan.map(item => {
        const qty = item.dailyQty * mult;
        const weekQty = item.dailyQty * 7;
        const rowCost = typeof item.checkoutCost === 'number' ? item.checkoutCost : (qty * item.costPerUnit);
        const isFresh = item.storageType === 'fresh';

        const storageBadge = isFresh
            ? '<span class="ml-1.5 text-[10px] font-medium text-brandHover bg-brandSoft border border-brandBorder px-1.5 py-0.5 rounded">ของสด · ซื้อรายสัปดาห์</span>'
            : '<span class="ml-1.5 text-[10px] font-medium text-muted bg-canvas border border-line px-1.5 py-0.5 rounded">ของแห้ง · ตุนได้</span>';

        let qtyCellHtml = '';
        if (item.isPackaged) {
            const packLabel = item.packUnitLabel || item.unit;
            const buyMain = item.packSize > 1
                ? `${item.packsToBuy} ${packLabel} (${item.boughtUnits} ${item.unit})`
                : `${item.packsToBuy} ${packLabel}`;
            const isSeasoning = item.macro === 'ปรุงรสตามสมควร' || item.macro === 'ไขมันประกอบอาหาร';
            let subText = '';
            if (isSeasoning) {
                subText = 'ใช้ได้หลายสัปดาห์';
            } else {
                const leftover = item.boughtUnits - qty;
                if (state.planPeriod === 'month' && isFresh && item.packsToBuy > 1) {
                    const perWeekPacks = Math.max(1, Math.round(item.packsToBuy / 4));
                    subText = `แบ่งซื้อ ~${perWeekPacks} ${packLabel}/รอบ (ใช้ ~${fmtQty(weekQty, item.unit)}/สัปดาห์)`;
                } else if (leftover > 0.05) {
                    subText = `ใช้รอบนี้ ~${fmtQty(qty, item.unit)} · เหลือเก็บ ~${fmtQty(leftover, item.unit)}`;
                } else {
                    subText = `ใช้พอดีรอบนี้ (~${fmtQty(qty, item.unit)})`;
                }
            }
            qtyCellHtml = `
                <div class="font-semibold text-ink tabular whitespace-nowrap">${escapeHtml(buyMain)}</div>
                <div class="text-[11px] text-muted tabular whitespace-nowrap mt-0.5">${escapeHtml(subText)}</div>
            `;
        } else {
            qtyCellHtml = `<div class="font-semibold text-ink tabular whitespace-nowrap">${escapeHtml(fmtQty(qty, item.unit))}</div>`;
            if (state.planPeriod === 'month') {
                if (isFresh) {
                    qtyCellHtml = `
                        <div class="font-semibold text-brandHover tabular whitespace-nowrap">รอบละ ${escapeHtml(fmtQty(weekQty, item.unit))} / สัปดาห์</div>
                        <div class="text-[11px] text-muted tabular whitespace-nowrap mt-0.5">รวม 30 วัน: ${escapeHtml(fmtQty(qty, item.unit))}</div>
                    `;
                } else {
                    qtyCellHtml = `
                        <div class="font-semibold text-ink tabular whitespace-nowrap">${escapeHtml(fmtQty(qty, item.unit))} (ตุนได้)</div>
                        <div class="text-[11px] text-muted tabular whitespace-nowrap mt-0.5">เฉลี่ย ~${escapeHtml(fmtQty(weekQty, item.unit))} / สัปดาห์</div>
                    `;
                }
            }
        }

        const altHtml = item.alternatives && item.alternatives.length > 0
            ? `<div class="text-[11px] text-muted mt-0.5">เทียบแบรนด์อื่น: ${escapeHtml(item.alternatives.join(' · '))}</div>`
            : '';

        return `
            <tr class="hover:bg-canvas/60 transition align-top">
                <td class="py-3 px-4">
                    <div class="font-medium text-ink">${escapeHtml(item.name)}${storageBadge}</div>
                    <div class="text-xs text-brandHover font-medium mt-0.5">แนะนำ: ${escapeHtml(item.brandLabel)}</div>
                    ${altHtml}
                </td>
                <td class="py-3 px-4">${qtyCellHtml}</td>
                <td class="py-3 px-4 text-xs text-muted whitespace-nowrap">${escapeHtml(item.macro)}</td>
                <td class="py-3 px-4 text-xs text-brand font-medium whitespace-nowrap">${escapeHtml(item.store)}</td>
                <td class="py-3 px-4 text-right font-semibold text-ink tabular whitespace-nowrap">${formatMoney(rowCost)}</td>
            </tr>
        `;
    }).join('');

    renderDessertSection(lastCalc.hasBudget ? (budgetTotal - costTotal) : null, labelText);
    const activeStoresForSum = getActiveStoresParam();
    let treatTotal = 0;
    let treatCount = 0;
    getDessertItems().forEach(item => {
        const q = Number(state.dessertPicks[item.id]) || 0;
        if (q > 0) {
            const best = getEffectiveStorePrice(item, activeStoresForSum);
            if (best) {
                treatTotal += best.price * q;
                treatCount += q;
            }
        }
    });
    renderPlanSummary({ mode: 'cook', budgetTotal, costTotal, treatTotal, treatCount, labelText });
}

function getDessertItems() {
    if (!priceData || !Array.isArray(priceData.items)) return [];
    return priceData.items.filter(item => ['dessert', 'drink', 'noodle'].includes(item.category));
}

function adjustDessertPick(itemId, delta) {
    const current = Number(state.dessertPicks[itemId]) || 0;
    const next = Math.max(0, Math.min(999, current + delta));
    if (next === 0) {
        delete state.dessertPicks[itemId];
    } else {
        state.dessertPicks[itemId] = next;
    }
    saveState();
    renderShoppingList();
}

function clearDessertPicks() {
    state.dessertPicks = {};
    saveState();
    renderShoppingList();
}

function selectTreatVariant(familyKey, itemId) {
    if (!familyKey || !itemId) return;
    state.treatVariants[familyKey] = itemId;
    saveState();
    renderShoppingList();
}

function renderDessertSection(surplusBudget, labelText) {
    const subtitleEl = document.getElementById('dessert-subtitle');
    const clearBtn = document.getElementById('dessert-clear-btn');
    const summaryGrid = document.getElementById('dessert-summary-grid');
    const noticeEl = document.getElementById('dessert-notice');
    const filterBar = document.getElementById('dessert-filter-bar');
    const tableWrap = document.getElementById('dessert-table-wrap');
    const tbody = document.getElementById('dessert-picker-tbody');

    const activeStores = getActiveStoresParam();
    const storeLabelText = activeStores.length === 4
        ? 'ราคาถูกสุดรวม 4 ห้าง'
        : (activeStores.length === 1
            ? `ราคาที่ ${STORE_LABELS[activeStores[0]]}`
            : `ถูกสุดจาก ${activeStores.map(k => STORE_LABELS[k]).join(' / ')}`);
    subtitleEl.textContent = `จัดสรรของหวาน น้ำอัดลม น้ำหวาน หรือมาม่าแก้เบื่อข้าวจากงบส่วนต่างหลังซื้อวัตถุดิบหลักครบแล้ว (${labelText} · ${storeLabelText})`;

    const desserts = getDessertItems().filter(item => getEffectiveStorePrice(item, activeStores) !== null);

    if (surplusBudget === null || desserts.length === 0) {
        clearBtn.classList.add('hidden');
        summaryGrid.classList.add('hidden');
        filterBar.classList.add('hidden');
        tableWrap.classList.add('hidden');
        noticeEl.classList.remove('hidden');
        if (priceLoadState === 'loading') {
            noticeEl.textContent = 'กำลังโหลดข้อมูลราคาของหวาน เครื่องดื่ม และมาม่า...';
        } else if (state.planMode === 'eatout' && !lastCalc.hasBudget) {
            noticeEl.textContent = 'กรุณากรอกข้อมูลรายรับและค่าใช้จ่ายในแท็บ "คำนวณงบ & เป้าหมาย" ก่อน เพื่อให้ระบบคำนวณงบส่วนต่างหลังหักค่าข้าวตามร้าน';
        } else if (!lastCalc.hasBudget || !lastCalc.hasNutrition) {
            noticeEl.textContent = 'กรุณากรอกข้อมูลการเงินและร่างกายในแท็บ "คำนวณงบ & เป้าหมาย" ก่อน เพื่อให้ระบบคำนวณงบส่วนต่างสำหรับเลือกของหวาน เครื่องดื่ม และมาม่า';
        } else if (lastCalc.emptySelection) {
            noticeEl.textContent = 'กรุณากดเลือกวัตถุดิบหลักด้านบนก่อน เพื่อให้ระบบคำนวณงบส่วนต่างคงเหลือสำหรับเลือกของหวาน เครื่องดื่ม และมาม่า';
        } else {
            noticeEl.textContent = 'ยังไม่มีข้อมูลราคาในระบบ หรือไม่มีรายการสินค้ากลุ่มนี้ในห้างที่เลือก';
        }
        return;
    }

    const cheapestDessertPrice = desserts.reduce((min, item) => {
        const best = getEffectiveStorePrice(item, activeStores);
        return best && best.price < min ? best.price : min;
    }, Infinity);

    if (surplusBudget < cheapestDessertPrice) {
        clearBtn.classList.add('hidden');
        summaryGrid.classList.add('hidden');
        filterBar.classList.add('hidden');
        tableWrap.classList.add('hidden');
        noticeEl.classList.remove('hidden');
        if (surplusBudget <= 0) {
            noticeEl.textContent = `งบประมาณรอบ ${labelText} ใช้ไปกับวัตถุดิบหลักครบแล้ว จึงยังไม่มีงบส่วนต่างสำหรับของหวาน เครื่องดื่ม หรือมาม่า แนะนำสลับดูรอบ 7 วัน / 30 วัน หรือปรับลดเป้าหมายเงินเก็บเล็กน้อย`;
        } else {
            noticeEl.textContent = `งบส่วนต่างรอบ ${labelText} คงเหลือ ${formatMoney(surplusBudget)} ซึ่งยังต่ำกว่าราคาสินค้าเริ่มต้น (${formatMoney(cheapestDessertPrice)}) แนะนำเก็บสะสมเป็นรอบ 7 วัน หรือ 30 วัน เพื่อให้เลือกได้มากขึ้น`;
        }
        return;
    }

    summaryGrid.classList.remove('hidden');
    filterBar.classList.remove('hidden');
    noticeEl.classList.add('hidden');
    tableWrap.classList.remove('hidden');

    let pickedCost = 0;
    let pickedKcal = 0;
    let totalPickedQty = 0;

    const allRowsData = desserts.map(item => {
        const best = getEffectiveStorePrice(item, activeStores);
        const qty = Number(state.dessertPicks[item.id]) || 0;
        const price = best ? best.price : 0;
        pickedCost += qty * price;
        pickedKcal += qty * (Number(item.kcal) || 0);
        totalPickedQty += qty;
        return { item, best, qty, price };
    });

    const rowsData = allRowsData.filter(({ item }) => {
        const catOk = state.treatCategory === 'all' || item.category === state.treatCategory;
        const packOk = state.packFilter === 'all'
            || (state.packFilter === 'pack' && isPackItem(item))
            || (state.packFilter === 'single' && !isPackItem(item));
        return catOk && packOk;
    });

    const netRemaining = surplusBudget - pickedCost;

    clearBtn.classList.toggle('hidden', totalPickedQty === 0);
    document.getElementById('dessert-surplus-label').textContent = `งบส่วนต่างหลังซื้อของจำเป็น (${labelText})`;
    document.getElementById('dessert-surplus-val').textContent = formatMoney(surplusBudget);
    document.getElementById('dessert-picked-val').textContent = formatMoney(pickedCost);
    document.getElementById('dessert-picked-kcal').textContent = `รวมพลังงาน ~${Math.round(pickedKcal).toLocaleString('th-TH')} kcal (${totalPickedQty} รายการ)`;

    const netCard = document.getElementById('dessert-net-card');
    const netLabel = document.getElementById('dessert-net-label');
    const netVal = document.getElementById('dessert-net-val');

    if (netRemaining >= 0) {
        netCard.className = 'border border-line rounded-md p-3.5 bg-canvas';
        netLabel.textContent = 'งบเหลือสุทธิ (เก็บเพิ่ม/เครื่องปรุง)';
        netLabel.className = 'text-xs text-muted';
        netVal.textContent = formatMoney(netRemaining);
        netVal.className = 'text-lg font-semibold text-ink tabular mt-1';
    } else {
        netCard.className = 'border border-amber-300 rounded-md p-3.5 bg-amber-50/40';
        netLabel.textContent = 'เกินงบส่วนต่างที่มี';
        netLabel.className = 'text-xs text-amber-700 font-medium';
        netVal.textContent = formatMoney(netRemaining);
        netVal.className = 'text-lg font-bold text-amber-700 tabular mt-1';
    }

    if (rowsData.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="py-8 px-4 text-center text-xs text-muted">ไม่พบรายการที่ตรงกับตัวกรองหมวดหมู่/รูปแบบแพ็คที่เลือก</td>
            </tr>
        `;
        return;
    }

    // จัดกลุ่มสินค้าที่มีหลายขนาด (variantFamily) ให้อยู่แถวเดียวกันพร้อมปุ่มกดสลับขนาดจริง
    const familyOrder = [];
    const familyMap = {};
    rowsData.forEach(entry => {
        const famKey = entry.item.variantFamily || entry.item.id;
        if (!familyMap[famKey]) {
            familyMap[famKey] = [];
            familyOrder.push(famKey);
        }
        familyMap[famKey].push(entry);
    });

    tbody.innerHTML = familyOrder.map(famKey => {
        const variants = familyMap[famKey];
        const savedId = state.treatVariants && state.treatVariants[famKey];
        const activeEntry = variants.find(v => v.item.id === savedId) || variants[0];
        const { item, best, qty, price } = activeEntry;

        const canAddMore = best && netRemaining >= price;
        const moreCount = best && netRemaining > 0 ? Math.floor(netRemaining / price) : 0;
        const fmtPrice = fmtPriceNum(price);
        const packBadge = isPackItem(item)
            ? '<span class="ml-1.5 text-[10px] font-medium text-brandHover bg-brandSoft border border-brandBorder px-1.5 py-0.5 rounded">แบบแพ็ค</span>'
            : '';
        const unitAvgHint = isPackItem(item) && Number(item.baseAmount) > 1
            ? ` · เฉลี่ย ${fmtPriceNum(Math.round((price / item.baseAmount) * 10) / 10)} ฿/ชิ้น`
            : '';

        const titleHtml = variants.length > 1 && item.variantTitle
            ? `<div class="font-medium text-ink"><span class="text-brandHover font-semibold">${escapeHtml(item.variantTitle)}</span>${packBadge}</div>`
            : `<div class="font-medium text-ink"><span class="text-brandHover font-semibold">${escapeHtml(item.brand)}</span> · ${escapeHtml(item.name)}${packBadge}</div>`;

        const variantPillsHtml = variants.length > 1
            ? `<div class="flex flex-wrap gap-1 mt-1.5">${variants.map(v => {
                const isSelected = v.item.id === item.id;
                const vQty = v.qty || 0;
                const label = v.item.sizeLabel || v.item.unit;
                const pillCls = isSelected
                    ? 'px-2 py-0.5 rounded border border-brandBorder bg-brandSoft text-brandHover text-[11px] font-semibold transition'
                    : 'px-2 py-0.5 rounded border border-line bg-surface text-muted hover:text-ink text-[11px] transition';
                return `<button onclick="selectTreatVariant('${escapeHtml(famKey)}', '${escapeHtml(v.item.id)}')" class="${pillCls}">${escapeHtml(label)}${vQty > 0 ? ` (${vQty})` : ''}</button>`;
            }).join('')}</div>`
            : '';

        return `
            <tr class="hover:bg-canvas/60 transition align-top">
                <td class="py-3 px-4">
                    ${titleHtml}
                    <div class="text-xs text-muted mt-0.5">${escapeHtml(item.unit)}${escapeHtml(unitAvgHint)}</div>
                    ${variantPillsHtml}
                </td>
                <td class="py-3 px-3 text-xs text-muted tabular whitespace-nowrap">~${Number(item.kcal) || 0} kcal</td>
                <td class="py-3 px-3 text-xs text-brand font-medium whitespace-nowrap">${best ? escapeHtml(best.name) : '-'}</td>
                <td class="py-3 px-3 text-right tabular whitespace-nowrap">
                    <div class="font-semibold text-ink">${best ? `${fmtPrice} ฿` : '-'}</div>
                    <div class="text-[11px] text-muted">${moreCount > 0 ? `เพิ่มได้อีก ${moreCount}` : 'ครบงบแล้ว'}</div>
                </td>
                <td class="py-3 px-4 text-right whitespace-nowrap">
                    <div class="inline-flex items-center gap-1.5">
                        <button onclick="adjustDessertPick('${escapeHtml(item.id)}', -1)" ${qty === 0 ? 'disabled' : ''}
                            class="w-7 h-7 rounded border border-line bg-surface text-ink text-sm font-medium hover:bg-canvas disabled:opacity-40 disabled:cursor-not-allowed transition">-</button>
                        <span class="w-7 text-center text-sm font-semibold tabular ${qty > 0 ? 'text-brandHover' : 'text-muted'}">${qty}</span>
                        <button onclick="adjustDessertPick('${escapeHtml(item.id)}', 1)" ${!canAddMore ? 'disabled' : ''}
                            class="w-7 h-7 rounded border border-brandBorder bg-brandSoft text-brandHover text-sm font-medium hover:bg-brandBorder disabled:opacity-40 disabled:cursor-not-allowed transition">+</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function renderPriceTable() {
    const updatedAtEl = document.getElementById('price-updated-at');
    const tbody = document.getElementById('price-tracker-tbody');

    if (!priceData || !Array.isArray(priceData.items)) {
        updatedAtEl.textContent = priceLoadState === 'loading'
            ? 'กำลังโหลดข้อมูลราคาล่าสุด...'
            : 'ไม่สามารถโหลดข้อมูลราคาได้';
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="py-8 px-4 text-center text-xs text-muted">
                    ${priceLoadState === 'loading' ? 'กำลังดึงข้อมูลราคาจาก prices-latest.json...' : 'ไม่สามารถโหลดตารางราคากลางได้ กรุณาลองโหลดใหม่อีกครั้ง'}
                </td>
            </tr>
        `;
        return;
    }

    updatedAtEl.textContent = `อัปเดตราคาล่าสุดจากระบบอัตโนมัติ: ${priceData.updatedAt || '-'}`;

    const activeStores = getActiveStoresParam();
    const filteredItems = priceData.items.filter(item => {
        const cat = item.category || 'essential';
        const catOk = state.priceCategory === 'all' || cat === state.priceCategory;
        const packOk = state.packFilter === 'all'
            || (state.packFilter === 'pack' && isPackItem(item))
            || (state.packFilter === 'single' && !isPackItem(item));
        const storeOk = getEffectiveStorePrice(item, activeStores) !== null;
        return catOk && packOk && storeOk;
    });

    if (filteredItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="py-8 px-4 text-center text-xs text-muted">ไม่พบรายการสินค้าที่ตรงกับห้างและตัวกรองที่เลือก</td>
            </tr>
        `;
        return;
    }

    const bestIdByGroup = {};
    const groupIds = [...new Set(filteredItems.map(i => i.group).filter(Boolean))];
    groupIds.forEach(gid => {
        const opts = getGroupOptions(priceData, gid, activeStores);
        if (opts.length > 1) {
            bestIdByGroup[gid] = opts[0].item.id;
        }
    });

    let lastGroupLabel = null;
    const rowsHtml = [];

    filteredItems.forEach(item => {
        const gLabel = item.groupLabel || '';
        if (gLabel && gLabel !== lastGroupLabel) {
            lastGroupLabel = gLabel;
            rowsHtml.push(`
                <tr class="bg-canvas/80">
                    <td colspan="7" class="py-2 px-4 text-xs font-semibold text-muted tracking-wide">${escapeHtml(gLabel)}</td>
                </tr>
            `);
        }

        const best = getEffectiveStorePrice(item, activeStores);
        const cellStyle = (key) => best && key === best.key
            ? 'text-brandHover font-semibold bg-brandSoft'
            : 'text-ink';
        const isBestInGroup = item.group && bestIdByGroup[item.group] === item.id;
        const bestGroupBadge = isBestInGroup
            ? '<span class="ml-1.5 text-[10px] font-medium text-brandHover bg-brandSoft border border-brandBorder px-1.5 py-0.5 rounded">คุ้มสุดในหมวด</span>'
            : '';
        const packBadge = isPackItem(item)
            ? '<span class="ml-1.5 text-[10px] font-medium text-ink bg-canvas border border-line px-1.5 py-0.5 rounded">แบบแพ็ค</span>'
            : '';

        rowsHtml.push(`
            <tr class="hover:bg-canvas/50 transition">
                <td class="py-3 px-4">
                    <div class="font-medium text-ink"><span class="font-semibold">${escapeHtml(item.brand)}</span> · ${escapeHtml(item.name)}${packBadge}${bestGroupBadge}</div>
                </td>
                <td class="py-3 px-3 text-xs text-muted whitespace-nowrap">${escapeHtml(item.unit)}</td>
                <td class="py-3 px-3 text-right tabular ${cellStyle('lotus')}">${fmtPriceNum(item.prices.lotus)}</td>
                <td class="py-3 px-3 text-right tabular ${cellStyle('makro')}">${fmtPriceNum(item.prices.makro)}</td>
                <td class="py-3 px-3 text-right tabular ${cellStyle('seven')}">${fmtPriceNum(item.prices.seven)}</td>
                <td class="py-3 px-3 text-right tabular ${cellStyle('cj')}">${fmtPriceNum(item.prices.cj)}</td>
                <td class="py-3 px-4 text-right whitespace-nowrap">
                    <span class="text-xs font-medium text-brandHover">${best ? `${escapeHtml(best.name)} (${fmtPriceNum(best.price)} ฿)` : '-'}</span>
                </td>
            </tr>
        `);
    });

    tbody.innerHTML = rowsHtml.join('');
}

function openResetModal() {
    document.getElementById('reset-modal').classList.remove('hidden');
}

function closeResetModal() {
    document.getElementById('reset-modal').classList.add('hidden');
}

function confirmReset() {
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch (e) {}
    state = sanitizeState(DEFAULT_STATE);
    syncInputs();
    calculateAll();
    renderPriceTable();
    closeResetModal();
}

document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeResetModal();
});

window.addEventListener('DOMContentLoaded', function () {
    loadState();
    calculateAll();
    renderPriceTable();
    loadPrices();
});
