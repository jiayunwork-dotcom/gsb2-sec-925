// 线路时刻页：line.html?id=<线路号>，列出途经站点和首站接下来三班的发车时刻。
import { lineById, lines, stopNames } from '../data/lines.js';
import { departures, formatMinute, inService } from '../lib/timetable.js';
import { fill, minuteOfDay } from '../lib/clock.js';

const params = new URLSearchParams(location.search);
const line = lineById(params.get('id')) || lines[0];
const here = params.get('stop');

document.getElementById('line-name').textContent = line.name;
document.getElementById('service').textContent = `首班 ${line.first}　末班 ${line.last}　约 ${line.headwayMin} 分钟一班`;
fill(document.getElementById('stops'), line.stops.map((id) => {
  const li = document.createElement('li');
  li.textContent = stopNames[id] || id;
  if (id === here) li.className = 'here';
  return li;
}));
const now = minuteOfDay();
const next = departures(line, now);
document.getElementById('next').textContent = inService(line, now) && next.length
  ? `首站接下来：${next.map(formatMinute).join('、')}`
  : '今天的班次已经结束';
