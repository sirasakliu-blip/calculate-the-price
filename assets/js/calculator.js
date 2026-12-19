'use strict';

const STORE_LABELS = {
    lotus: "Lotus's",
    makro: 'Makro',
    seven: '7-Eleven',
    cj: 'CJ More'
};

function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

function escapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function fmtPriceNum(val) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return '-';
    return Number.isInteger(val) ? `${val}` : val.toFixed(1);
}

function formatMoney(num) {
    return Math.round(num).toLocaleString('th-TH') + ' ฿';
}

function getCheapestStore(item) {
    if (!item || !item.prices) return null;
    const entries = Object.entries(item.prices).filter(
        ([, p]) => typeof p === 'number' && Number.isFinite(p) && p > 0
    );
    if (entries.length === 0) return null;
    entries.sort((a, b) => a[1] - b[1]);
    const [key, price] = entries[0];
    return { key, name: STORE_LABELS[key] || key, price };
}

function getGroupOptions(priceData, groupId) {
    if (!priceData || !Array.isArray(priceData.items)) return [];
    return priceData.items
        .filter(i => i.group === groupId)
        .map(item => {
            const best = getCheapestStore(item);
            if (!best) return null;
            const baseAmount = Number(item.baseAmount) > 0 ? Number(item.baseAmount) : 1;
            return {
                item,
                best,
                unitPrice: best.price / baseAmount
            };
        })
        .filter(Boolean)
        .sort((a, b) => a.unitPrice - b.unitPrice);
}

/**
 * คำนวณงบประมาณ + พลังงาน (Mifflin-St Jeor) + สารอาหารหลักต่อวัน
 */
function computeBudgetAndNutrition(state) {
    const monthlyBudget = Math.max(0, state.income - state.fixed - state.savings);
    const dailyBudget = monthlyBudget / 30;
    const weeklyBudget = dailyBudget * 7;

    const bmr = state.gender === 'male'
        ? (10 * state.weight) + (6.25 * state.height) - (5 * state.age) + 5
        : (10 * state.weight) + (6.25 * state.height) - (5 * state.age) - 161;
    const tdee = bmr * state.activity;

    const safeFloor = state.gender === 'male' ? 1500 : 1200;
    let targetKcal = tdee;
    let safeFloorTriggered = false;
    let proteinRatio = 1.3;

    if (state.goal === 'cut') {
        targetKcal = tdee - 400;
        proteinRatio = 1.7;
    } else if (state.goal === 'bulk') {
        targetKcal = tdee + 350;
        proteinRatio = 1.7;
    }

    if (targetKcal < safeFloor) {
        targetKcal = safeFloor;
        safeFloorTriggered = true;
    }

    const maxProteinG = Math.floor((targetKcal * 0.65) / 4);
    const proteinG = Math.min(Math.round(state.weight * proteinRatio), maxProteinG);
    const fatG = Math.round((targetKcal * 0.25) / 9);
    const remainingKcal = Math.max(0, targetKcal - (proteinG * 4) - (fatG * 9));
    const carbsG = Math.round(remainingKcal / 4);

    const totalMacroKcal = Math.max(1, (proteinG * 4) + (carbsG * 4) + (fatG * 9));
    const pPct = Math.round(((proteinG * 4) / totalMacroKcal) * 100);
    const fPct = Math.round(((fatG * 9) / totalMacroKcal) * 100);
    const cPct = Math.max(0, 100 - pPct - fPct);

    return {
        monthlyBudget,
        weeklyBudget,
        dailyBudget,
        bmr,
        tdee,
        targetKcal,
        safeFloorTriggered,
        proteinRatio,
        proteinG,
        carbsG,
        fatG,
        pPct,
        cPct,
        fPct
    };
}

/**
 * แปลงเป้าหมายสารอาหารเป็นรายการวัตถุดิบหลักและต้นทุนจริงจากแบรนด์ที่ถูกที่สุด
 */
