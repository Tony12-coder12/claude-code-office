#!/usr/bin/env node
'use strict';
// Bundles the office into ONE self-contained HTML file you can double-click:
// market-hq/Market-Scanner-HQ.html  (three.js + snapshot data inlined, no server needed)
//
//   node market-hq/build-state.js ../market-scanner   # refresh the snapshot (optional)
//   node market-hq/build.js

const fs = require('fs');
const path = require('path');
const dir = __dirname;

const tpl = fs.readFileSync(path.join(dir, 'src', 'hq.html'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'src', 'hq.css'), 'utf8');
const app = fs.readFileSync(path.join(dir, 'src', 'hq.js'), 'utf8');
const three = fs.readFileSync(path.join(dir, 'vendor', 'three.iife.min.js'), 'utf8');
const state = fs.readFileSync(path.join(dir, 'state.json'), 'utf8');

// keep "</script>" sequences inside inlined code from closing the tag early
const safe = s => s.replace(/<\/script/gi, '<\\/script');

const html = tpl
  .split('/*CSS*/').join(css)
  .split('/*THREE*/').join(safe(three))
  .split('/*STATE*/').join(safe(JSON.stringify(JSON.parse(state))))
  .split('/*APP*/').join(safe(app));

const out = path.join(dir, 'Market-Scanner-HQ.html');
fs.writeFileSync(out, html);
console.log(`Wrote ${path.relative(process.cwd(), out)} (${(html.length / 1024).toFixed(0)} KB)`);
