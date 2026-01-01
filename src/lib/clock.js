// 站牌屏右上角的时钟和“当天第几分钟”换算。
import dayjs from 'dayjs';

export function clockText(now = Date.now()) {
  return dayjs(now).format('HH:mm');
}

export function minuteOfDay(now = Date.now()) {
  const d = dayjs(now);
  return d.hour() * 60 + d.minute();
}

export function dateKey(now = Date.now()) {
  return dayjs(now).format('YYYY-MM-DD');
}

// 站牌屏的浏览器是 Chrome 49 内核，没有 replaceChildren，统一用这个换掉子节点。
export function fill(element, children) {
  while (element.firstChild) element.removeChild(element.firstChild);
  children.forEach((child) => element.appendChild(child));
  return element;
}

export function startClock(element, interval = 15000) {
  const tick = () => {
    element.textContent = clockText();
  };
  tick();
  return setInterval(tick, interval);
}