function computeShoppingPlan(nutrition, priceData) {
    const eggsPerDay = 3;
    const cannedPerDay = 0.5;
    const cabbageKgPerDay = 0.2;
    const riceKgPerDay = Math.max(0.1, (nutrition.carbsG - 14) / 790);

    const baseProtein = (eggsPerDay * 6.3) + (cannedPerDay * 18) + (riceKgPerDay * 10 * 7) + (cabbageKgPerDay * 10 * 1.3);
    const remainingProtein = Math.max(0, nutrition.proteinG - baseProtein);
    const chickenKgPerDay = remainingProtein / 230;

    const chickenOpts = getGroupOptions(priceData, 'chicken_breast');
    const eggOpts = getGroupOptions(priceData, 'eggs');
    const riceOpts = getGroupOptions(priceData, 'rice');
    const cannedOpts = getGroupOptions(priceData, 'canned_fish');
    const cabbageOpts = getGroupOptions(priceData, 'cabbage');

    const chickenPick = chickenOpts[0] || null;
    const eggPick = eggOpts[0] || null;
    const ricePick = riceOpts[0] || null;
    const cannedPick = cannedOpts[0] || null;
    const cabbagePick = cabbageOpts[0] || null;

    if (!chickenPick || !eggPick || !ricePick || !cannedPick || !cabbagePick) {
        return null;
    }

    const dailyCost =
        (chickenKgPerDay * chickenPick.unitPrice) +
        (eggsPerDay * eggPick.unitPrice) +
        (riceKgPerDay * ricePick.unitPrice) +
        (cannedPerDay * cannedPick.unitPrice) +
        (cabbageKgPerDay * cabbagePick.unitPrice);

    const formatAlternatives = (opts) => opts.slice(1, 3).map(o =>
        `${o.item.brand} ${fmtPriceNum(o.best.price)} ฿/${o.item.unit} (${o.best.name})`
    );

    const plan = [
        {
            name: 'อกไก่ดิบ (ลอกหนัง)',
            brandLabel: `${chickenPick.item.brand} — ${chickenPick.item.name} (${fmtPriceNum(chickenPick.best.price)} ฿ / ${chickenPick.item.unit})`,
            alternatives: formatAlternatives(chickenOpts),
            dailyQty: chickenKgPerDay,
            unit: 'กก.',
            costPerUnit: chickenPick.unitPrice,
            store: chickenPick.best.name,
            macro: `โปรตีน ~${Math.round(chickenKgPerDay * 230)} g`
        },
        {
            name: 'ไข่ไก่สด เบอร์ 2',
            brandLabel: `${eggPick.item.brand} — ${eggPick.item.name} (${fmtPriceNum(eggPick.best.price)} ฿ / ${eggPick.item.unit})`,
            alternatives: formatAlternatives(eggOpts),
            dailyQty: eggsPerDay,
            unit: 'ฟอง',
            costPerUnit: eggPick.unitPrice,
            store: eggPick.best.name,
            macro: `โปรตีน ~${(eggsPerDay * 6.3).toFixed(1)} g`
        },
        {
            name: 'ข้าวสารดิบ',
            brandLabel: `${ricePick.item.brand} — ${ricePick.item.name} (${fmtPriceNum(ricePick.best.price)} ฿ / ${ricePick.item.unit})`,
            alternatives: formatAlternatives(riceOpts),
            dailyQty: riceKgPerDay,
            unit: 'กก.',
            costPerUnit: ricePick.unitPrice,
            store: ricePick.best.name,
            macro: `คาร์บ ~${Math.round(riceKgPerDay * 790)} g`
        },
        {
            name: 'ปลากระป๋องในซอสมะเขือเทศ',
            brandLabel: `${cannedPick.item.brand} — ${cannedPick.item.name} (${fmtPriceNum(cannedPick.best.price)} ฿ / ${cannedPick.item.unit})`,
            alternatives: formatAlternatives(cannedOpts),
            dailyQty: cannedPerDay,
            unit: 'กระป๋อง',
            costPerUnit: cannedPick.unitPrice,
            store: cannedPick.best.name,
            macro: `โปรตีน ~${Math.round(cannedPerDay * 18)} g`
        },
        {
            name: 'กะหล่ำปลีสด',
            brandLabel: `${cabbagePick.item.brand} (${fmtPriceNum(cabbagePick.best.price)} ฿ / ${cabbagePick.item.unit})`,
            alternatives: formatAlternatives(cabbageOpts),
            dailyQty: cabbageKgPerDay,
            unit: 'กก.',
            costPerUnit: cabbagePick.unitPrice,
            store: cabbagePick.best.name,
            macro: 'ใยอาหารและวิตามิน'
        }
    ].filter(item => item.dailyQty > 0.001);

    return { dailyCost, plan };
}
