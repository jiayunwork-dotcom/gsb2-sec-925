// 线路资料：首末班时刻和发车间隔由公交公司调度中心每季度更新一次发车间隔后下发。
// 末班早于首班的线路跨过零点运营（夜班线）。
export const lines = [
  {
    id: '21',
    name: '21 路',
    first: '06:00',
    last: '22:30',
    headwayMin: 12,
    stops: ['huochezhan', 'renmin-lu', 'dongmen', 'caishichang', 'xingfu-li', 'nanhu-gongyuan'],
  },
  {
    id: '35',
    name: '35 路',
    first: '05:40',
    last: '23:00',
    headwayMin: 15,
    stops: ['beiguan', 'dongmen', 'tiyuguan', 'wenhua-gong', 'nanhu-gongyuan'],
  },
  {
    id: '108',
    name: '108 路',
    first: '06:30',
    last: '21:00',
    headwayMin: 20,
    stops: ['caishichang', 'zhongxue', 'yiyuan', 'kaifaqu'],
  },
  {
    id: 'N3',
    name: '夜 3 路',
    first: '22:40',
    last: '02:10',
    headwayMin: 30,
    stops: ['huochezhan', 'dongmen', 'yiyuan', 'kaifaqu'],
  },
  {
    id: 'N7',
    name: '夜 7 路',
    first: '23:00',
    last: '04:00',
    headwayMin: 40,
    stops: ['beiguan', 'renmin-lu', 'caishichang', 'nanhu-gongyuan'],
  },
];

export const stopNames = {
  huochezhan: '火车站',
  'renmin-lu': '人民路',
  dongmen: '东门',
  caishichang: '菜市场',
  'xingfu-li': '幸福里',
  'nanhu-gongyuan': '南湖公园',
  beiguan: '北关',
  tiyuguan: '体育馆',
  'wenhua-gong': '文化宫',
  zhongxue: '第三中学',
  yiyuan: '人民医院',
  kaifaqu: '开发区',
};

export function lineById(id) {
  return lines.find((line) => line.id === id) || null;
}
