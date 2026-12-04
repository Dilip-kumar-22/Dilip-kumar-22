import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const DAY = 86400000;
const iso = n => new Date(n).toISOString().slice(0, 10);
const dateMs = s => Date.parse(s + 'T00:00:00Z');

export function render(days, end) {
  assert(/^\d{4}-\d{2}-\d{2}$/.test(end));
  const last = dateMs(end);
  assert(Number.isFinite(last));
  const start = last - 364 * DAY;
  const firstWeek = start - new Date(start).getUTCDay() * DAY;
  const map = new Map();
  for (const {date, contributionCount: count} of days) {
    assert(/^\d{4}-\d{2}-\d{2}$/.test(date));
    assert(Number.isSafeInteger(count) && count >= 0);
    assert(!map.has(date), 'Duplicate contribution date');
    map.set(date, count);
  }
  const cells = Array.from({length:365}, (_,i) => {
    const n = start + i*DAY, date = iso(n);
    assert(map.has(date), 'Missing contribution day: ' + date);
    const week = Math.floor((n-firstWeek)/(7*DAY)), weekday = new Date(n).getUTCDay();
    return {date, count:map.get(date), week, weekday};
  });
  const total = cells.reduce((sum,c)=>sum+c.count,0);
  const active = cells.filter(c=>c.count>0).length;
  const peak = Math.max(...cells.map(c=>c.count));
  const shape = [...cells].sort((a,b)=>(a.week+a.weekday)-(b.week+b.weekday)||a.week-b.week).map(c=>{
    const x=100+c.week*14-c.weekday*11, y=195+c.week*1.05+c.weekday*7;
    const h=c.count===0?0:5+72*Math.sqrt(c.count/Math.max(1,peak));
    const top=c.count===0?'#27333e':c.count>=peak*.55?'#e3b77d':'#9d805e';
    const n=v=>v.toFixed(2);
    return '<g><title>'+c.date+': '+c.count+' contributions</title><path d="M'+n(x)+' '+n(y-h)+'l6 -3 7 3 -6 3Z" fill="'+top+'" stroke="#607180" stroke-width=".3"/>'+(h?'<path d="M'+n(x)+' '+n(y-h)+'l7 3v'+n(h)+'l-7 -3Z" fill="#56636d"/><path d="M'+n(x+7)+' '+n(y-h+3)+'l6 -3v'+n(h)+'l-6 3Z" fill="#394a58"/>':'')+'</g>';
  }).join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="385" viewBox="0 0 960 385" role="img"><title>GitHub contribution city, '+iso(start)+' to '+end+'</title><desc>'+total+' contributions across '+active+' active days; peak '+peak+' in one day. Building height uses a square-root scale.</desc><rect width="960" height="385" rx="14" fill="#131b24"/><rect x="1" y="1" width="958" height="383" rx="13" fill="none" stroke="#47545f"/><g font-family="monospace" fill="#b5c3cf"><text x="28" y="32" font-size="13" fill="#e0b780">ENGINEERING ACTIVITY / CONTRIBUTION CITY</text><text x="28" y="56" font-size="12">'+iso(start)+' — '+end+' UTC / 365 DAYS</text><path d="M28 72H932M28 310H932" stroke="#52636f"/><text x="28" y="95" font-size="11">DAILY ACTIVITY / SQUARE-ROOT HEIGHT SCALE</text></g>'+shape+'<g font-family="system-ui,Segoe UI,sans-serif" fill="#eef2f5" font-size="23" font-weight="700"><text x="28" y="344">'+total.toLocaleString('en-US')+'</text><text x="330" y="344">'+active+'</text><text x="632" y="344">'+peak+'</text></g><g font-family="monospace" fill="#b5c3cf" font-size="12"><text x="28" y="365">CONTRIBUTIONS</text><text x="330" y="365">ACTIVE DAYS</text><text x="632" y="365">PEAK DAILY ACTIVITY</text></g></svg>';
}

async function fetchCalendar(login, from, to, token) {
  const response = await fetch('https://api.github.com/graphql', {
    method:'POST',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','User-Agent':'developer-observatory'},
    body:JSON.stringify({query:'query($login:String!,$from:DateTime!,$to:DateTime!){user(login:$login){contributionsCollection(from:$from,to:$to){contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}',variables:{login,from,to}}),
    signal:AbortSignal.timeout(30000)
  });
  if(!response.ok) throw new Error('GitHub API HTTP '+response.status);
  const data=await response.json();
  if(data.errors?.length) throw new Error('GitHub GraphQL: '+data.errors.map(e=>e.message).join('; '));
  const weeks=data.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  assert(Array.isArray(weeks),'Calendar missing');
  return weeks.flatMap(w=>w.contributionDays);
}
async function main(){
  if(process.argv.includes('--self-test')){
    const end='2026-01-01',start=dateMs(end)-364*DAY;
    const fixture=Array.from({length:365},(_,i)=>({date:iso(start+i*DAY),contributionCount:i===0?4:0}));
    const svg=render(fixture,end);
    assert(svg.includes('4 contributions across 1 active days; peak 4'));
    assert.equal((svg.match(/<title>/g)||[]).length,366);
    assert.throws(()=>render(fixture.slice(1),end));
    assert.throws(()=>render([...fixture,fixture[0]],end));
    assert.throws(()=>render([{...fixture[0],contributionCount:-1},...fixture.slice(1)],end));
    console.log('Calendar rendering self-tests passed');
    return;
  }
  const token=process.env.GITHUB_TOKEN;
  assert(token,'GITHUB_TOKEN required');
  const login='Dilip-kumar-22';
  const last=dateMs(iso(Date.now()-DAY)),start=last-364*DAY;
  const merged=new Map();
  // Two non-overlapping windows to keep the GraphQL response smaller.
  for(const [a,b] of [[start,start+181*DAY],[start+182*DAY,last]]){
    const days=await fetchCalendar(login,iso(a)+'T00:00:00Z',iso(b)+'T23:59:59Z',token);
    for(const d of days) if(dateMs(d.date)>=a && dateMs(d.date)<=b) merged.set(d.date,d);
  }
  const svg=render([...merged.values()],iso(last));
  writeFileSync(fileURLToPath(new URL('../assets/showcase/contribution-city.svg',import.meta.url)),svg);
  console.log('Contribution city generated from calendar data');
}
await main();
