// 站牌屏装在哪个站由屏幕地址里的 ?stop= 决定，默认东门。
// vehicles 是演示用的车辆位置（离本站还有多少公里），接入调度中心的实时接口前先用它。
export const screens = {
  dongmen: { name: '东门', hasNotice: true },
  caishichang: { name: '菜市场', hasNotice: false },
  'nanhu-gongyuan': { name: '南湖公园', hasNotice: true },
};

export const demoVehicles = {
  dongmen: [
    { line: '21', plate: '鲁B·2107', km: 1.4 },
    { line: '21', plate: '鲁B·2113', km: 5.2 },
    { line: '35', plate: '鲁B·3502', km: 0.3 },
    { line: 'N3', plate: '鲁B·N301', km: 11.8 },
  ],
  caishichang: [
    { line: '21', plate: '鲁B·2109', km: 2.6 },
    { line: '108', plate: '鲁B·1081', km: 0.9 },
  ],
  'nanhu-gongyuan': [
    { line: '35', plate: '鲁B·3507', km: 3.1 },
    { line: 'N7', plate: '鲁B·N702', km: -0.4 },
  ],
};

export function screenFor(search) {
  const id = new URLSearchParams(search).get('stop') || 'dongmen';
  return screens[id] ? { id, ...screens[id] } : { id: 'dongmen', ...screens.dongmen };
}
