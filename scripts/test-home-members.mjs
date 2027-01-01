// Integration test for a disposable home deployment on 127.0.0.1:3188.
// Run "seed" on an empty old database, migrate, then run "check" against the new build.
// Pass the disposable instance's setup code with node --env-file=... (never a production profile).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = 'http://127.0.0.1:3188';
const password = 'test-only-parents-2027';
const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Hong_Kong' });
const now = new Date().toISOString();
const [mode] = process.argv.slice(2);
assert.ok(['seed', 'check'].includes(mode));
assert.equal(process.env.PACE_HTTP_PORT, '3188');
assert.equal(process.env.PACE_LAN_IP, '127.0.0.1');

function client() {
  let cookie = '';
  let account;
  async function api(path, data, expected = 200, childId) {
    const res = await fetch(base + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      redirect: 'error',
      headers: {
        cookie, origin: base, 'content-type': 'application/json',
        ...(childId ? { 'x-pace-child': childId } : {}),
      },
      body: data ? JSON.stringify({ account, ...data }) : undefined,
    });
    const json = await res.json();
    if (expected !== null) assert.equal(res.status, expected, path + ' ' + res.status + ' ' + (json.error ?? ''));
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return expected === null ? res.status : json;
  }
  const auth = (action, fields, status = 201) => api('auth/home', { action, password, ...fields }, status);
  const family = (data, status) => api('family', data, status);
  const pull = (id, status) => api('sync/pull-all', null, status, id);
  return {
    api, auth, family, pull,
    get id() { return account; },
    async login(username, setup = false) {
      if (setup) await auth('setup', { username, setupCode: process.env.PACE_SETUP_CODE });
      else await auth('login', { username }, 200);
      account = (await api('auth/me')).user.uid;
    },
    async desk(id) { return (await family()).children.find(c => c.childId === id); },
    async push(ops, childId, revision, status) {
      return api('sync/push', {
        ops, childId, batch: randomUUID(), revision: revision ?? (await pull(childId)).revision,
      }, status);
    },
  };
}
const task = (id, title, extra = {}) => ({
  table: 'tasks', action: 'create', recordId: id,
  payload: { title, date: day, status: 'PENDING', act_time: 0, est_time: 10, created_at: now, updated_at: now, ...extra },
});
const parent = client(), child = client(), second = client();
if (mode === 'seed') {
  assert.equal((await parent.api('auth/home')).needsSetup, true);
  await parent.login('founder', true);
  await parent.auth('child', { username: 'learner' });
  await parent.auth('child', { username: 'sibling' });
  await child.login('learner');
  await child.push([
    task(11, '旧作业', { status: 'COMPLETED', act_time: 9 }),
    task(12, '待检查', { study: { request: { kind: 'check', id: 'review' }, sign: true } }),
    { table: 'execution_logs', action: 'create', recordId: 1,
      payload: { taskId: 11, startTime: new Date(Date.now() - 540000).toISOString(), endTime: now } },
  ]);
  for (const action of [
    { type: 'point', id: 11 },
    { type: 'wish', title: '旧愿望', cost: 3 },
    { type: 'assign', day, rows: [{ title: '待接收', tags: [], minutes: 12, school: false, sign: false }] },
  ]) {
    await parent.family({ action, childId: child.id, revision: (await parent.desk(child.id)).revision });
  }
  console.log('Seeded two legacy links, tasks, log, point, wish and pending delivery');
} else {
  await parent.login('founder');
  await child.login('learner');
  const id = child.id;
  const original = await parent.desk(id);
  assert.equal(original.board.points, 1);
  assert.equal(original.board.wishes[0].title, '旧愿望');
  assert.equal(original.board.pending[0].rows[0].title, '待接收');
  assert.equal(original.revision, 3);
  assert.equal(original.guardians[0].uid, parent.id);
  const snapshot = (await parent.pull(id)).data;
  assert.equal(snapshot.tasks.find(t => t.id === 11).act_time, 9);
  assert.equal(snapshot.execution_logs[0].taskId, 11);
  console.log('Legacy logins, relationships and shared data intact');
  const sibling = (await parent.family()).children.find(c => c.childId !== id).childId;
  const fields = { username: 'guardian', nickname: '测试家长', current: password, childIds: [id] };
  await child.auth('parent', fields, 403);
  await parent.auth('parent', { ...fields, current: 'incorrect credentials' }, 403);
  await parent.auth('parent', { ...fields, childIds: [id, parent.id] }, 409);
  assert.equal((await parent.family()).directory.parents.length, 1);
  await parent.auth('parent', fields);
  await second.login('guardian');
  await second.auth('parent', { ...fields, username: 'unexpected' }, 403);
  assert.equal((await second.family()).directory, undefined);
  assert.equal((await second.family()).children.length, 1);
  assert.equal((await child.family()).own.guardians.length, 2);
  assert.deepEqual((await second.pull(id)).data, snapshot);
  const change = (who, childId, parentId, linked, expected) =>
    who.family({ type: 'guardian', childId, parentId, linked }, expected);
  await change(second, sibling, second.id, true, 403);
  await change(child, id, parent.id, false, 403);
  await second.pull(sibling, 403);
  await second.auth('reset', { childId: sibling, current: password }, 403);
  await second.push([task(22, '不可写入')], sibling, 0, 403);
  await change(parent, sibling, second.id, true);
  assert.equal((await second.family()).children.length, 2);
  await second.pull(sibling);
  await change(parent, sibling, second.id, false);
  await second.pull(sibling, 403);
  console.log('Two parents, two children, scoped access and administrator checks passed');

  const before = (await second.pull(id)).revision;
  await second.push([task(13, '共同作业', { study: { createdBy: 'child', parentUsername: 'founder' } })], id, before);
  await parent.push([task(14, '过期写入')], id, before, 409);
  const created = (await parent.pull(id)).data.tasks.find(t => t.id === 13);
  assert.equal(created.study.createdBy, 'parent');
  assert.equal(created.study.parentUsername, 'guardian');
  await child.push([{
    ...task(13, '共同作业', { study: { createdBy: 'child', parentUsername: 'forged' } }), action: 'update',
  }]);
  assert.equal((await parent.pull(id)).data.tasks.find(t => t.id === 13).study.parentUsername, 'guardian');
  const boardAction = async (who, action, expected = 200) => who.family({
    action, childId: id, revision: (await who.desk(id)).revision,
  }, expected);
  await boardAction(second, { type: 'resolve', id: 'review' });
  const signature = (await parent.desk(id)).board.tasks.find(t => t.id === 12).request;
  assert.equal(signature.kind, 'sign');
  await boardAction(parent, { type: 'resolve', id: signature.id });
  const shared = await second.desk(id);
  assert.equal(shared.board.tasks.find(t => t.id === 12).signed, true);
  const point = { childId: id, revision: shared.revision, action: { type: 'point', id: 12 } };
  const results = await Promise.all([parent.family(point, null), second.family(point, null)]);
  assert.deepEqual([...results].sort(), [200, 409]);
  assert.equal((await parent.desk(id)).board.points, 2);
  const events = (await second.desk(id)).events;
  assert.equal(events.find(e => e.action === '布置作业').actor.uid, second.id);
  assert.equal(events.find(e => e.action === '检查通过').actor.uid, second.id);
  assert.equal(events.find(e => e.action === '签字确认').actor.uid, parent.id);
  assert.equal(events.filter(e => e.action === '奖励 1 分').length, 1);
  assert.equal(events.find(e => e.action === '奖励 1 分').actor.uid, results.indexOf(200) ? second.id : parent.id);
  const repeat = {
    childId: id, revision: (await second.pull(id)).revision, id: 11,
    updatedAt: snapshot.tasks.find(t => t.id === 11).updated_at,
    action: { kind: 'repeat', minutes: 10 },
  };
  if (new Date().toLocaleString('en-GB', { timeZone: 'Asia/Hong_Kong', hour: '2-digit' }) < '22') {
    await second.api('sync/task-action', repeat);
    assert.equal((await parent.desk(id)).events[0].actor.uid, second.id);
  }
  console.log('Shared work, review, signature, stale-write rejection and exactly-once rewards passed');

  const invite = async () => (await child.family({ type: 'invite' })).invite;
  const join = (code, status) => second.family({ type: 'join', code }, status);
  const expired = await invite();
  await child.family({ type: 'cancelInvite' });
  await join(expired, 400);
  assert.equal((await child.family()).own.guardians.length, 2);
  const stale = await invite();
  await second.family({ type: 'unlink', childId: id });
  await join(stale, 400);
  await second.pull(id, 403);
  await second.push([task(15, '不可写入')], id, (await parent.pull(id)).revision, 403);
  await second.api('sync/task-action', repeat, 409);
  await second.family(point, 403);
  await second.auth('reset', { childId: id, current: password }, 403);
  assert.equal((await parent.desk(id)).board.points, 2);
  const fresh = await invite();
  await join(fresh, 200);
  await join(fresh, 400);
  await parent.family({ type: 'unlink', childId: id });
  await parent.pull(id, 403);
  assert.equal((await second.desk(id)).board.wishes[0].title, '旧愿望');
  await change(parent, id, second.id, false);
  assert.equal((await child.family()).own, null);
  await change(parent, id, parent.id, true);
  assert.equal((await parent.desk(id)).board.points, 2);
  assert.equal((await parent.desk(id)).board.pending[0].rows[0].title, '待接收');
  await change(parent, id, second.id, true);
  console.log('Invites, revocation and preservation through last unlink/relink passed');

  await second.auth('child', { username: 'newchild' });
  const newChild = client();
  await newChild.login('newchild');
  assert.deepEqual((await newChild.family()).own.guardians.map(g => g.uid), [second.id]);
  await parent.pull(newChild.id, 403);
  await second.pull(newChild.id);
  assert.ok((await parent.family()).directory.children.some(c => c.uid === newChild.id));
  const code = (await newChild.family({ type: 'invite' })).invite;
  const redeem = () => parent.family({ type: 'join', code }, null);
  const attempts = await Promise.all([redeem(), redeem()]);
  assert.ok(attempts.includes(200) && attempts.some(status => [400, 409].includes(status)));
  assert.equal((await newChild.family()).own.guardians.length, 2);
  await parent.pull(newChild.id);
  console.log('New child, administrator scope and concurrent single-use pairing passed');
}
