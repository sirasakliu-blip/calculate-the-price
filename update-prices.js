'use strict';

const fs = require('fs');
const path = require('path');

const PRICES_FILE = path.join(__dirname, 'prices-latest.json');
const REQUEST_TIMEOUT_MS = 10000;
const MIN_DELAY_MS = 1500;
const MAX_DELAY_MS = 4000;
const STORES = ['lotus', 'makro', 'seven', 'cj'];

// สามารถตั้งค่าลิงก์ Google Sheets ที่ Publish เป็น CSV ผ่าน GitHub Secret ชื่อ SHEET_CSV_URL
// รูปแบบหัวคอลัมน์ในชีต: id,lotus,makro,seven,cj
const SHEET_CSV_URL = (process.env.SHEET_CSV_URL || '').trim();

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
];

function formatThaiDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric'
  }).formatToParts(date);

  const day = Number(parts.find(p => p.type === 'day').value);
  const month = Number(parts.find(p => p.type === 'month').value);
  const yearBE = Number(parts.find(p => p.type === 'year').value) + 543;

  return `${day} ${THAI_MONTHS_SHORT[month - 1]} ${yearBE}`;
}

function isValidPrice(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function normalizePrice(value) {
  return Math.round(value * 100) / 100;
}

function sleepRandom(minMs = MIN_DELAY_MS, maxMs = MAX_DELAY_MS) {
  const ms = Math.floor(minMs + Math.random() * (maxMs - minMs + 1));
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * แหล่งข้อมูลราคาสาธารณะรายสินค้า (ต่อ URL จริงได้เฉพาะแหล่งที่เปิดให้ดึงข้อมูลได้โดยไม่ติด Anti-bot)
 * รองรับ type: 'json' | 'jsonld' | 'html'
 * หากปล่อยเป็น null ระบบจะข้ามและคงราคาล่าสุดเดิมไว้ (Fallback) อัตโนมัติ
 */
const SOURCE_CONFIG = {
  chicken_aro: { lotus: null, makro: null, seven: null, cj: null },
  chicken_lotus: { lotus: null, makro: null, seven: null, cj: null },
  chicken_cp: { lotus: null, makro: null, seven: null, cj: null },
  chicken_betagro: { lotus: null, makro: null, seven: null, cj: null },
  chicken_tfg: { lotus: null, makro: null, seven: null, cj: null },
  eggs_aro_30: { lotus: null, makro: null, seven: null, cj: null },
  eggs_lotus_30: { lotus: null, makro: null, seven: null, cj: null },
  eggs_cp_10: { lotus: null, makro: null, seven: null, cj: null },
  eggs_betagro_10: { lotus: null, makro: null, seven: null, cj: null },
  eggs_cp_4: { lotus: null, makro: null, seven: null, cj: null },
  rice_aro_5kg: { lotus: null, makro: null, seven: null, cj: null },
  rice_lotus_5kg: { lotus: null, makro: null, seven: null, cj: null },
  rice_hongthong_5kg: { lotus: null, makro: null, seven: null, cj: null },
  rice_chat_5kg: { lotus: null, makro: null, seven: null, cj: null },
  rice_panomrung_5kg: { lotus: null, makro: null, seven: null, cj: null },
  rice_chat_2kg: { lotus: null, makro: null, seven: null, cj: null },
  rice_hongthong_2kg: { lotus: null, makro: null, seven: null, cj: null },
  canned_fish_roza: { lotus: null, makro: null, seven: null, cj: null },
  canned_fish_3chefs: { lotus: null, makro: null, seven: null, cj: null },
  canned_fish_pumpui: { lotus: null, makro: null, seven: null, cj: null },
  canned_fish_maekrua: { lotus: null, makro: null, seven: null, cj: null },
  canned_fish_roza_200: { lotus: null, makro: null, seven: null, cj: null },
  canned_fish_3chefs_200: { lotus: null, makro: null, seven: null, cj: null },
  canned_fish_roza_pack10: { lotus: null, makro: null, seven: null, cj: null },
  canned_fish_3chefs_pack10: { lotus: null, makro: null, seven: null, cj: null },
  canned_tuna_sealect: { lotus: null, makro: null, seven: null, cj: null },
  cabbage_fresh: { lotus: null, makro: null, seven: null, cj: null },
  chinese_cabbage_fresh: { lotus: null, makro: null, seven: null, cj: null },
  pork_aro: { lotus: null, makro: null, seven: null, cj: null },
  pork_cp: { lotus: null, makro: null, seven: null, cj: null },
  pork_betagro: { lotus: null, makro: null, seven: null, cj: null },
  pork_loin_aro: { lotus: null, makro: null, seven: null, cj: null },
  pork_loin_cp: { lotus: null, makro: null, seven: null, cj: null },
  pork_loin_betagro: { lotus: null, makro: null, seven: null, cj: null },
  pork_tenderloin_aro: { lotus: null, makro: null, seven: null, cj: null },
  pork_tenderloin_cp: { lotus: null, makro: null, seven: null, cj: null },
  pork_tenderloin_betagro: { lotus: null, makro: null, seven: null, cj: null },
  seafood_dolly_aro: { lotus: null, makro: null, seven: null, cj: null },
  seafood_dolly_lotus: { lotus: null, makro: null, seven: null, cj: null },
  seafood_saba_fresh: { lotus: null, makro: null, seven: null, cj: null },
  seafood_squid_fresh: { lotus: null, makro: null, seven: null, cj: null },
  seafood_shrimp_cp: { lotus: null, makro: null, seven: null, cj: null },
  oil_morakot_500ml: { lotus: null, makro: null, seven: null, cj: null },
  oil_morakot_1l: { lotus: null, makro: null, seven: null, cj: null },
  oil_angoon_1l: { lotus: null, makro: null, seven: null, cj: null },
  soy_deksomboon_300: { lotus: null, makro: null, seven: null, cj: null },
  soy_deksomboon_700: { lotus: null, makro: null, seven: null, cj: null },
  soy_phukhaothong_200: { lotus: null, makro: null, seven: null, cj: null },
  fish_sauce_tiparos_700: { lotus: null, makro: null, seven: null, cj: null },
  fish_sauce_megachef_200: { lotus: null, makro: null, seven: null, cj: null },
  fish_sauce_megachef_700: { lotus: null, makro: null, seven: null, cj: null },
  oyster_maekrua_300: { lotus: null, makro: null, seven: null, cj: null },
  oyster_maekrua_600: { lotus: null, makro: null, seven: null, cj: null },
  oyster_deksomboon_800: { lotus: null, makro: null, seven: null, cj: null },
  powder_rosdee_60: { lotus: null, makro: null, seven: null, cj: null },
  powder_rosdee_140: { lotus: null, makro: null, seven: null, cj: null },
  powder_knorr_70: { lotus: null, makro: null, seven: null, cj: null },
  sauce_sriracha_250: { lotus: null, makro: null, seven: null, cj: null },
  sauce_roza_tomato_300: { lotus: null, makro: null, seven: null, cj: null },
  sugar_mitrphol_1kg: { lotus: null, makro: null, seven: null, cj: null },
  salt_prungthip_500: { lotus: null, makro: null, seven: null, cj: null },
  yogurt_dutchie: { lotus: null, makro: null, seven: null, cj: null },
  yogurt_dutchie_pack4: { lotus: null, makro: null, seven: null, cj: null },
  yogurt_meiji_bulgaria: { lotus: null, makro: null, seven: null, cj: null },
  yogurt_meiji_pack4: { lotus: null, makro: null, seven: null, cj: null },
  grass_jelly_chakangrao: { lotus: null, makro: null, seven: null, cj: null },
  ice_cream_wall_paddlepop: { lotus: null, makro: null, seven: null, cj: null },
  ice_cream_wall_cornetto: { lotus: null, makro: null, seven: null, cj: null },
  ice_cream_nestle_milo: { lotus: null, makro: null, seven: null, cj: null },
  snack_pocky_choco: { lotus: null, makro: null, seven: null, cj: null },
  bakery_lepan_banana: { lotus: null, makro: null, seven: null, cj: null },
  bakery_farmhouse_dorayaki: { lotus: null, makro: null, seven: null, cj: null },
  drink_coke_zero_325: { lotus: null, makro: null, seven: null, cj: null },
  drink_coke_zero_1500: { lotus: null, makro: null, seven: null, cj: null },
  drink_coke_zero_1950: { lotus: null, makro: null, seven: null, cj: null },
  drink_coke_orig_325: { lotus: null, makro: null, seven: null, cj: null },
  drink_coke_orig_1500: { lotus: null, makro: null, seven: null, cj: null },
  drink_coke_orig_1950: { lotus: null, makro: null, seven: null, cj: null },
  drink_coke_orig_2500: { lotus: null, makro: null, seven: null, cj: null },
  drink_pepsi_max_345: { lotus: null, makro: null, seven: null, cj: null },
  drink_pepsi_max_1450: { lotus: null, makro: null, seven: null, cj: null },
  drink_pepsi_max_1950: { lotus: null, makro: null, seven: null, cj: null },
  drink_pepsi_orig_345: { lotus: null, makro: null, seven: null, cj: null },
  drink_pepsi_orig_1950: { lotus: null, makro: null, seven: null, cj: null },
  drink_est_cola_360: { lotus: null, makro: null, seven: null, cj: null },
  drink_est_cola_1600: { lotus: null, makro: null, seven: null, cj: null },
  drink_coke_zero_pack6: { lotus: null, makro: null, seven: null, cj: null },
  drink_pepsi_max_pack6: { lotus: null, makro: null, seven: null, cj: null },
  drink_est_cola_pack6: { lotus: null, makro: null, seven: null, cj: null },
  drink_oishi_greentea_350: { lotus: null, makro: null, seven: null, cj: null },
  drink_oishi_orig_500: { lotus: null, makro: null, seven: null, cj: null },
  drink_oishi_nosugar_500: { lotus: null, makro: null, seven: null, cj: null },
  drink_oishi_honeylemon_800: { lotus: null, makro: null, seven: null, cj: null },
  drink_ichitan_greentea_420: { lotus: null, makro: null, seven: null, cj: null },
  drink_ichitan_honeylemon_840: { lotus: null, makro: null, seven: null, cj: null },
  drink_ichitan_yenyen_400: { lotus: null, makro: null, seven: null, cj: null },
  drink_ichitan_shizuoka_440: { lotus: null, makro: null, seven: null, cj: null },
  drink_fujicha_orig_500: { lotus: null, makro: null, seven: null, cj: null },
  drink_lipton_icetea_445: { lotus: null, makro: null, seven: null, cj: null },
  drink_lactasoy_125: { lotus: null, makro: null, seven: null, cj: null },
  drink_lactasoy_300: { lotus: null, makro: null, seven: null, cj: null },
  drink_lactasoy_500: { lotus: null, makro: null, seven: null, cj: null },
  drink_lactasoy_1000: { lotus: null, makro: null, seven: null, cj: null },
  drink_oishi_nosugar_pack6: { lotus: null, makro: null, seven: null, cj: null },
  drink_ichitan_pack6: { lotus: null, makro: null, seven: null, cj: null },
  drink_lactasoy_300_pack6: { lotus: null, makro: null, seven: null, cj: null },
  noodle_mama_tomyum: { lotus: null, makro: null, seven: null, cj: null },
  noodle_mama_cup_60: { lotus: null, makro: null, seven: null, cj: null },
  noodle_mama_pack5: { lotus: null, makro: null, seven: null, cj: null },
  noodle_mama_ok: { lotus: null, makro: null, seven: null, cj: null },
  noodle_mama_ok_pack4: { lotus: null, makro: null, seven: null, cj: null },
  noodle_waiwai_original: { lotus: null, makro: null, seven: null, cj: null },
  noodle_waiwai_pack5: { lotus: null, makro: null, seven: null, cj: null },
  noodle_yumyum_tomyum: { lotus: null, makro: null, seven: null, cj: null },
  noodle_yumyum_pack5: { lotus: null, makro: null, seven: null, cj: null },
  noodle_nissin_cup: { lotus: null, makro: null, seven: null, cj: null }
};

function getByPath(obj, dotPath) {
  if (!obj || !dotPath) return undefined;
  return dotPath.split('.').reduce((acc, key) => (acc != null ? acc[key] : undefined), obj);
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': 'KinrodPriceUpdater/1.0 (+https://github.com)',
        'Accept': 'application/json, text/csv, text/html;q=0.9, */*;q=0.8',
        ...(options.headers || {})
      }
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }
    return response;
  } finally {
    clearTimeout(timer);
  }
}

