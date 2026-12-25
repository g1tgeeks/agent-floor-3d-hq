import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpuTempFrom } from '../server/hwstats.mjs';

const tree = (chip, sensors) => ({
  Text: 'Sensor',
  Children: [{ Text: 'PC', Children: [{ Text: chip, Children: [{ Text: 'Temperatures', Children: sensors.map(([Text, Value]) => ({ Text, Value, Children: [] })) }] }] }],
});

test('picks the CPU temperature and ignores other chips', () => {
  assert.equal(cpuTempFrom(tree('AMD Ryzen 9 7900X3D', [['CCD1 (Tdie)', ''], ['Core (Tctl/Tdie)', '56.4 \u00b0C']])), 56);
  assert.equal(cpuTempFrom(tree('AMD Radeon RX 9070 XT', [['GPU Core', '50,0 \u00b0C']])), null);
  assert.equal(cpuTempFrom(tree('AMD Ryzen 9 7900X3D', [['Core (Tctl/Tdie)', '-']])), null);
  assert.equal(cpuTempFrom({}), null);
});
