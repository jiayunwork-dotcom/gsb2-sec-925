// 到站估算：车辆离本站的距离（公里）按线路平均车速折成分钟，向上取整。
// 平均车速随发车间隔一起由调度中心下发；没下发的线路按默认车速估。
import dayjs from 'dayjs';

export const DEFAULT_SPEED_KMH = 18;
export const SOON_MINUTES = 2;

export class EtaBoard {
  #speeds;
  #now;

  constructor({ speeds = {}, now = Date.now() } = {}) {
    this.#speeds = { ...speeds };
    this.#now = now;
  }

  minutes(lineId, km) {
    if (!(km >= 0)) throw new RangeError(`距离不能为负：${km}`);
    const speed = this.#speeds[lineId] ?? DEFAULT_SPEED_KMH;
    return Math.ceil((km / speed) * 60);
  }

  // 已经驶过本站（距离为负）的车不再显示；同一分钟到站的按线路号排。
  arrivals(vehicles) {
    return vehicles
      .filter((vehicle) => vehicle.km >= 0)
      .map((vehicle) => {
        const minutes = this.minutes(vehicle.line, vehicle.km);
        return {
          ...vehicle,
          minutes,
          soon: minutes <= SOON_MINUTES,
          at: dayjs(this.#now).add(minutes, 'minute').format('HH:mm'),
        };
      })
      .sort((a, b) => a.minutes - b.minutes || a.line.localeCompare(b.line, 'en', { numeric: true }));
  }

  // 每条线只留最近的一班。
  nextPerLine(vehicles) {
    const seen = new Set();
    return this.arrivals(vehicles).filter((row) => (seen.has(row.line) ? false : seen.add(row.line)));
  }
}

export async function loadVehicles(source) {
  const list = await source();
  return Array.isArray(list) ? list : [];
}
