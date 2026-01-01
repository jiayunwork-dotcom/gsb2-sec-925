// 发车时刻：首班、末班和发车间隔推出接下来几班的时刻。
// 时刻一律记成当天 0 点起的分钟数；末班早于首班表示末班在第二天凌晨（夜班线）。
export const DAY = 24 * 60;

export function parseHm(text) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(text));
  if (!match) throw new RangeError(`时刻格式不对：${text}`);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new RangeError(`时刻超出范围：${text}`);
  return hour * 60 + minute;
}

function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

export function formatMinute(minuteOfDay) {
  const m = ((minuteOfDay % DAY) + DAY) % DAY;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

// 运营时段，last 可能大于一天（跨零点）。
export function serviceWindow(line) {
  const first = parseHm(line.first);
  let last = parseHm(line.last);
  if (last < first) last += DAY;
  return { first, last };
}

export function inService(line, minuteOfDay) {
  const { first, last } = serviceWindow(line);
  const now = alignToService(first, last, minuteOfDay);
  return now >= first && now <= last;
}

// 零点以后、还在前一天夜班时段里的时刻，按前一天的时刻算。
function alignToService(first, last, minuteOfDay) {
  if (last >= DAY && minuteOfDay < first && minuteOfDay <= last - DAY) return minuteOfDay + DAY;
  return minuteOfDay;
}

// 从 minuteOfDay（含）起接下来 count 班的发车时刻；末班之后返回空数组。
export function departures(line, minuteOfDay, count = 3) {
  const headway = Number(line.headwayMin);
  if (!(headway > 0)) throw new RangeError(`${line.id} 的发车间隔必须大于 0`);
  const { first, last } = serviceWindow(line);
  const now = alignToService(first, last, minuteOfDay);
  const result = [];
  for (let k = Math.max(0, Math.ceil((now - first) / headway)); result.length < count; k += 1) {
    const at = first + k * headway;
    if (at > last) break;
    result.push(at % DAY);
  }
  return result;
}

