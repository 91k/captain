import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWidgetResponse } from './widget.js';

const P = ")]}'\n";
const reload = P + JSON.stringify(['rresp', 'BLOB', null, 120, ['pmeta', ['/m/0199g', null, 3, 3, 3, null, 'Bike'], null, [1, 3000]], 'dynamic']);

test('reload: dynamic 3x3 with label and extra', () => {
  const r = parseWidgetResponse('reload', reload);
  assert.equal(r.challengeType, 'dynamic');
  assert.deepEqual(r.objectIds, ['/m/0199g']);
  assert.equal(r.rows, 3);
  assert.equal(r.cols, 3);
  assert.equal(r.label, 'Bike');
  assert.deepEqual(r.extra, [1, 3000]);
  assert.equal(r.verdict, null);
  assert.ok(!JSON.stringify(r).includes('BLOB'));
});

test('reload: multicaptcha lists both steps', () => {
  const body = P + JSON.stringify(['rresp', 'B', null, 120, ['pmeta', null, null, null, null, [[['/m/04_sv', null, 2, 4, 4], ['/m/01lynh', null, 2, 4, 4]]]], 'multicaptcha']);
  const r = parseWidgetResponse('reload', body);
  assert.equal(r.challengeType, 'multicaptcha');
  assert.deepEqual(r.objectIds, ['/m/04_sv', '/m/01lynh']);
  assert.equal(r.rows, 4);
  assert.equal(r.cols, 4);
});

test('userverify: verdicts 1 and 0, token never returned', () => {
  const ok = parseWidgetResponse('userverify', P + JSON.stringify(['uvresp', 'SECRET', 1]));
  assert.equal(ok.verdict, 1);
  assert.ok(!JSON.stringify(ok).includes('SECRET'));
  const embedded = ['rresp', 'B', null, 120, ['pmeta', ['/m/0199g', null, 3, 3, 3, null, 'Bike'], null, [1, 3000]], 'dynamic'];
  const no = parseWidgetResponse('userverify', P + JSON.stringify(['uvresp', 'X', 0, null, null, null, null, embedded]));
  assert.equal(no.verdict, 0);
  assert.equal(no.challengeType, 'dynamic');
  assert.deepEqual(no.objectIds, ['/m/0199g']);
});

test('replaceimage and garbage give nulls without throwing', () => {
  const empty = { challengeType: null, objectIds: [], rows: null, cols: null, label: null, extra: null, verdict: null };
  assert.deepEqual(parseWidgetResponse('replaceimage', P + JSON.stringify(['dresp', 'B', ['id']])), empty);
  for (const body of ['', 'not json', P + '{', P + 'null', P + '[1,2]', P + '["uvresp","t","maybe"]']) {
    for (const kind of ['reload', 'userverify', 'replaceimage'] as const) {
      const r = parseWidgetResponse(kind, body);
      assert.equal(r.verdict, null);
      assert.equal(r.challengeType, null);
    }
  }
});
