// Builds atlas/data.json from raw source files.
// Usage: node scripts/build-data.mjs <rawDir> <outFile>
// Sources (download into rawDir):
//   energy.csv  https://raw.githubusercontent.com/owid/energy-data/master/owid-energy-data.csv
//   co2.csv     https://raw.githubusercontent.com/owid/co2-data/master/owid-co2-data.csv
//   wb_waste.csv  World Bank "What a Waste 2.0" country_level_data.csv
//   cattle-livestock-count-heads, pig-livestock-count-heads, poultry-livestock-count, cereal-production,
//   meat-production-tonnes, milk-production-tonnes, sugar-cane-production, palm-oil-production (.csv, OWID grapher, FAOSTAT)
//   wb_gdp_kd.json  https://api.worldbank.org/v2/country/all/indicator/NY.GDP.MKTP.KD?format=json&date=1990:2025&per_page=20000
//   countries-110m.json (world-atlas 2.0.2), iso.csv (lukes/ISO-3166-Countries-with-Regional-Codes)
import fs from 'node:fs';
import path from 'node:path';

const [raw, out] = process.argv.slice(2);
const read = f => fs.readFileSync(path.join(raw, f), 'utf8');

function parseCSV(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const h = rows.shift().map(s => s.replace(/^\uFEFF/, ''));
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}
const num = v => (v === undefined || v === '' ? null : +v);
const sig = (v, d = 4) => (v == null || !isFinite(v) ? null : +v.toPrecision(d));

const Y0 = 1990, Y1 = 2024;
const years = Array.from({ length: Y1 - Y0 + 1 }, (_, i) => Y0 + i);

// --- waste (defines the country universe + WB regions)
const waste = parseCSV(read('wb_waste.csv'));
const C = new Map();
for (const w of waste) {
  C.set(w.iso3c, {
    id: w.iso3c, n: w.country_name, r: w.region_id, inc: w.income_id,
    s: { pop: Array(years.length).fill(null), gdp: Array(years.length).fill(null), en: Array(years.length).fill(null), co2: Array(years.length).fill(null), cco2: Array(years.length).fill(null), el: Array(years.length).fill(null), gdpm: Array(years.length).fill(null) },
    w: {
      msw: num(w.total_msw_total_msw_generated_tons_year),
      pop: num(w.population_population_number_of_people),
      food: num(w.composition_food_organic_waste_percent),
      yard: num(w.composition_yard_garden_green_waste_percent),
      paper: num(w.composition_paper_cardboard_percent),
      coll: num(w.waste_collection_coverage_total_percent_of_population) ?? num(w.waste_collection_coverage_total_percent_of_waste) ?? num(w.waste_collection_coverage_total_percent_of_households),
      ad: num(w.waste_treatment_anaerobic_digestion_percent),
      comp: num(w.waste_treatment_compost_percent),
      dump: num(w.waste_treatment_open_dump_percent),
      lf: [w.waste_treatment_controlled_landfill_percent, w.waste_treatment_landfill_unspecified_percent, w.waste_treatment_sanitary_landfill_landfill_gas_system_percent].map(num).reduce((a, b) => (b == null ? a : (a ?? 0) + b), null),
      agr: num(w.special_waste_agricultural_waste_tons_year),
    },
    l: {},
    x: {},
  });
}

// --- OWID energy & CO2
for (const r of parseCSV(read('energy.csv'))) {
  const c = C.get(r.iso_code); const y = +r.year;
  if (!c || y < Y0 || y > Y1) continue;
  const i = y - Y0;
  if (!c.n?.trim()) c.n = r.country; // a few World Bank rows have no name (e.g. Taiwan)
  c.s.pop[i] = sig(num(r.population), 4);
  c.s.gdp[i] = sig(num(r.gdp), 4);
  c.s.en[i] = sig(num(r.primary_energy_consumption), 4);
  c.s.el[i] = sig(num(r.electricity_demand), 4);
  for (const [k, col] of [['el', 'electricity_demand'], ['gas', 'gas_consumption'], ['ci', 'carbon_intensity_elec']]) {
    const v = num(r[col]);
    if (v != null && (!c.x[k + 'Y'] || y > c.x[k + 'Y'])) { c.x[k] = sig(v, 4); c.x[k + 'Y'] = y; }
  }
}
for (const r of parseCSV(read('co2.csv'))) {
  const c = C.get(r.iso_code); const y = +r.year;
  if (!c || y < Y0 || y > Y1) continue;
  const i = y - Y0;
  c.s.co2[i] = sig(num(r.co2), 4);
  c.s.cco2[i] = sig(num(r.consumption_co2), 4);
  if (c.s.pop[i] == null) c.s.pop[i] = sig(num(r.population), 4);
  if (c.s.gdp[i] == null) c.s.gdp[i] = sig(num(r.gdp), 4);
}

