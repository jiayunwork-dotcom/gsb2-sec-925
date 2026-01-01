import test from 'node:test';
import assert from 'node:assert/strict';
import { EtaBoard, loadVehicles } from '../src/lib/eta.js';
import { demoVehicles } from '../src/data/stops.js';
import { activeNotices } from '../src/pages/notice-panel.js';

const NOW = new Date(2026, 11, 24, 8, 0).getTime();

test('按车速折算分钟并排序，驶过本站的不显示', () => {
  const board = new EtaBoard({ speeds: { 35: 24 }, now: NOW });
  const rows = board.arrivals([...demoVehicles.dongmen, { line: '108', km: -1 }]);
  assert.deepEqual(rows.map((r) => [r.line, r.minutes]), [['35', 1], ['21', 5], ['21', 18], ['N3', 40]]);
  assert.equal(rows[0].soon, true);
  assert.equal(rows[1].at, '08:05');
});

test('每条线只留最近一班', () => {
  const rows = new EtaBoard({ now: NOW }).nextPerLine(demoVehicles.dongmen);
  assert.deepEqual(rows.map((r) => r.line), ['35', '21', 'N3']);
});

test('距离为负时 minutes 抛 RangeError', () => {
  assert.throws(() => new EtaBoard().minutes('21', -0.1), RangeError);
});

test('loadVehicles 对非数组返回空列表', async () => {
  assert.deepEqual(await loadVehicles(async () => null), []);
  assert.equal((await loadVehicles(async () => demoVehicles.caishichang)).length, 2);
});

test('临时公告按起止日期（含当天）筛选', () => {
  assert.equal(activeNotices('dongmen', '2026-12-24').length, 2);
  assert.equal(activeNotices('dongmen', '2027-07-01').length, 0);
  assert.equal(activeNotices('nanhu-gongyuan', '2027-01-10').length, 1);
});
