import test from 'node:test';
import assert from 'node:assert/strict';
import { VaultStore } from './store';
import { SyncEventBus } from './syncBus';
import type { SyncEventMessage } from '../src/types';

test('syncVaultV2 tracks monotonic cursor, returns only deltas, and detects conflicts without overwriting', () => {
  const store = new VaultStore(undefined, ':memory:');
  const bus = new SyncEventBus();
  const events: SyncEventMessage[] = [];

  const user = store.createUser({
    email: 'syncv2@opennote.test',
    name: 'Sync Tester',
    passwordHash: 'hash_pw',
    vaultSalt: 'salt_abc',
  });

  store.setChangeListener((ev) => {
    bus.publish(ev.userId, {
      type: ev.type,
      seq: ev.seq,
      sourceClientId: ev.sourceClientId,
      ts: Date.now(),
    });
  });

  const unsub = bus.subscribe(user.id, (ev) => events.push(ev));

  // Device A pushes note_1 v1
  const resA1 = store.syncVaultV2(user.id, {
    clientId: 'dev_A',
    cursor: 0,
    notes: [
      {
        id: 'note_1',
        iv: 'iv_a1',
        ciphertext: 'ct_a1',
        updatedAt: 1000,
        version: 1,
      },
    ],
    folders: [
      {
        id: 'fld_1',
        iv: 'iv_f1',
        ciphertext: 'ct_f1',
        updatedAt: 1000,
        version: 1,
      },
    ],
  });

  assert.equal(resA1.conflicts.length, 0);
  assert.deepEqual(resA1.acceptedNoteIds, ['note_1']);
  assert.deepEqual(resA1.acceptedFolderIds, ['fld_1']);
  assert.equal(resA1.appliedNoteVersions['note_1'], 1);
  assert.equal(resA1.cursor, 2);
  assert.equal(resA1.notes.length, 0, 'accepted uploads are not echoed back unnecessarily');
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'vault_changed');
  assert.equal(events[0].sourceClientId, 'dev_A');

  // Device B starts from cursor 0 and pulls note_1 + fld_1
  const resB1 = store.syncVaultV2(user.id, {
    clientId: 'dev_B',
    cursor: 0,
    notes: [],
    folders: [],
  });
  assert.equal(resB1.cursor, 2);
  assert.equal(resB1.notes.length, 1);
  assert.equal(resB1.notes[0].id, 'note_1');
  assert.equal(resB1.notes[0].version, 1);
  assert.equal(resB1.folders.length, 1);

  // Device B edits note_1 from baseVersion 1 -> version 2
  const resB2 = store.syncVaultV2(user.id, {
    clientId: 'dev_B',
    cursor: resB1.cursor,
    notes: [
      {
        id: 'note_1',
        iv: 'iv_b2',
        ciphertext: 'ct_b2',
        updatedAt: 2000,
        version: 2,
        baseVersion: 1,
      },
    ],
    folders: [],
  });
  assert.equal(resB2.conflicts.length, 0);
  assert.equal(resB2.appliedNoteVersions['note_1'], 2);
  assert.equal(resB2.cursor, 3);

  // Device A was offline and also edited note_1 from stale baseVersion 1 -> version 2
  const resA2 = store.syncVaultV2(user.id, {
    clientId: 'dev_A',
    cursor: resA1.cursor,
    notes: [
      {
        id: 'note_1',
        iv: 'iv_a2_divergent',
        ciphertext: 'ct_a2_divergent',
        updatedAt: 2500,
        version: 2,
        baseVersion: 1,
      },
    ],
    folders: [],
  });

  // Server MUST NOT overwrite Device B's v2; it reports a conflict with serverEnvelope
  assert.equal(resA2.conflicts.length, 1);
  assert.equal(resA2.conflicts[0].id, 'note_1');
  assert.equal(resA2.conflicts[0].serverEnvelope.ciphertext, 'ct_b2');
  assert.equal(resA2.conflicts[0].serverEnvelope.version, 2);
  assert.equal(resA2.acceptedNoteIds.length, 0);
  assert.equal(resA2.cursor, 3);

  // Subsequent delta pull from cursor 3 returns 0 items (no redundant bandwidth)
  const resB3 = store.syncVaultV2(user.id, {
    clientId: 'dev_B',
    cursor: resB2.cursor,
    notes: [],
    folders: [],
  });
  assert.equal(resB3.notes.length, 0);
  assert.equal(resB3.folders.length, 0);
  assert.equal(resB3.cursor, 3);

  unsub();
  assert.equal(bus.getSubscriberCount(user.id), 0);
});

test('syncVaultV2 delivers MCP inbox reliably until client acknowledges inboxIds', () => {
  const store = new VaultStore(undefined, ':memory:');
  const user = store.createUser({
    email: 'inbox@opennote.test',
    name: 'Inbox Tester',
    passwordHash: 'hash_pw',
    vaultSalt: 'salt_inbox',
  });

  store.enqueueMcpCreate(user.id, {
    title: 'PROGRESS.md',
    content: '# Progress\n- Step 1',
    tags: ['mcp'],
  });

  // First sync peeks inbox without destroying it
  const first = store.syncVaultV2(user.id, {
    clientId: 'dev_1',
    cursor: 0,
    notes: [],
    folders: [],
  });
  assert.equal(first.mcpInbox.length, 1);
  assert.equal(first.mcpInbox[0].title, 'PROGRESS.md');
  const inboxId = first.mcpInbox[0].inboxId;
  assert.ok(inboxId);

  // Simulated dropped connection -> second sync without ack still receives the inbox item!
  const retry = store.syncVaultV2(user.id, {
    clientId: 'dev_1',
    cursor: first.cursor,
    notes: [],
    folders: [],
  });
  assert.equal(retry.mcpInbox.length, 1);

  // Once client persists locally and sends ackInboxIds, server clears it cleanly
  const acked = store.syncVaultV2(user.id, {
    clientId: 'dev_1',
    cursor: retry.cursor,
    notes: [],
    folders: [],
    ackInboxIds: [inboxId],
  });
  assert.equal(acked.mcpInbox.length, 0);
});