function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

/**
 * ดึงราคาจาก Google Sheets CSV (ถ้ามีการตั้งค่า SHEET_CSV_URL)
 * คืนค่า Map: { [itemId]: { lotus, makro, seven, cj } }
 */
async function fetchSheetPrices() {
  if (!SHEET_CSV_URL) return {};

  try {
    const response = await fetchWithTimeout(SHEET_CSV_URL);
    const csvText = (await response.text()).replace(/^\uFEFF/, '');
    const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) return {};

    const headers = parseCsvLine(lines[0]).map(h => h.toLowerCase());
    const idIdx = headers.indexOf('id');
    if (idIdx === -1) return {};

    const result = {};
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const id = cols[idIdx];
      if (!id) continue;

      const storeMap = {};
      for (const store of STORES) {
        const sIdx = headers.indexOf(store);
        if (sIdx !== -1 && cols[sIdx] !== '') {
          const val = Number(cols[sIdx]);
          if (isValidPrice(val)) {
            storeMap[store] = normalizePrice(val);
          }
        }
      }
      result[id] = storeMap;
    }

    console.log(`[Sheet] โหลดราคาจาก Google Sheets CSV สำเร็จ (${Object.keys(result).length} รายการ)`);
    return result;
  } catch (err) {
    console.warn(`[Sheet Fallback] ดึง Google Sheets CSV ไม่สำเร็จ: ${err.message}`);
    return {};
  }
}

