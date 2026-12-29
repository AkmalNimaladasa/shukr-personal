// Versioned URLs for /data/*.json so phones never keep a stale copy (browser HTTP cache, CDN, SW cache-first)
import DV from './data-versions.js';
export const dataUrl = u => { const m = /^\/data\/([^?#]+\.json)$/.exec(u); return m && DV[m[1]] ? u + '?h=' + DV[m[1]] : u; };
