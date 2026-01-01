// 临时公告栏：只在本站有公告时加载；当天在起止日期内的公告才显示。
import { notices } from '../data/notices.js';
import { dateKey } from '../lib/clock.js';

export function activeNotices(stopId, today) {
  return notices.filter((n) => n.stop === stopId && n.from <= today && today <= n.to);
}

export function showNotices(stopId, element, now = Date.now()) {
  const list = activeNotices(stopId, dateKey(now));
  element.hidden = list.length === 0;
  element.textContent = list.map((n) => n.text).join('　');
  return list.length;
}