function extractJsonLdPrice(html) {
  const blocks = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const match of blocks) {
    try {
      const parsed = JSON.parse(match[1]);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const node of list) {
        const offers = node && node.offers;
        const offer = Array.isArray(offers) ? offers[0] : offers;
        const price = Number(offer && (offer.price ?? offer.lowPrice));
        if (isValidPrice(price)) return normalizePrice(price);
      }
    } catch {
      // ข้ามบล็อก JSON-LD ที่ parse ไม่ได้
    }
  }
  return null;
}

async function fetchStorePrice(itemId, storeKey) {
  const config = SOURCE_CONFIG[itemId] && SOURCE_CONFIG[itemId][storeKey];
  if (!config || !config.url) {
    return { attempted: false, price: null };
  }

  try {
    const response = await fetchWithTimeout(config.url, config.fetchOptions);

    if (config.type === 'json') {
      const json = await response.json();
      const raw = config.parser ? config.parser(json) : getByPath(json, config.jsonPath);
      const parsed = Number(raw);
      return { attempted: true, price: isValidPrice(parsed) ? normalizePrice(parsed) : null };
    }

    if (config.type === 'jsonld') {
      const html = await response.text();
      return { attempted: true, price: extractJsonLdPrice(html) };
    }

    if (config.type === 'html') {
      const html = await response.text();
      if (typeof config.parser === 'function') {
        const parsed = Number(config.parser(html));
        return { attempted: true, price: isValidPrice(parsed) ? normalizePrice(parsed) : null };
      }
      if (config.regex instanceof RegExp) {
        const match = html.match(config.regex);
        const parsed = match ? Number(match[1].replace(/,/g, '')) : NaN;
        return { attempted: true, price: isValidPrice(parsed) ? normalizePrice(parsed) : null };
      }
    }

    return { attempted: true, price: null };
  } catch (err) {
    console.warn(`[Fallback] ${itemId} (${storeKey}) ดึงราคาไม่สำเร็จ: ${err.message}`);
    return { attempted: true, price: null };
  }
}

