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

function getEffectiveStorePrice(item, selectedStores = 'all') {
    if (!item || !item.prices) return null;
    if (!selectedStores || selectedStores === 'all') {
        return getCheapestStore(item);
    }
    const allowed = Array.isArray(selectedStores) ? selectedStores : [selectedStores];
    const entries = allowed
        .map(key => [key, item.prices[key]])
        .filter(([, p]) => typeof p === 'number' && Number.isFinite(p) && p > 0);
    if (entries.length === 0) return null;
    entries.sort((a, b) => a[1] - b[1]);
    const [key, price] = entries[0];
    return { key, name: STORE_LABELS[key] || key, price };
}

function isPackItem(item) {
    return Boolean(item && item.packType === 'pack');
}

function getGroupOptions(priceData, groupId, selectedStores = 'all') {
    if (!priceData || !Array.isArray(priceData.items)) return [];
    return priceData.items
        .filter(i => i.group === groupId)
        .map(item => {
            const best = getEffectiveStorePrice(item, selectedStores);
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
 * ประเมินช่วงวัยและโอกาสการเพิ่มความสูงแยกตามเพศและอายุ (อิงหลักการปิดของ Growth Plate)
 */
function getAgeStageAndHeightGuide(gender, age) {
    if (gender === 'female') {
        if (age <= 14) {
            return {
                stageLabel: 'วัยรุ่นตอนต้น (หญิง)',
                canGrowTaller: true,
                statusBadge: 'ยังสูงเพิ่มได้',
                summary: 'ช่วงอายุ 12–14 ปีในเพศหญิง แผ่นกระดูกการเจริญเติบโตมักยังไม่ปิดสนิท ยังเป็นช่วงโอกาสสำคัญในการเพิ่มความสูงให้เต็มศักยภาพ',
                tips: [
                    'นอนหลับสนิทวันละ 8–10 ชม. (แนะนำเข้านอนก่อน 22:00 น. และงดหน้าจอก่อนนอน เพื่อให้ร่างกายหลั่งโกรทฮอร์โมนได้เต็มที่)',
                    'เน้นโปรตีนคุณภาพดี (ไข่ไก่ อกไก่ ปลา) ควบคู่แคลเซียมและนมจืดวันละ 2 แก้ว และไม่ควรอดอาหารลดน้ำหนักหนักเกินไปในช่วงวัยกำลังโต',
                    'ออกกำลังกายที่มีแรงกระแทกเบาๆ ต่อกระดูก เช่น กระโดดเชือก วิ่ง แบดมินตัน หรือว่ายน้ำ วันละ 45–60 นาที'
                ]
            };
        }
        if (age <= 17) {
            return {
                stageLabel: 'วัยรุ่นตอนปลาย (หญิง)',
                canGrowTaller: true,
                statusBadge: 'ช่วงท้ายของการสูงเพิ่ม',
                summary: 'ช่วงอายุ 15–17 ปีในเพศหญิง แผ่นกระดูกเริ่มชะลอและใกล้ปิดแล้ว (ผู้หญิงมักหยุดสูงเร็วกว่าผู้ชายราว 2 ปี) แต่อาจยังขยับเพิ่มได้เล็กน้อยในบางคน',
                tips: [
                    'เก็บโอกาสช่วงท้ายด้วยการนอนหลับให้เพียงพอ 8–9 ชม./คืน เพื่อให้ฮอร์โมนฟื้นฟูและซ่อมแซมร่างกายทำงานเต็มที่',
                    'รับโปรตีน แคลเซียม และวิตามินดี (จากแดดอ่อนตอนเช้า 10–15 นาที) ให้เพียงพอเพื่อสะสมความหนาแน่นของมวลกระดูก',
                    'ออกกำลังกายยืดเหยียดและฝึกกล้ามเนื้อหลัง/แกนกลาง ช่วยให้บุคลิกตัวตรงสง่าและดูสูงขึ้นได้จริง'
                ]
            };
        }
        if (age <= 29) {
            return {
                stageLabel: 'วัยผู้ใหญ่ตอนต้น (หญิง)',
                canGrowTaller: false,
                statusBadge: 'แผ่นกระดูกปิดแล้ว',
                summary: 'อายุ 18–29 ปี แผ่นกระดูกในเพศหญิงปิดสนิทแล้วจึงไม่สามารถเพิ่มความยาวกระดูกได้ แต่เป็นช่วงทองของการสะสมมวลกระดูกสูงสุด (Peak Bone Mass)',
                tips: [
                    'ฝึกกล้ามเนื้อหลัง แกนกลาง และยืดเหยียดไหล่เพื่อแก้หลังค่อม/คอยื่น ช่วยให้บุคลิกภาพดูสูงและสง่าขึ้น 1–2 ซม.',
                    'รับโปรตีนและแคลเซียมให้เพียงพอคู่กับการฝึกแรงต้าน (เวทเทรนนิ่ง/บอดี้เวท) เพื่อสะสมมวลกระดูกให้แข็งแรงในระยะยาว'
                ]
            };
        }
        if (age <= 49) {
            return {
                stageLabel: 'วัยทำงาน (หญิง)',
                canGrowTaller: false,
                statusBadge: 'เน้นรักษามวลกระดูก',
                summary: 'อายุ 30–49 ปี ความสูงคงที่แล้ว ควรโฟกัสที่การรักษามวลกล้ามเนื้อและชะลอการลดลงของมวลกระดูกตามวัย',
                tips: [
                    'กินโปรตีนให้ถึงเป้าหมายทุกวันควบคู่การฝึกแรงต้าน 2–3 วัน/สัปดาห์ เพื่อคงระบบเผาผลาญและป้องกันกล้ามเนื้อฝ่อ',
                    'ดูแลท่าทางการนั่งทำงานและยืดเหยียดหลังสม่ำเสมอ เพื่อป้องกันอาการปวดหลังและการยุบตัวของแนวกระดูกสันหลัง'
                ]
            };
        }
        return {
            stageLabel: 'วัยผู้ใหญ่ตอนปลาย / สูงวัย (หญิง)',
            canGrowTaller: false,
            statusBadge: 'ป้องกันกระดูกพรุน',
            summary: 'อายุ 50 ปีขึ้นไป ฮอร์โมนเอสโตรเจนลดลงทำให้มวลกระดูกบางลงได้เร็ว ควรดูแลกระดูกสันหลังเพื่อคงส่วนสูงไม่ให้ลดลงตามวัย',
            tips: [
                'เน้นแคลเซียม วิตามินดี (รับแดดอ่อนตอนเช้า) และโปรตีนย่อยง่าย เช่น ไข่ ปลา อกไก่ เต้าหู้ ให้เพียงพอทุกวัน',
                'ออกกำลังกายแบบลงน้ำหนักเบาๆ เช่น เดินเร็ว ฝึกแรงต้านเบาๆ และฝึกการทรงตัว เพื่อรักษาความแข็งแรงของกระดูกและข้อ'
            ]
        };
    }

    // Male
    if (age <= 16) {
        return {
            stageLabel: 'วัยรุ่น (ชาย)',
            canGrowTaller: true,
            statusBadge: 'ช่วงทอง — ยังสูงได้อีกมาก',
            summary: 'ช่วงอายุ 12–16 ปีในเพศชาย เป็นช่วงที่แผ่นกระดูกยังเปิดกว้างและสูงขึ้นเร็วที่สุด สามารถเพิ่มความสูงได้อีกมากหากดูแลถูกวิธี',
            tips: [
                'นอนหลับสนิทวันละ 8–10 ชม. (แนะนำเข้านอนก่อน 22:00 น. งดเล่นมือถือก่อนนอน) เพื่อให้ต่อมใต้สมองหลั่งโกรทฮอร์โมนเต็มที่',
                'กินโปรตีนและพลังงานให้เพียงพอ ไม่ควรอดอาหารหนักๆ พร้อมเสริมนมจืด/แคลเซียมวันละ 2 แก้วเพื่อสร้างเนื้อกระดูกใหม่',
                'ออกกำลังกายที่ช่วยกระตุ้นกระดูกและข้อต่อ เช่น บาสเกตบอล กระโดดเชือก วิ่ง หรือว่ายน้ำ วันละ 45–60 นาที'
            ]
        };
    }
    if (age <= 19) {
        return {
            stageLabel: 'วัยรุ่นตอนปลาย (ชาย)',
            canGrowTaller: true,
            statusBadge: 'ยังมีโอกาสสูงเพิ่มช่วงท้าย',
            summary: 'ช่วงอายุ 17–19 ปีในเพศชาย แผ่นกระดูกมักปิดช้ากว่าเพศหญิง (โดยเฉลี่ยปิดช่วง 17–19 ปี และบางคนขยับได้เล็กน้อยถึงต้น 20 ปี)',
            tips: [
                'เก็บโอกาสช่วงท้ายด้วยการนอนหลับให้พอ 8–9 ชม./คืน และหลีกเลี่ยงการนอนดึกสะสม',
                'กินโปรตีนให้ถึงเป้าหมายคู่กับแคลเซียมและวิตามินดี (แดดอ่อนตอนเช้า) เพื่อช่วยทั้งความสูงและสร้างมวลกล้ามเนื้อ',
                'ออกกำลังกายแบบกระโดด/วิ่ง สลับกับการยืดเหยียดและฝึกกล้ามเนื้อหลังเพื่อให้โครงสร้างร่างกายตั้งตรงเต็มส่วนสูง'
            ]
        };
    }
    if (age <= 29) {
        return {
            stageLabel: 'วัยผู้ใหญ่ตอนต้น (ชาย)',
            canGrowTaller: false,
            statusBadge: 'แผ่นกระดูกปิดแล้ว',
            summary: 'อายุ 20–29 ปี แผ่นกระดูกในเพศชายส่วนใหญ่ปิดสนิทแล้ว ความสูงตามกระดูกคงที่ แต่เป็นช่วงที่สร้างมวลกล้ามเนื้อและความแข็งแรงของกระดูกได้ดีที่สุด',
            tips: [
                'ฝึกกล้ามเนื้อหลัง ไหล่ และแกนกลางลำตัวเพื่อแก้หลังค่อม/ไหล่ห่อ ช่วยให้บุคลิกดูสูงและผึ่งผายขึ้นทันที',
                'สะสมมวลกระดูกสูงสุดด้วยการฝึกเวทเทรนนิ่งและกินโปรตีนให้เพียงพออย่างสม่ำเสมอ'
            ]
        };
    }
    if (age <= 49) {
        return {
            stageLabel: 'วัยทำงาน (ชาย)',
            canGrowTaller: false,
            statusBadge: 'เน้นรักษามวลกล้ามเนื้อ',
            summary: 'อายุ 30–49 ปี ความสูงคงที่แล้ว จุดสำคัญคือการรักษามวลกล้ามเนื้อ ระบบเผาผลาญ และความแข็งแรงของแนวกระดูกสันหลัง',
            tips: [
                'รักษามวลกล้ามเนื้อด้วยการฝึกเวทเทรนนิ่ง 2–4 วัน/สัปดาห์ และกินโปรตีนให้ครบตามน้ำหนักตัว',
                'ยืดเหยียดกล้ามเนื้อหลังและสะโพกเป็นประจำ ลดอาการปวดหลังจากการนั่งทำงานนานๆ'
            ]
        };
    }
    return {
        stageLabel: 'วัยผู้ใหญ่ตอนปลาย / สูงวัย (ชาย)',
        canGrowTaller: false,
        statusBadge: 'ดูแลมวลกระดูกและข้อ',
        summary: 'อายุ 50 ปีขึ้นไป ควรดูแลความหนาแน่นของมวลกระดูกและกล้ามเนื้อแกนกลาง เพื่อชะลอการยุบตัวของกระดูกสันหลังและคงส่วนสูงไว้ให้ดีที่สุด',
        tips: [
            'รับโปรตีนคุณภาพดี แคลเซียม และวิตามินดีให้ครบทุกวัน เพื่อชะลอการสูญเสียมวลกล้ามเนื้อและมวลกระดูก',
            'ออกกำลังกายแบบแรงต้านเบาๆ และเดินออกกำลังกายสม่ำเสมอเพื่อรักษาความแข็งแรงของข้อต่อและการทรงตัว'
        ]
    };
}

const THAI_MONTHS = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

const THAI_MONTHS_SHORT = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
];

/**
 * ดึงข้อมูลปฏิทินจริงของวันที่ผู้ใช้เปิดเว็บ (รองรับ 28/29/30/31 วันอัตโนมัติ)
 */
function getCalendarMonthInfo(nowDate) {
    const d = nowDate && typeof nowDate.getTime === 'function' && !Number.isNaN(nowDate.getTime()) ? nowDate : new Date();
    const year = d.getFullYear();
    const monthIndex = d.getMonth();
    const today = d.getDate();
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const firstWeekday = new Date(year, monthIndex, 1).getDay(); // 0=Sun..6=Sat
    const remainingDays = Math.max(1, daysInMonth - today + 1);
    const monthKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    return {
        year,
        thaiYear: year + 543,
        monthIndex,
        monthKey,
        monthName: THAI_MONTHS[monthIndex],
        monthShort: THAI_MONTHS_SHORT[monthIndex],
        today,
        daysInMonth,
        firstWeekday,
        remainingDays,
        todayLabel: `${today} ${THAI_MONTHS_SHORT[monthIndex]} ${year + 543}`,
        endOfMonthLabel: `${daysInMonth} ${THAI_MONTHS_SHORT[monthIndex]}`
    };
}

/**
 * คำนวณงบประมาณ + พลังงาน (Mifflin-St Jeor) + เป้าน้ำหนัก + ไกด์ปฏิบัติจริง
 */
function computeBudgetAndNutrition(state, nowDate) {
    const cal = getCalendarMonthInfo(nowDate);
    const monthScope = state.monthScope === 'full' ? 'full' : 'remaining';
    const activeDays = monthScope === 'full' ? cal.daysInMonth : cal.remainingDays;

    const hasBudget = state.income !== null;
    const income = hasBudget ? state.income : 0;
    const fixed = state.fixed !== null ? state.fixed : 0;
    const internet = state.internet !== null && state.internet !== undefined ? Number(state.internet) || 0 : 0;
    const debt = state.debt !== null && state.debt !== undefined ? Number(state.debt) || 0 : 0;
    // รายจ่ายเฉพาะเดือนนี้ — นับเฉพาะเมื่อตรงกับเดือนปฏิทินปัจจุบัน (ขึ้นเดือนใหม่รีเซ็ตเป็น 0 อัตโนมัติ)
    const oneOffActive = !state.oneOffMonthKey || state.oneOffMonthKey === cal.monthKey;
    const oneOffExpense = oneOffActive && state.oneOffExpense !== null && state.oneOffExpense !== undefined
        ? (Number(state.oneOffExpense) || 0)
        : 0;
    const oneOffNote = oneOffActive && typeof state.oneOffNote === 'string' ? state.oneOffNote.trim() : '';
    const savings = state.savings !== null ? state.savings : 0;
    const fuelRaw = state.fuelCost !== null && state.fuelCost !== undefined ? Number(state.fuelCost) : 0;
    const fuelCost = Number.isFinite(fuelRaw) && fuelRaw > 0 ? fuelRaw : 0;
    const fuelPeriod = state.fuelPeriod === 'month' ? 'month' : 'week';
    const monthlyFuel = fuelPeriod === 'week' ? (fuelCost * (activeDays / 7)) : fuelCost;

    const totalFixedObligations = fixed + internet + debt + oneOffExpense;
    const monthlyBudget = Math.max(0, income - totalFixedObligations - savings - monthlyFuel);
    const dailyBudget = monthlyBudget / activeDays;
    const weeklyBudget = dailyBudget * Math.min(7, activeDays);

    const hasNutrition = Boolean(
        state.gender &&
        state.age !== null &&
        state.weight !== null &&
        state.height !== null &&
        state.activity !== null &&
        state.goal &&
        state.meals !== null
    );

    if (!hasNutrition) {
        return {
            hasBudget,
            hasNutrition: false,
            cal,
            monthScope,
            monthDays: activeDays,
            internet,
            debt,
            oneOffExpense,
            oneOffNote,
            totalFixedObligations,
            monthlyFuel,
            monthlyBudget,
            weeklyBudget,
            dailyBudget
        };
    }

    const bmr = state.gender === 'male'
        ? (10 * state.weight) + (6.25 * state.height) - (5 * state.age) + 5
        : (10 * state.weight) + (6.25 * state.height) - (5 * state.age) - 161;
    const tdee = bmr * state.activity;

    const safeFloor = state.gender === 'male' ? 1500 : 1200;
    const pace = ['slow', 'standard', 'fast'].includes(state.pace) ? state.pace : 'standard';

    let targetKcal = tdee;
    let safeFloorTriggered = false;
    let proteinRatio = 1.3;

    if (state.goal === 'cut') {
        const deficitMap = { slow: 300, standard: 450, fast: 550 };
        targetKcal = tdee - deficitMap[pace];
        proteinRatio = 1.7;
    } else if (state.goal === 'bulk') {
        const surplusMap = { slow: 250, standard: 350, fast: 500 };
        targetKcal = tdee + surplusMap[pace];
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

    // BMI & Target Weight ETA
    const heightM = state.height / 100;
    const currentBmi = state.weight / (heightM * heightM);
    const targetWeight = state.targetWeight !== null ? state.targetWeight : null;
    const targetBmi = targetWeight !== null ? targetWeight / (heightM * heightM) : null;

    let targetWarning = '';
    let validTarget = false;
    let weightDelta = 0;
    let estimatedWeeks = null;
    let weeklyRateKg = 0;

    if (state.goal === 'cut' && targetWeight !== null) {
        if (targetWeight >= state.weight) {
            targetWarning = `เป้าหมายลดน้ำหนักควรน้อยกว่าน้ำหนักปัจจุบัน (${state.weight} กก.)`;
        } else {
            validTarget = true;
            weightDelta = state.weight - targetWeight;
            const actualDailyDeficit = Math.max(150, tdee - targetKcal);
            weeklyRateKg = (actualDailyDeficit * 7) / 7700;
            estimatedWeeks = Math.max(1, Math.ceil(weightDelta / weeklyRateKg));
            if (targetBmi < 18.5) {
                targetWarning = `หมายเหตุ: น้ำหนักเป้าหมาย ${targetWeight} กก. จะทำให้ค่า BMI อยู่ที่ ${targetBmi.toFixed(1)} ซึ่งต่ำกว่าเกณฑ์ปกติ (18.5) แนะนำตั้งเป้าหมายไม่ต่ำกว่า ${Math.ceil(18.5 * heightM * heightM)} กก.`;
            }
        }
    } else if (state.goal === 'bulk' && targetWeight !== null) {
        if (targetWeight <= state.weight) {
            targetWarning = `เป้าหมายเพิ่มน้ำหนักควรมากกว่าน้ำหนักปัจจุบัน (${state.weight} กก.)`;
        } else {
            validTarget = true;
            weightDelta = targetWeight - state.weight;
            const actualDailySurplus = Math.max(150, targetKcal - tdee);
            weeklyRateKg = (actualDailySurplus * 7) / 7700;
            estimatedWeeks = Math.max(1, Math.ceil(weightDelta / weeklyRateKg));
            if (targetBmi >= 25) {
                targetWarning = `หมายเหตุ: น้ำหนักเป้าหมาย ${targetWeight} กก. จะทำให้ค่า BMI อยู่ที่ ${targetBmi.toFixed(1)} ควรควบคู่กับการฝึกเวทเทรนนิ่งเพื่อเน้นเพิ่มมวลกล้ามเนื้อ`;
            }
        }
    }

    // Build practical tailored action guide
    const kcalPerMeal = Math.round(targetKcal / state.meals);
    const proteinPerMeal = Math.round(proteinG / state.meals);
    const waterLiters = Math.max(1.5, Math.min(4.5, (state.weight * 35) / 1000)).toFixed(1);

    const guideSteps = [];
    guideSteps.push(
        `จัดมื้ออาหาร ${state.meals} มื้อ/วัน: เฉลี่ยมื้อละประมาณ ${kcalPerMeal.toLocaleString('th-TH')} kcal และโปรตีนมื้อละ ~${proteinPerMeal} กรัม (ดูปริมาณวัตถุดิบที่ต้องซื้อจริงได้ในแท็บแผนอาหาร)`
    );

    if (state.goal === 'cut') {
        guideSteps.push(
            `วิธีลดน้ำหนักให้ไม่โยโย่: คุมแคลอรีให้ใกล้เคียง ${Math.round(targetKcal).toLocaleString('th-TH')} kcal/วัน กินโปรตีนให้ครบ ${proteinG} กรัมเพื่อรักษากล้ามเนื้อ และเพิ่มผัก (กะหล่ำปลี/ผักกาดขาว) เพื่อช่วยให้อิ่มนานขึ้น`
        );
        guideSteps.push(
            `ทางเลือกเวลาอยากของหวานหรือน้ำหวาน: เลือกเครื่องดื่มสูตร 0 แคล (เช่น โค้ก ซีโร่, เป๊ปซี่ไม่มีน้ำตาล, โออิชิ/ชิซึโอกะ ไม่มีน้ำตาล) หรือโยเกิร์ต/เฉาก๊วยในงบส่วนต่างแทนขนมน้ำตาลสูง`
        );
    } else if (state.goal === 'bulk') {
        guideSteps.push(
            `วิธีเพิ่มน้ำหนักแบบได้กล้ามเนื้อ (Lean Bulk): กินให้ถึง ${Math.round(targetKcal).toLocaleString('th-TH')} kcal/วันอย่างสม่ำเสมอ เพิ่มข้าวและโปรตีนจากอกไก่ ไข่ไก่ หรือเสริมนมถั่วเหลืองแลคตาซอยระหว่างมื้อหากกินข้าวทีเดียวไม่หมด`
        );
        guideSteps.push(
            `การออกกำลังกายควบคู่: แนะนำฝึกเวทเทรนนิ่งหรือบอดี้เวท 3–4 วัน/สัปดาห์ (ครั้งละ 30–45 นาที) เพื่อกระตุ้นให้ร่างกายนำพลังงานส่วนเกินไปสร้างกล้ามเนื้อแทนการสะสมไขมัน`
        );
    } else {
        guideSteps.push(
            `วิธีรักษาน้ำหนักให้คงที่: คุมพลังงานให้อยู่ใกล้เคียง ${Math.round(targetKcal).toLocaleString('th-TH')} kcal/วัน รักษาโปรตีนไม่ต่ำกว่า ${proteinG} กรัม/วัน และสลับเมนูอาหารในแต่ละสัปดาห์เพื่อไม่ให้เบื่อ`
        );
    }

    guideSteps.push(
        `ดื่มน้ำและติดตามผล: ดื่มน้ำเปล่าให้ได้ประมาณ ${waterLiters} ลิตร/วัน นอนหลับ 7–8 ชม. และชั่งน้ำหนักตอนเช้าหลังตื่นสัปดาห์ละ 1–2 ครั้ง หากผ่านไป 2 สัปดาห์น้ำหนักยังไม่ขยับตามเป้าให้ปรับแคลอรีเพิ่ม/ลดครั้งละ 150–200 kcal`
    );

    const ageStage = getAgeStageAndHeightGuide(state.gender, state.age);

    return {
        hasBudget,
        hasNutrition: true,
        cal,
        monthScope,
        monthDays: activeDays,
        internet,
        debt,
        oneOffExpense,
        oneOffNote,
        totalFixedObligations,
        monthlyFuel,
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
        fPct,
        currentBmi,
        targetWeight,
        targetBmi,
        targetWarning,
        validTarget,
        weightDelta,
        weeklyRateKg,
        estimatedWeeks,
        guideSteps,
        ageStage
    };
}

const PROTEIN_META = {
    chicken_breast: { label: 'อกไก่ดิบ (ลอกหนัง)', proteinPerKg: 230, storageType: 'fresh', unit: 'กก.' },
    pork_loin: { label: 'หมูสันนอก (ไขมันต่ำ)', proteinPerKg: 210, storageType: 'fresh', unit: 'กก.' },
    pork_tenderloin: { label: 'หมูสันใน (นุ่ม ลีน)', proteinPerKg: 210, storageType: 'fresh', unit: 'กก.' },
    pork_mince: { label: 'หมูสับ / หมูบด (ติดมันน้อย)', proteinPerKg: 180, storageType: 'fresh', unit: 'กก.' },
    seafood: { label: 'อาหารทะเล (ปลา/กุ้ง/ปลาหมึก)', proteinPerKg: 190, storageType: 'fresh', unit: 'กก.' },
    canned_tuna: { label: 'ทูน่ากระป๋อง (โปรตีนทางเลือก)', proteinPerUnit: 28, storageType: 'dry', unit: 'กระป๋อง' }
};

/**
 * แปลงเป้าหมายสารอาหารเป็นรายการวัตถุดิบหลักและต้นทุนจริงจากแบรนด์ที่ถูกที่สุด
 * คิดตามหน่วยขายจริงหน้าแคชเชียร์: สินค้าบรรจุแพ็ค/แผง/ถุง/กระป๋อง/ขวด ปัดขึ้นเป็นจำนวนแพ็คเต็มจริง
 */
function computeShoppingPlan(nutrition, priceData, selectedStores = 'all', selectedProteins = [], selectedExtras = [], periodDays = 7) {
    if (!priceData || !Array.isArray(priceData.items) || priceData.items.length === 0) {
        return null;
    }

    const days = Math.max(1, Number(periodDays) || 7);
    const extras = new Set(Array.isArray(selectedExtras) ? selectedExtras : []);
    const activeProteins = Array.isArray(selectedProteins)
        ? selectedProteins.filter(p => Boolean(PROTEIN_META[p]))
        : [];

    if (activeProteins.length === 0 && extras.size === 0) {
        return { emptySelection: true, dailyCost: 0, periodCheckoutCost: 0, plan: [], proteinNote: '' };
    }

    const formatAlternatives = (opts) => opts.slice(1, 3).map(o =>
        `${o.item.brand} ${fmtPriceNum(o.best.price)} ฿/${o.item.unit} (${o.best.name})`
    );

    // เลือก SKU ที่จ่ายจริงหน้าแคชเชียร์คุ้มที่สุดสำหรับจำนวนที่ต้องการในรอบ periodDays
    // หากมีตัวเลือกที่ราคาจ่ายจริงต่างกันไม่เกิน 5% (หรือ 5 บาท) ให้เลือกแพ็คที่ราคาต่อหน่วยคุ้มกว่า (เช่น 1 แผง 30 ฟอง 139฿ คุ้มกว่าซื้อ 6 แพ็คเล็ก 138฿)
    const pickBestPackagedOption = (opts, neededTotal) => {
        if (!opts || opts.length === 0) return null;
        const computed = opts.map(o => {
            const packSize = Number(o.item.baseAmount) > 0 ? Number(o.item.baseAmount) : 1;
            const packsToBuy = Math.max(1, Math.ceil(neededTotal / packSize));
            const checkoutCost = packsToBuy * o.best.price;
            return {
                ...o,
                packSize,
                packsToBuy,
                boughtUnits: packsToBuy * packSize,
                checkoutCost
            };
        });
        const minCheckout = Math.min(...computed.map(c => c.checkoutCost));
        const valueThreshold = Math.max(minCheckout * 1.05, minCheckout + 5);
        const ranked = computed.sort((a, b) => {
            const aNear = a.checkoutCost <= valueThreshold;
            const bNear = b.checkoutCost <= valueThreshold;
            if (aNear && bNear) {
                return a.unitPrice - b.unitPrice || a.packsToBuy - b.packsToBuy || a.checkoutCost - b.checkoutCost;
            }
            return a.checkoutCost - b.checkoutCost || a.unitPrice - b.unitPrice;
        });
        return {
            best: ranked[0],
            alternatives: formatAlternatives(ranked)
        };
    };

    const extraRows = [];
    let baseProtein = 0;

    // ไข่ไก่ (ขายเป็นแผง 30 / แพ็ก 10 / แพ็ก 4 ฟอง — ห้ามแบ่งฟองขาย!)
    if (extras.has('eggs')) {
        const eggOpts = getGroupOptions(priceData, 'eggs', selectedStores);
        const eggsPerDay = 3;
        const picked = pickBestPackagedOption(eggOpts, eggsPerDay * days);
        if (picked) {
            baseProtein += eggsPerDay * 6.3;
            const b = picked.best;
            extraRows.push({
                name: 'ไข่ไก่สด เบอร์ 2',
                storageType: 'fresh',
                isPackaged: true,
                packUnitLabel: b.packSize === 30 ? 'แผง' : 'แพ็ก',
                packSize: b.packSize,
                packsToBuy: b.packsToBuy,
                boughtUnits: b.boughtUnits,
                checkoutCost: b.checkoutCost,
                brandLabel: `${b.item.brand} — ${b.item.name} (${fmtPriceNum(b.best.price)} ฿ / ${b.item.unit})`,
                alternatives: picked.alternatives,
                dailyQty: eggsPerDay,
                unit: 'ฟอง',
                costPerUnit: b.unitPrice,
                store: b.best.name,
                macro: `โปรตีน ~${(eggsPerDay * 6.3).toFixed(1)} g`
            });
        }
    }

    // ข้าวสารดิบ (ขายเป็นถุง 2 กก. / 5 กก. — ห้ามแบ่งขายเป็นเศษกิโล!)
    if (extras.has('rice')) {
        const riceOpts = getGroupOptions(priceData, 'rice', selectedStores);
        const riceKgPerDay = Math.max(0.1, (nutrition.carbsG - 14) / 790);
        const picked = pickBestPackagedOption(riceOpts, riceKgPerDay * days);
        if (picked) {
            baseProtein += riceKgPerDay * 10 * 7;
            const b = picked.best;
            extraRows.push({
                name: 'ข้าวสารดิบ',
                storageType: 'dry',
                isPackaged: true,
                packUnitLabel: 'ถุง',
                packSize: b.packSize,
                packsToBuy: b.packsToBuy,
                boughtUnits: b.boughtUnits,
                checkoutCost: b.checkoutCost,
                brandLabel: `${b.item.brand} — ${b.item.name} (${fmtPriceNum(b.best.price)} ฿ / ${b.item.unit})`,
                alternatives: picked.alternatives,
                dailyQty: riceKgPerDay,
                unit: 'กก.',
                costPerUnit: b.unitPrice,
                store: b.best.name,
                macro: `คาร์บ ~${Math.round(riceKgPerDay * 790)} g`
            });
        }
    }

    // ปลากระป๋อง (ขายเป็นกระป๋องเต็ม หรือ แพ็ก 10 — ห้ามซื้อ 3.5 กระป๋อง!)
    if (extras.has('canned_fish')) {
        const cannedOpts = getGroupOptions(priceData, 'canned_fish', selectedStores);
        const cannedPerDay = 0.5;
        const picked = pickBestPackagedOption(cannedOpts, cannedPerDay * days);
        if (picked) {
            baseProtein += cannedPerDay * 18;
            const b = picked.best;
            extraRows.push({
                name: 'ปลากระป๋องในซอสมะเขือเทศ',
                storageType: 'dry',
                isPackaged: true,
                packUnitLabel: b.packSize > 1 ? 'แพ็ก' : 'กระป๋อง',
                packSize: b.packSize,
                packsToBuy: b.packsToBuy,
                boughtUnits: b.boughtUnits,
                checkoutCost: b.checkoutCost,
                brandLabel: `${b.item.brand} — ${b.item.name} (${fmtPriceNum(b.best.price)} ฿ / ${b.item.unit})`,
                alternatives: picked.alternatives,
                dailyQty: cannedPerDay,
                unit: 'กระป๋อง',
                costPerUnit: b.unitPrice,
                store: b.best.name,
                macro: `โปรตีน ~${Math.round(cannedPerDay * 18)} g`
            });
        }
    }

    // กะหล่ำปลีสด (ชั่งกิโลขายจริง)
    if (extras.has('cabbage')) {
        const cabbageOpts = getGroupOptions(priceData, 'cabbage', selectedStores);
        if (cabbageOpts[0]) {
            const cabbageKgPerDay = 0.2;
            baseProtein += cabbageKgPerDay * 10 * 1.3;
            extraRows.push({
                name: 'กะหล่ำปลีสด',
                storageType: 'fresh',
                isPackaged: false,
                checkoutCost: cabbageKgPerDay * days * cabbageOpts[0].unitPrice,
                brandLabel: `${cabbageOpts[0].item.brand} (${fmtPriceNum(cabbageOpts[0].best.price)} ฿ / ${cabbageOpts[0].item.unit})`,
                alternatives: formatAlternatives(cabbageOpts),
                dailyQty: cabbageKgPerDay,
                unit: 'กก.',
                costPerUnit: cabbageOpts[0].unitPrice,
                store: cabbageOpts[0].best.name,
                macro: 'ใยอาหารและวิตามิน'
            });
        }
    }

    // ผักกาดขาวสด (ชั่งกิโลขายจริง)
    if (extras.has('chinese_cabbage')) {
        const ccOpts = getGroupOptions(priceData, 'chinese_cabbage', selectedStores);
        if (ccOpts[0]) {
            const ccKgPerDay = 0.15;
            baseProtein += ccKgPerDay * 10 * 1.2;
            extraRows.push({
                name: 'ผักกาดขาวสด',
                storageType: 'fresh',
                isPackaged: false,
                checkoutCost: ccKgPerDay * days * ccOpts[0].unitPrice,
                brandLabel: `${ccOpts[0].item.brand} (${fmtPriceNum(ccOpts[0].best.price)} ฿ / ${ccOpts[0].item.unit})`,
                alternatives: formatAlternatives(ccOpts),
                dailyQty: ccKgPerDay,
                unit: 'กก.',
                costPerUnit: ccOpts[0].unitPrice,
                store: ccOpts[0].best.name,
                macro: 'ใยอาหารและวิตามิน'
            });
        }
    }

    // โซนเครื่องปรุงและน้ำมันปรุงอาหาร (จ่ายเต็มขวด/ซอง/ถุงจริง!)
    const SEASONING_GROUPS = [
        { key: 'oil', name: 'น้ำมันพืชสำหรับทำอาหาร', unit: 'ขวด', macro: 'ไขมันปรุงอาหาร' },
        { key: 'soy_sauce', name: 'ซีอิ๊วขาว / ซอสปรุงรส', unit: 'ขวด', macro: 'เครื่องปรุงรส' },
        { key: 'fish_sauce', name: 'น้ำปลาแท้', unit: 'ขวด', macro: 'เครื่องปรุงรส' },
        { key: 'oyster_sauce', name: 'ซอสหอยนางรม', unit: 'ขวด', macro: 'เครื่องปรุงรส' },
        { key: 'seasoning_powder', name: 'ผงปรุงรส (หมู/ไก่)', unit: 'ซอง', macro: 'เครื่องปรุงรส' },
        { key: 'chili_tomato_sauce', name: 'ซอสพริก / ซอสมะเขือเทศ', unit: 'ขวด', macro: 'ซอสจิ้ม / ปรุงรส' },
        { key: 'sugar', name: 'น้ำตาลทรายขาว', unit: 'ถุง', macro: 'เครื่องปรุงรส' },
        { key: 'salt', name: 'เกลือป่นเสริมไอโอดีน', unit: 'ถุง', macro: 'เครื่องปรุงรส' }
    ];

    SEASONING_GROUPS.forEach(sg => {
        if (!extras.has(sg.key)) return;
        const opts = getGroupOptions(priceData, sg.key, selectedStores);
        if (!opts[0]) return;
        // เรียงตามราคาต่อขวด/ซองที่จ่ายจริงถูกที่สุด
        const byShelfPrice = [...opts].sort((a, b) => a.best.price - b.best.price);
        const pick = byShelfPrice[0];
        extraRows.push({
            name: sg.name,
            storageType: 'dry',
            isPackaged: true,
            packUnitLabel: sg.unit,
            packSize: 1,
            packsToBuy: 1,
            boughtUnits: 1,
            checkoutCost: pick.best.price,
            brandLabel: `${pick.item.brand} — ${pick.item.name} (${fmtPriceNum(pick.best.price)} ฿ / ${pick.item.unit})`,
            alternatives: formatAlternatives(byShelfPrice),
            dailyQty: 1 / 30,
            unit: sg.unit,
            costPerUnit: pick.best.price,
            store: pick.best.name,
            macro: sg.macro
        });
    });

    const remainingProtein = Math.max(0, nutrition.proteinG - baseProtein);

    // กรองเฉพาะโปรตีนที่มีขายจริงในห้างที่เลือก
    const availableProteins = [];
    const unavailableProteins = [];
    activeProteins.forEach(groupId => {
        const opts = getGroupOptions(priceData, groupId, selectedStores);
        if (opts.length > 0) availableProteins.push({ groupId, opts });
        else unavailableProteins.push(groupId);
    });

    let proteinNote = '';
    if (activeProteins.length > 0 && availableProteins.length === 0 && remainingProtein > 0) {
        const fallbackOrder = ['chicken_breast', 'pork_mince', 'seafood', 'canned_tuna'];
        for (const fb of fallbackOrder) {
            const opts = getGroupOptions(priceData, fb, selectedStores);
            if (opts.length > 0) {
                availableProteins.push({ groupId: fb, opts });
                const storeName = Array.isArray(selectedStores)
                    ? selectedStores.map(k => STORE_LABELS[k] || k).join(' / ')
                    : (selectedStores === 'all' ? 'ห้างที่เลือก' : (STORE_LABELS[selectedStores] || selectedStores));
                proteinNote = `${storeName} ไม่มีเนื้อสัตว์ที่คุณเลือก ระบบจึงสลับใช้${PROTEIN_META[fb].label}ที่มีขายในร้านแทน`;
                break;
            }
        }
    } else if (unavailableProteins.length > 0) {
        const missingNames = unavailableProteins.map(id => PROTEIN_META[id].label).join(', ');
        const storeName = Array.isArray(selectedStores)
            ? selectedStores.map(k => STORE_LABELS[k] || k).join(' / ')
            : (selectedStores === 'all' ? 'ห้างที่เลือก' : (STORE_LABELS[selectedStores] || selectedStores));
        proteinNote = `${storeName} ไม่มี ${missingNames} ระบบจึงเฉลี่ยโปรตีนไปยังเนื้อสัตว์อื่นที่คุณเลือกไว้แทน`;
    }

    const proteinRows = [];
    if (remainingProtein > 0 && availableProteins.length > 0) {
        const perSourceProtein = remainingProtein / availableProteins.length;
        availableProteins.forEach(({ groupId, opts }) => {
            const meta = PROTEIN_META[groupId];
            const perUnitProtein = meta.proteinPerKg || meta.proteinPerUnit || 200;
            const dailyQty = perSourceProtein / perUnitProtein;

            if (groupId === 'canned_tuna') {
                const picked = pickBestPackagedOption(opts, dailyQty * days);
                const b = picked.best;
                proteinRows.push({
                    name: meta.label,
                    storageType: meta.storageType,
                    isPackaged: true,
                    packUnitLabel: 'กระป๋อง',
                    packSize: b.packSize,
                    packsToBuy: b.packsToBuy,
                    boughtUnits: b.boughtUnits,
                    checkoutCost: b.checkoutCost,
                    brandLabel: `${b.item.brand} — ${b.item.name} (${fmtPriceNum(b.best.price)} ฿ / ${b.item.unit})`,
                    alternatives: picked.alternatives,
                    dailyQty,
                    unit: meta.unit,
                    costPerUnit: b.unitPrice,
                    store: b.best.name,
                    macro: `โปรตีน ~${Math.round(dailyQty * perUnitProtein)} g`
                });
            } else {
                const pick = opts[0];
                proteinRows.push({
                    name: meta.label,
                    storageType: meta.storageType,
                    isPackaged: false,
                    checkoutCost: dailyQty * days * pick.unitPrice,
                    brandLabel: `${pick.item.brand} — ${pick.item.name} (${fmtPriceNum(pick.best.price)} ฿ / ${pick.item.unit})`,
                    alternatives: formatAlternatives(opts),
                    dailyQty,
                    unit: meta.unit,
                    costPerUnit: pick.unitPrice,
                    store: pick.best.name,
                    macro: `โปรตีน ~${Math.round(dailyQty * perUnitProtein)} g`
                });
            }
        });
    }

    const plan = [...proteinRows, ...extraRows].filter(item => item.dailyQty > 0.001);
    if (plan.length === 0) return { emptySelection: true, dailyCost: 0, periodCheckoutCost: 0, plan: [], proteinNote };

    const periodCheckoutCost = plan.reduce((sum, r) => sum + r.checkoutCost, 0);
    const dailyCost = periodCheckoutCost / days;
    return { emptySelection: false, dailyCost, periodCheckoutCost, plan, proteinNote };
}

/**
 * คำนวณแผนอยู่รอดตามวันจริงของเดือนปัจจุบัน สำหรับโหมดซื้อข้าวกินตามร้าน (คิดต่อมื้อ)
 */
function computeEatingOutPlan(state, budgetResult, nowDate) {
    const cal = (budgetResult && budgetResult.cal) ? budgetResult.cal : getCalendarMonthInfo(nowDate);
    const monthScope = state.monthScope === 'full' ? 'full' : 'remaining';
    const activeStartDay = monthScope === 'full' ? 1 : cal.today;
    const totalActiveDays = monthScope === 'full' ? cal.daysInMonth : cal.remainingDays;
    const targetMealsPerDay = clampNum(state.meals, 2, 4, 3);
    const eggPrice = clampNum(state.eatEggPrice, 0, 100, 10);

    // ค่าเริ่มต้นที่สมจริงสำหรับชีวิตจริง: กินร้านอย่างน้อยวันละ 1 มื้อ (50฿) + ที่เหลือทำกินเอง
    const makeDefaultDayPlan = () => ({
        eatOutCount: 1,
        meals: [
            { price: 50, egg: false },
            { price: 45, egg: false },
            { price: 45, egg: false },
            { price: 45, egg: false }
        ],
        drink: 0
    });

    const calcSingleDayPlan = (plan) => {
        const rawCount = plan && plan.eatOutCount !== undefined ? plan.eatOutCount : (plan && plan.mealCount !== undefined ? plan.mealCount : 1);
        const eatOutCount = clampNum(rawCount, 0, 4, 1);
        const cookMealCount = Math.max(0, targetMealsPerDay - eatOutCount);
        const rawMeals = Array.isArray(plan && plan.meals) ? plan.meals : [];
        const meals = [];
        let mealCost = 0;
        let eggCount = 0;
        let kcal = 0;
        let protein = 0;
        for (let i = 0; i < eatOutCount; i++) {
            const m = rawMeals[i] || {};
            const p = clampNum(m.price, 0, 500, i === 0 ? 50 : 45);
            const hasEgg = p > 0 && Boolean(m.egg);
            meals.push({ price: p, egg: hasEgg });
            mealCost += p;
            if (hasEgg) eggCount++;
            if (p > 0) {
                kcal += p <= 45 ? 500 : (p <= 55 ? 640 : 720);
                protein += p <= 45 ? 20 : (p <= 55 ? 27 : 30);
            }
        }
        const drink = eatOutCount > 0 ? clampNum(plan && plan.drink, 0, 500, 0) : 0;
        const total = mealCost + (eggCount * eggPrice) + drink;
        kcal += eggCount * 115;
        protein += eggCount * 6.5;
        return {
            eatOutCount,
            mealCount: eatOutCount,
            cookMealCount,
            meals,
            drink,
            mealCost,
            eggCount,
            total,
            kcal,
            protein
        };
    };

    const defaultPlanCalc = calcSingleDayPlan(makeDefaultDayPlan());
    const defaultDailyTotal = defaultPlanCalc.total;

    // คำนวณแยกอิสระทีละวัน: แต่ละวันมีได้ทั้งมื้อกินร้าน (0–4 มื้อ) + มื้อทำกินเองที่เหลือ
    const dayPlansMap = (state.eatOutCalendarMonthKey === cal.monthKey && state.eatOutDayPlans && typeof state.eatOutDayPlans === 'object')
        ? state.eatOutDayPlans
        : {};
    let monthlyTotal = 0;
    let totalKcalSum = 0;
    let totalProteinSum = 0;
    let totalEatOutMeals = 0;
    let totalCookMeals = 0;
    let totalEggsSum = 0;
    let eatOutDaysCount = 0;
    let fullCookDaysCount = 0;
    let hybridDaysCount = 0;
    let customDaysCount = 0;
    const perDayDetails = {};

    for (let d = activeStartDay; d <= cal.daysInMonth; d++) {
        const key = String(d);
        const hasPlan = Boolean(dayPlansMap[key] && typeof dayPlansMap[key] === 'object');
        const detail = calcSingleDayPlan(hasPlan ? dayPlansMap[key] : makeDefaultDayPlan());
        if (hasPlan) customDaysCount++;
        perDayDetails[key] = { ...detail, isCustom: hasPlan };
        monthlyTotal += detail.total;
        totalKcalSum += detail.kcal;
        totalProteinSum += detail.protein;
        totalEatOutMeals += detail.eatOutCount;
        totalCookMeals += detail.cookMealCount;
        totalEggsSum += detail.eggCount;
        if (detail.eatOutCount > 0) {
            eatOutDaysCount++;
            if (detail.cookMealCount > 0) hybridDaysCount++;
        } else {
            fullCookDaysCount++;
        }
    }

    // แปลงจำนวนมื้อทำกินเองทั้งหมดเป็น "จำนวนวันเทียบเท่า" เพื่อคำนวณวัตถุดิบซุปเปอร์ให้พอดีไม่ซื้อเกินจนเน่า
    const effectiveCookDays = totalCookMeals > 0 ? (totalCookMeals / targetMealsPerDay) : 0;
    const cookDaysCount = Math.round(effectiveCookDays * 10) / 10;
    const monthDays = totalActiveDays;
    const dailyTotal = totalActiveDays > 0 ? (monthlyTotal / totalActiveDays) : defaultDailyTotal;
    const weeklyTotal = dailyTotal * Math.min(7, totalActiveDays);
    const mealsPerDay = totalActiveDays > 0 ? Math.max(1, Math.round(totalEatOutMeals / totalActiveDays)) : 1;
    const eggCountPerDay = totalActiveDays > 0 ? Math.round(totalEggsSum / totalActiveDays) : 0;
    const mealPrice = totalEatOutMeals > 0 ? Math.round((monthlyTotal - (totalEggsSum * eggPrice)) / totalEatOutMeals) : 50;
    const drinkPerDay = 0;
    const mealBreakdownText = totalEatOutMeals > 0
        ? `กินร้านรวม ${totalEatOutMeals} มื้อ (เฉลี่ย ~${Math.round(dailyTotal)} ฿/วัน) + ทำกินเอง ${totalCookMeals} มื้อ`
        : `ทำกินเองครบทุกมื้อ (${totalCookMeals} มื้อ)`;

    const hasBudget = Boolean(budgetResult && budgetResult.hasBudget);
    const monthlyBudget = hasBudget ? budgetResult.monthlyBudget : 0;
    const dailyBudget = hasBudget ? budgetResult.dailyBudget : 0;
    const weeklyBudget = hasBudget ? budgetResult.weeklyBudget : 0;
    const monthlyDiff = monthlyBudget - monthlyTotal;

    const estDailyKcal = eatOutDaysCount > 0 ? Math.round(totalKcalSum / eatOutDaysCount) : 0;
    const estDailyProtein = eatOutDaysCount > 0 ? Math.round(totalProteinSum / eatOutDaysCount) : 0;
    const compareMealsCount = Math.max(1, mealsPerDay || 1);

    const tiers = [
        { label: 'ธรรมดา 40 ฿ (ไม่เพิ่มไข่)', price: 40, eggs: 0 },
        { label: 'ธรรมดา 40 ฿ + ไข่วันละ 1 ฟอง', price: 40, eggs: 1 },
        { label: 'ธรรมดา 45 ฿ (ไม่เพิ่มไข่)', price: 45, eggs: 0 },
        { label: 'ธรรมดา 45 ฿ + ไข่วันละ 1 ฟอง', price: 45, eggs: 1 },
        { label: 'พิเศษ 50 ฿ (ไม่เพิ่มไข่)', price: 50, eggs: 0 },
        { label: 'พิเศษ 50 ฿ + ไข่วันละ 1 ฟอง', price: 50, eggs: 1 },
        { label: 'พิเศษ 55 ฿ (ไม่เพิ่มไข่)', price: 55, eggs: 0 },
        { label: 'พิเศษ 55 ฿ + ไข่วันละ 1 ฟอง', price: 55, eggs: 1 },
        { label: 'พิเศษ 55 ฿ + เพิ่มไข่ทุกมื้อ', price: 55, eggs: compareMealsCount }
    ];

    const comparisonRows = tiers.map(t => {
        const dCost = (compareMealsCount * t.price) + (t.eggs * eggPrice) + drinkPerDay;
        const wCost = dCost * 7;
        const mCost = dCost * monthDays;
        const mDiff = monthlyBudget - mCost;
        let status = 'none';
        if (hasBudget) {
            if (mDiff >= 300) status = 'ok';
            else if (mDiff >= 0) status = 'tight';
            else status = 'over';
        }
        return {
            label: t.label,
            mealPrice: t.price,
            eggsPerDay: t.eggs,
            dailyCost: dCost,
            weeklyCost: wCost,
            monthlyCost: mCost,
            monthlyDiff: mDiff,
            status
        };
    });

    // คำแนะนำแผนผสมอัจฉริยะเพื่อให้รอดครบ 30-31 วัน
    let smartMixHint = '';
    if (hasBudget) {
        const usablePerDay = Math.max(0, dailyBudget - drinkPerDay);
        const avgPerMeal = usablePerDay / mealsPerDay;
        if (usablePerDay <= 0) {
            smartMixHint = 'งบค่าอาหารหลังหักค่าใช้จ่ายคงที่ เงินเก็บ และค่าน้ำมันไม่เพียงพอ กรุณาปรับลดเป้าหมายเงินเก็บหรือลดค่าใช้จ่ายส่วนอื่นก่อน';
        } else if (avgPerMeal < 40) {
            const twoMealAvg = usablePerDay / 2;
            if (mealsPerDay >= 3 && twoMealAvg >= 40) {
                smartMixHint = `งบค่าข้าวเฉลี่ย ${Math.floor(usablePerDay)} ฿/วัน หากกิน 3 มื้อจะตกมื้อละ ${Math.floor(avgPerMeal)} ฿ (ต่ำกว่าจานละ 40 ฿) แนะนำปรับเป็น 2 มื้อหลัก (มื้อละ ${Math.min(55, Math.floor(twoMealAvg))} ฿) หรือสลับทำกินเองบางวันจะช่วยให้อยู่รอดครบ ${monthDays} วันได้`;
            } else {
                smartMixHint = `งบค่าข้าวเฉลี่ย ${Math.floor(usablePerDay)} ฿/วัน ค่อนข้างตึงสำหรับการซื้อข้าวร้านทุกมื้อ แนะนำสลับใช้ "โหมดซื้อวัตถุดิบทำกินเอง" (หุงข้าว + ไข่ไก่ + อกไก่) จะประหยัดกว่าและอยู่รอดครบ ${monthDays} วันได้จริง`;
            }
        } else if (monthlyDiff >= 0) {
            smartMixHint = `แผนที่คุณเลือก (${mealsPerDay} มื้อ × ${mealPrice} ฿${eggCountPerDay > 0 ? ` + ไข่ ${eggCountPerDay} ฟอง` : ''}${drinkPerDay > 0 ? ` + น้ำ ${drinkPerDay} ฿` : ''} = ${Math.round(dailyTotal)} ฿/วัน) อยู่รอดครบ ${monthDays} วันได้จริง และยังมีเงินเหลือ ${formatMoney(monthlyDiff)} สำหรับของหวาน เครื่องดื่ม หรือเก็บสำรอง`;
        } else {
            const maxNormalAffordable = Math.floor(avgPerMeal / 5) * 5;
            const capped = Math.min(55, Math.max(40, maxNormalAffordable));
            const remPerDay = Math.floor(usablePerDay - (capped * mealsPerDay));
            const extraHint = remPerDay >= eggPrice
                ? ` และยังเพิ่มไข่ได้วันละ ${Math.min(mealsPerDay, Math.floor(remPerDay / eggPrice))} ฟอง (+${eggPrice} ฿/ฟอง)`
                : ' (งดเพิ่มไข่ในวันปกติ)';
            smartMixHint = `แผนที่เลือกเกินงบเดือนละ ${formatMoney(Math.abs(monthlyDiff))} — เพื่อให้รอดครบ ${monthDays} วันด้วยงบวันละ ${Math.floor(usablePerDay)} ฿ แนะนำปรับเป็นมื้อละ ${capped} ฿ (${mealsPerDay} มื้อ/วัน)${extraHint}`;
        }
    }

    return {
        cal,
        monthScope,
        targetMealsPerDay,
        totalActiveDays,
        eatOutDaysCount,
        fullCookDaysCount,
        hybridDaysCount,
        totalEatOutMeals,
        totalCookMeals,
        effectiveCookDays,
        cookDaysCount,
        customDaysCount,
        defaultDailyTotal,
        monthDays,
        mealsPerDay,
        perDayDetails,
        mealBreakdownText,
        mealPrice,
        eggPrice,
        eggCountPerDay,
        drinkPerDay,
        dailyTotal,
        weeklyTotal,
        monthlyTotal,
        hasBudget,
        monthlyBudget,
        weeklyBudget,
        dailyBudget,
        monthlyDiff,
        estDailyKcal,
        estDailyProtein,
        comparisonRows,
        smartMixHint
    };
}
