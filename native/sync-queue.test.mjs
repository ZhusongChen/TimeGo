import assert from 'node:assert/strict';
import test from 'node:test';
import { createSyncQueue } from './sync-queue.mjs';

test('changes during an upload share one follow-up sync', async () => {
  const sent = [];
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const enqueue = createSyncQueue(async login => {
    sent.push(login);
    if (sent.length === 1) await first;
    return sent.length;
  });

  const upload = enqueue('initial');
  await Promise.resolve();
  assert.deepEqual(sent, ['initial']);
  assert.equal(enqueue('first change'), upload);
  assert.equal(enqueue('latest change'), upload);
  release();
  assert.equal(await upload, 2);
  assert.deepEqual(sent, ['initial', 'latest change']);
});

test('a failed sync leaves the queue reusable', async () => {
  const enqueue = createSyncQueue(async login => {
    if (login === 'offline') throw new Error('offline');
    return 'uploaded';
  });
  await assert.rejects(enqueue('offline'), /offline/);
  assert.equal(await enqueue('online'), 'uploaded');
});
