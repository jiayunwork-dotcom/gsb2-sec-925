// 到站屏：本站每条线路最近的一班车。站务员录了临时公告的站，首屏画完再去取公告栏。
import { demoVehicles, screenFor } from '../data/stops.js';
import { EtaBoard, loadVehicles } from '../lib/eta.js';
import { fill, startClock } from '../lib/clock.js';

function row(item) {
  const el = document.createElement('div');
  el.className = item.soon ? 'row soon' : 'row';
  el.innerHTML = '<span class="line"></span><span class="eta"></span>';
  el.firstChild.textContent = `${item.line} 路`;
  el.lastChild.textContent = item.soon ? '即将进站' : `${item.minutes} 分钟（${item.at}）`;
  return el;
}

async function main() {
  const screen = screenFor(location.search);
  document.getElementById('stop-name').textContent = `${screen.name}站`;
  startClock(document.getElementById('clock'));
  const vehicles = await loadVehicles(async () => demoVehicles[screen.id] || []);
  const board = document.getElementById('board');
  fill(board, new EtaBoard().nextPerLine(vehicles).map(row));
  if (screen.hasNotice) {
    const { showNotices } = await import('./notice-panel.js');
    showNotices(screen.id, document.getElementById('notice'));
  }
}

main();
