#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const unzipper = require('unzipper');

const SOURCE_URL =
  'https://download.geonames.org/export/zip/CH.zip';

function downloadBuffer(url) {
  return new Promise((resolve, reject) => {
    https.get(url, res => {
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }

      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
  });
}

function parseTSV(text) {
  const lines = text.split('\n');
  const map = {};

  for (const line of lines) {
    if (!line.trim()) continue;

    const parts = line.split('\t');
    if (parts.length < 7) continue;

    const country = parts[0];
    const postal = parts[1];
    const name = parts[2];
    const lat = parseFloat(parts[9] || parts[5]);
    const lng = parseFloat(parts[10] || parts[6]);

    if (country !== 'CH') continue;
    if (!postal || Number.isNaN(lat) || Number.isNaN(lng)) continue;

    map[String(postal)] = {
      lat,
      lng,
      municipality: name || 'Unknown'
    };
  }

  return map;
}

(async () => {
  try {
    console.log('📡 Downloading ZIP...');

    const buffer = await downloadBuffer(SOURCE_URL);

    console.log('📦 Extracting ZIP...');

    const directory = await unzipper.Open.buffer(buffer);

    const file = directory.files.find(f => f.path.includes('CH'));

    if (!file) {
      throw new Error('CH file not found inside ZIP');
    }

    const content = await file.buffer();
    const text = content.toString('utf8');

    console.log('🧠 Parsing...');
    const parsed = parseTSV(text);

    const outDir = path.join(__dirname, '..', 'data');
    fs.mkdirSync(outDir, { recursive: true });

    const outPath = path.join(outDir, 'ch_postcodes.json');

    fs.writeFileSync(outPath, JSON.stringify(parsed, null, 2));

    console.log(`✅ Built ${Object.keys(parsed).length} postcodes`);
    console.log(`📁 Saved → ${outPath}`);
  } catch (err) {
    console.error('❌ Build failed:', err.message);
    process.exit(1);
  }
})();
