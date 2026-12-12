// Busuanzi visit model: nightly snapshots (Beijing dates) plus live running totals.
const assert=require('node:assert/strict'),M=require('../assets/scripts/more-model.js');
// Check the actual history that will be published, including any new bot commit.
const history=require('../assets/stats/busuanzi-daily.json');
assert.equal(history.source,'busuanzi');
assert.equal(history.timezone,'Asia/Shanghai');
assert.ok(Array.isArray(history.snapshots));
assert.deepEqual(M.snapshots(history),history.snapshots,'invalid or unsorted snapshots');
history.snapshots.forEach((entry,index)=>{
  assert.equal(entry.date,M.beijingDate(Date.parse(entry.at)),'wrong Beijing date');
  assert.equal(entry.reads,index+1,'one confirmed reading per snapshot');
  if(index>0){
    const previous=history.snapshots[index-1];
    assert.ok(entry.date>previous.date,'duplicate snapshot date');
    assert.ok(entry.site_pv>previous.site_pv&&entry.site_uv>=previous.site_uv,'stale or decreasing counters');
  }
});
assert.equal(M.parseLive('1,234'),1234);assert.equal(M.parseLive(' 0 '),0);
for(const text of [null,undefined,'','—','12a','-3','1.5','1,,2','12,34','1 2'])assert.equal(M.parseLive(text),null);
assert.deepEqual(M.reelDigits(3),[0,0,0,0,0,3]);assert.deepEqual(M.reelDigits(1000000),[1,0,0,0,0,0,0]);assert.equal(M.reelDigits(null),null);
// 23:30 UTC on 1 January is already 2 January in Beijing.
assert.equal(M.beijingDate(Date.UTC(2026,0,1,23,30)),'2026-01-02');assert.equal(M.shift('2026-03-01',-1),'2026-02-28');
const source={},origin='https://fanzhang-lab-shou.github.io',event={origin,source,data:{type:'ofel-world-height',height:1234.5}};
assert.equal(M.frameHeight(event,origin,source),1235);
for(const other of [{...event,origin:'https://example.com'},{...event,source:{}},{...event,data:{type:'other',height:1200}},{...event,data:{type:'ofel-world-height',height:Infinity}},{...event,data:{type:'ofel-world-height',height:2}}])assert.equal(M.frameHeight(other,origin,source),null);
// Snapshots: each reading is one Busuanzi visit itself, tracked by the cumulative `reads`.
const snap=(date,site_pv,reads)=>({date,site_pv,site_uv:Math.floor(site_pv/3),reads});
const store={snapshots:[snap('2026-10-20',100,1),snap('2026-10-21',131,2),snap('2026-10-23',160,3),snap('2026-10-24',175,4),{date:'bad',site_pv:1,site_uv:1,reads:1}]};
const now=Date.UTC(2026,9,24,4); // 12:00 on 24 October in Beijing
const s=M.series(store,190,now,68);
assert.deepEqual(s.pv,{value:186,current:true});
assert.deepEqual(s.uv,{value:64,current:true});
assert.equal(s.today,'2026-10-24');assert.equal(s.days.length,14);assert.equal(s.days[13],'2026-10-24');assert.equal(s.days[0],'2026-10-11');
const at=day=>s.values[s.days.indexOf(day)];
assert.equal(at('2026-10-20'),30,'131-100 minus the next morning reading');
assert.equal(at('2026-10-21'),null,'no snapshot for 22 October, so 21 October is unknown');
assert.equal(at('2026-10-22'),null);assert.equal(at('2026-10-23'),14);
assert.equal(s.todayVisits,15,'live 190 minus the latest snapshot 175');
assert.equal(s.week,(190-4)-(100-1),'past 7 days counts from the first snapshot inside the window');
assert.equal(at('2026-10-11'),null);assert.equal(s.tracking,'2026-10-20');
// Without a live total (Busuanzi unreachable) past days still show; today and the week do not.
const offline=M.series(store,null,now);assert.equal(offline.todayVisits,null);assert.equal(offline.week,null);assert.equal(offline.values[s.days.indexOf('2026-10-20')],30);
assert.deepEqual(offline.pv,{value:171,current:false});
assert.deepEqual(offline.uv,{value:54,current:false});
// A stale live total below the last snapshot is ignored rather than producing negative visits.
assert.equal(M.series(store,170,now).todayVisits,null);
assert.deepEqual(M.series(store,170,now,10).pv,offline.pv);
assert.deepEqual(M.series(store,170,now,10).uv,offline.uv);
assert.equal(M.series(store,175,now).todayVisits,0,'a genuine zero remains visible');
const reset=M.series({snapshots:[snap('2026-10-22',180,1),snap('2026-10-23',110,2),snap('2026-10-24',200,3)]},205,now);
assert.deepEqual(reset.values.slice(-3),[null,89,5]);
assert.equal(reset.week,null,'a counter reset invalidates the week even if the live total caught up');
const gap=M.series({snapshots:[snap('2026-10-17',90,1),snap('2026-10-19',150,2),snap('2026-10-24',200,3)]},205,now);
assert.equal(gap.week,null,'a missing week start must not shorten the window');
const invalid=M.series({snapshots:[snap('2026-02-30',12,1),snap('2026-10-25',220,2),snap('2026-10-24',2,3)]},205,now);
assert.equal(invalid.tracking,null,'invalid dates, impossible reads and future snapshots are ignored');
// Before tonight's snapshot exists, today is not guessed.
assert.equal(M.series({snapshots:[snap('2026-10-23',160,1)]},170,now).todayVisits,null);
// No snapshots yet.
const empty=M.series({snapshots:[]},50,now);assert.equal(empty.tracking,null);assert.ok(empty.values.every(v=>v===null));assert.equal(empty.week,null);
assert.equal(M.series(null,50,now).tracking,null);
console.log('Passed Beijing dates, snapshot self-count correction, gaps, today, past 7 days, stale/offline live totals, digit targets and secure frame sizing.');