async function main() {
  if (!fs.existsSync(PRICES_FILE)) {
    throw new Error(`ไม่พบไฟล์ ${PRICES_FILE}`);
  }

  const rawContent = fs.readFileSync(PRICES_FILE, 'utf8');
  const currentData = JSON.parse(rawContent);

  if (!currentData || !Array.isArray(currentData.items)) {
    throw new Error('โครงสร้างไฟล์ prices-latest.json ไม่ถูกต้อง (ไม่พบ array items)');
  }

  const sheetPrices = await fetchSheetPrices();

  let updatedCount = 0;
  let fallbackCount = 0;
  let requestCount = 0;
  const updatedItems = [];

  // ดึงข้อมูลแบบเรียงลำดับ (Sequential) พร้อมสุ่มเวลาหน่วงเพื่อไม่ให้ยิงคำขอถี่เกินไป
  for (const item of currentData.items) {
    const prevPrices = item.prices || {};
    const nextPrices = { ...prevPrices };

    for (const storeKey of STORES) {
      let newPrice = null;

      // 1. ลองใช้ราคาจาก Google Sheets CSV ก่อน (ถ้าตั้งค่าไว้)
      if (sheetPrices[item.id] && isValidPrice(sheetPrices[item.id][storeKey])) {
        newPrice = sheetPrices[item.id][storeKey];
      } else {
        // 2. ลองดึงจากแหล่งข้อมูลสาธารณะใน SOURCE_CONFIG (ถ้าตั้งค่าไว้)
        const { attempted, price } = await fetchStorePrice(item.id, storeKey);
        if (attempted) {
          requestCount += 1;
          await sleepRandom();
        }
        if (isValidPrice(price)) {
          newPrice = price;
        }
      }

      if (isValidPrice(newPrice)) {
        if (nextPrices[storeKey] !== newPrice) {
          console.log(`[Updated] ${item.id} (${storeKey}): ${prevPrices[storeKey]} -> ${newPrice}`);
        }
        nextPrices[storeKey] = newPrice;
        updatedCount += 1;
      } else if (isValidPrice(prevPrices[storeKey])) {
        // Fallback: คงราคาล่าสุดเดิมไว้ ไม่เขียนทับเป็น 0 หรือ null
        nextPrices[storeKey] = prevPrices[storeKey];
        fallbackCount += 1;
      }
    }

    updatedItems.push({
      ...item,
      prices: nextPrices
    });
  }

  const nextData = {
    ...currentData,
    updatedAt: formatThaiDate(new Date()),
    source: currentData.source || 'automated-daily-snapshot',
    items: updatedItems
  };

  fs.writeFileSync(PRICES_FILE, JSON.stringify(nextData, null, 2) + '\n', 'utf8');

  console.log(`บันทึก ${path.basename(PRICES_FILE)} สำเร็จ`);
  console.log(`วันที่อัปเดต: ${nextData.updatedAt}`);
  console.log(`สรุปผล: ยิงคำขอภายนอก ${requestCount} ครั้ง | อัปเดตราคาใหม่ ${updatedCount} จุด | คงราคาเดิม (Fallback) ${fallbackCount} จุด`);
}

main().catch((err) => {
  console.error('เกิดข้อผิดพลาดระหว่างอัปเดตราคา:', err.message);
  process.exit(1);
});