// --- World Bank GDP at market exchange rates, constant 2015 US$ (NY.GDP.MKTP.KD)
for (const r of JSON.parse(read('wb_gdp_kd.json'))[1]) {
  const c = C.get(r.countryiso3code); const y = +r.date;
  if (!c || y < Y0 || y > Y1 || r.value == null) continue;
  c.s.gdpm[y - Y0] = sig(r.value, 4);
}

// --- FAOSTAT via OWID grapher: latest value
function latest(file, key) {
  for (const r of parseCSV(read(file))) {
    const c = C.get(r.code); if (!c) continue;
    const col = Object.keys(r).find(k => !['entity', 'code', 'year'].includes(k));
    const v = num(r[col]); const y = +r.year;
    if (v != null && (!c.l[key + 'Y'] || y > c.l[key + 'Y'])) { c.l[key] = v; c.l[key + 'Y'] = y; }
  }
}
latest('cattle-livestock-count-heads.csv', 'cattle');
latest('pig-livestock-count-heads.csv', 'pigs');
latest('cereal-production.csv', 'cereal');
latest('poultry-livestock-count.csv', 'poultry');
latest('meat-production-tonnes.csv', 'meat');
latest('milk-production-tonnes.csv', 'milk');
latest('sugar-cane-production.csv', 'cane');
latest('palm-oil-production.csv', 'palm');

// --- impute missing organic fractions with region median (flagged)
const med = a => { const s = a.filter(v => v != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const byReg = {};
for (const c of C.values()) (byReg[c.r] ??= []).push(c);
for (const [r, list] of Object.entries(byReg)) {
  const mf = med(list.map(c => c.w.food)), my = med(list.map(c => c.w.yard)), mc = med(list.map(c => c.w.coll));
  for (const c of list) {
    if (c.w.food == null) { c.w.food = mf; c.w.foodImp = 1; }
    if (c.w.yard == null) { c.w.yard = my ?? 0; c.w.yardImp = 1; }
    if (c.w.coll == null) { c.w.coll = mc; c.w.collImp = 1; }
  }
}

// --- map: numeric ISO -> alpha3
const iso = parseCSV(read('iso.csv'));
const num2a3 = Object.fromEntries(iso.map(r => [String(+r['country-code']), r['alpha-3']]));
const a3to2 = Object.fromEntries(iso.map(r => [r['alpha-3'], r['alpha-2']]));
a3to2.XKX = 'XK';
for (const c of C.values()) if (a3to2[c.id]) c.a2 = a3to2[c.id]; // for localized country names
const topo = JSON.parse(read('countries-110m.json'));
for (const g of topo.objects.countries.geometries) {
  const a3 = num2a3[String(+g.id)];
  if (g.properties?.name === 'Kosovo') g.id = 'XKX';
  else if (g.properties?.name === 'N. Cyprus') g.id = 'CYP';
  else if (g.properties?.name === 'Somaliland') g.id = 'SOM';
  else g.id = a3 ?? null;
  g.properties = { name: g.properties?.name };
}

const countries = [...C.values()].filter(c => c.s.pop.some(v => v != null) || c.w.msw);
fs.writeFileSync(out, JSON.stringify({
  years,
  built: new Date().toISOString().slice(0, 10),
  countries,
  topo,
}));
console.log('countries', countries.length, 'bytes', fs.statSync(out).size);
const usa = C.get('USA'); console.log(usa.n, usa.s.en.at(-1), usa.s.co2.at(-1), usa.w, usa.l);
const missingMap = topo.objects.countries.geometries.filter(g => !C.has(g.id)).map(g => g.properties.name);
console.log('map shapes without data:', missingMap.join(', '));
