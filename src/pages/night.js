// 夜班线一览：只列末班跨过零点的线路。
import { lines } from '../data/lines.js';
import { departures, formatMinute, parseHm } from '../lib/timetable.js';
import { fill, minuteOfDay, startClock } from '../lib/clock.js';

const nightLines = lines.filter((line) => parseHm(line.last) < parseHm(line.first));
const now = minuteOfDay();

startClock(document.getElementById('clock'));
fill(document.querySelector('#night tbody'), nightLines.map((line) => {
  const tr = document.createElement('tr');
  const next = departures(line, now, 2).map(formatMinute);
  for (const text of [line.name, `${line.first}–${line.last}`, next.join('、') || '已收车']) {
    const td = document.createElement('td');
    td.textContent = text;
    tr.appendChild(td);
  }
  return tr;
}));
