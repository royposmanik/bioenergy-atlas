# Bioenergy atlas

An interactive world atlas, in English and Hebrew, of energy and electricity use, GDP, CO₂ and municipal waste for about 217 countries since 1990, with a digester design tool for single farms and an anaerobic digestion simulator that estimates the biogas each country could make from its organic waste, manure, crop residues, food-industry waste and sewage sludge.

- `atlas/` – the static site (`index.html`, `data.json`, `icon.svg`). No build step.
- `scripts/build-data.mjs` – rebuilds `atlas/data.json` from the raw sources: `node scripts/build-data.mjs <rawDir> atlas/data.json`
- `scripts/serve.mjs` – local preview: `node scripts/serve.mjs atlas 8765`

Sources: Our World in Data (energy, CO₂, agriculture), World Bank *What a Waste 2.0* and World Development Indicators, Maddison Project, Natural Earth / world-atlas. The "Ask for a chart" box only appears when the page runs inside Claude.
