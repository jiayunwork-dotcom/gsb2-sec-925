import test from 'node:test';
import assert from 'node:assert/strict';
import { departures, formatMinute, inService, parseHm, serviceWindow } from '../src/lib/timetable.js';
import { lines, lineById } from '../src/data/lines.js';

test('时刻换算与格式化', () => {
  assert.equal(parseHm('06:05'), 365);
  assert.equal(formatMinute(365), '06:05');
  assert.equal(formatMinute(24 * 60 + 70), '01:10');
  assert.throws(() => parseHm('24:00'), RangeError);
  assert.throws(() => parseHm('6点'), RangeError);
});

test('白天线路：首班前给首班，末班后为空', () => {
  const line = lineById('21');
  assert.deepEqual(departures(line, parseHm('05:00')).map(formatMinute), ['06:00', '06:12', '06:24']);
  assert.deepEqual(departures(line, parseHm('06:13'), 2).map(formatMinute), ['06:24', '06:36']);
  assert.deepEqual(departures(line, parseHm('22:31')), []);
  assert.equal(inService(line, parseHm('23:00')), false);
});

test('夜班线跨零点：零点以后仍按前一天的班次', () => {
  const line = lineById('N3');
  assert.deepEqual(serviceWindow(line), { first: parseHm('22:40'), last: parseHm('02:10') + 24 * 60 });
  assert.deepEqual(departures(line, parseHm('01:20')).map(formatMinute), ['01:40', '02:10']);
  assert.equal(inService(line, parseHm('01:20')), true);
  assert.deepEqual(departures(line, parseHm('03:00')).map(formatMinute), ['22:40', '23:10', '23:40']);
});

test('每条线路的资料都能推出班次', () => {
  for (const line of lines) {
    assert.ok(departures(line, serviceWindow(line).first).length > 0, line.id);
  }
});
