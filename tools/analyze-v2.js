const d = require('./shizuoka-2026-05-21.parking-v2.json');
let huge=0, big=0, small=0, none=0;
const previews=[];
for(const r of d){
  const v1Min = (r.current_candidates||[]).length ? r.current_candidates[0].distance_m : null;
  const top = (r.v2?.merged_top||[]).filter(c => c.distance_m <= 1500);
  const newCands = top.filter(c => c.source !== 'gplaces_v1');
  const newMin = newCands.length ? newCands[0].distance_m : null;
  let category = 'none';
  if (newCands.length === 0) { category = 'none'; none++; }
  else if (v1Min === null || newMin < v1Min * 0.5 || newMin < 200) { category = 'huge'; huge++; }
  else if (newMin < v1Min * 0.8 || newMin < 500) { category = 'big'; big++; }
  else { category = 'small'; small++; }
  const final = (r.v2?.merged_top||[]).filter(c => c.distance_m <= 1500).slice(0,3);
  const line = final.map(c => `${c.name.slice(0,22)} (${c.distance_m}m,MC:${c.mapcode||'?'})`).join(' / ');
  previews.push({name:r.name, section:r.section, category, v1Min, newMin, top3:line, count_final:final.length});
}
console.log('=== 영향도 요약 ===');
console.log('HUGE (200m 이내 신규 OR 50%+ 개선):', huge);
console.log('BIG  (500m 이내 신규 OR 20%+ 개선):', big);
console.log('SMALL (소폭 개선):', small);
console.log('NONE (개선 없음):', none);
console.log();
console.log('=== 미리보기 ===');
for (const p of previews) {
  const tag = p.category==='huge'?'★HUGE':p.category==='big'?' BIG ':p.category==='small'?'small':' none';
  console.log(`[${tag}] ${p.section} | ${p.name.padEnd(34)} (v1=${p.v1Min||'-'}m → best=${p.newMin||'-'}m, top${p.count_final}=${p.top3.slice(0,160)})`);
}
