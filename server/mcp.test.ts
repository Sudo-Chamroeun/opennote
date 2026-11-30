import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { VaultStore } from './store';
import { decryptMcpToken, encryptMcpToken, hashApiToken } from './auth';
import { createMcpRouterHandlers } from './mcp';

function createMockRes() {
  const result = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    ended: false,
  };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    set(key: string, val: string) {
      result.headers[key.toLowerCase()] = val;
      return res;
    },
    json(payload: unknown) {
      result.body = payload;
      return res;
    },
    end() {
      result.ended = true;
      return res;
    },
  } as unknown as Response;
  return { res, result };
}

test('MCP router supports Claude Desktop Streamable HTTP negotiation, SSE 405 probe, notifications, and ?token= auth', () => {
  const store = new VaultStore(undefined, ':memory:');
  const user = store.createUser({
    email: 'desktop@example.com',
    name: 'Desktop User',
    passwordHash: 'hash',
    vaultSalt: 'salt',
    authProvider: 'password',
  });
  const rawToken = `mcp_${crypto.randomBytes(8).toString('hex')}`;
  store.createMcpToken(user.id, 'Claude Desktop', rawToken.slice(0, 8), hashApiToken(rawToken));
  store.setMcpNotes(user.id, [
    {
      id: 'n1',
      title: 'Architecture Notes',
      folderPath: 'Backend',
      tags: ['arch'],
      content: 'System design details',
      updatedAt: Date.now(),
    },
  ]);

  const handlers = createMcpRouterHandlers(store);

  // 1. GET with Accept: text/event-stream (Streamable HTTP client probe) returns 405 Allow: POST
  const getSse = createMockRes();
  handlers.handleGet(
    {
      headers: { accept: 'text/event-stream', authorization: `Bearer ${rawToken}` },
      query: {},
    } as unknown as Request,
    getSse.res,
  );
  assert.equal(getSse.result.statusCode, 405);
  assert.equal(getSse.result.headers.allow, 'POST');

  // 2. POST initialize via ?token= query param (Claude Desktop Custom Connector URL style)
  const initCall = createMockRes();
  handlers.handlePost(
    {
      headers: {},
      query: { token: rawToken },
      body: {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26' },
      },
    } as unknown as Request,
    initCall.res,
  );
  assert.equal(initCall.result.statusCode, 200);
  const initBody = initCall.result.body as { result: { protocolVersion: string } };
  assert.equal(initBody.result.protocolVersion, '2025-03-26');

  // 3. Notifications return 204 without JSON-RPC error
  const notifCall = createMockRes();
  handlers.handlePost(
    {
      headers: { authorization: `Bearer ${rawToken}` },
      query: {},
      body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    } as unknown as Request,
    notifCall.res,
  );
  assert.equal(notifCall.result.statusCode, 204);

  // 4. prompts/list returns empty prompts list cleanly
  const promptsCall = createMockRes();
  handlers.handlePost(
    {
      headers: { authorization: `Bearer ${rawToken}` },
      query: {},
      body: { jsonrpc: '2.0', id: 2, method: 'prompts/list' },
    } as unknown as Request,
    promptsCall.res,
  );
  assert.deepEqual((promptsCall.result.body as { result: { prompts: unknown[] } }).result.prompts, []);

  // 5. DELETE closes cleanly with 204
  const delCall = createMockRes();
  handlers.handleDelete({} as Request, delCall.res);
  assert.equal(delCall.result.statusCode, 204);
});

test('MCP router enforces token scopes, folder/file read vs readwrite permissions, diagram guards, and Project A vibecoding workflow', () => {
  const store = new VaultStore(undefined, ':memory:');
  const user = store.createUser({
    email: 'calz@example.com',
    name: 'calz',
    passwordHash: 'hash',
    vaultSalt: 'salt',
    authProvider: 'password',
  });

  // Read-only token initially
  const readOnlyToken = `mcp_ro_${crypto.randomBytes(6).toString('hex')}`;
  const roRecord = store.createMcpToken(
    user.id,
    'Reviewer',
    readOnlyToken.slice(0, 10),
    hashApiToken(readOnlyToken),
    { read: true, write: false, diagrams: false },
  );

  // Write-only (no diagrams) token
  const noDiagToken = `mcp_nd_${crypto.randomBytes(6).toString('hex')}`;
  store.createMcpToken(
    user.id,
    'WriterNoDiag',
    noDiagToken.slice(0, 10),
    hashApiToken(noDiagToken),
    { read: true, write: true, diagrams: false },
  );

  // Full Project A coding agent token
  const agentToken = `mcp_full_${crypto.randomBytes(6).toString('hex')}`;
  store.createMcpToken(
    user.id,
    'OpenCode Project A',
    agentToken.slice(0, 10),
    hashApiToken(agentToken),
    { read: true, write: true, diagrams: true },
  );

  store.setMcpBridgeState(
    user.id,
    [
      {
        id: 'n_project',
        title: 'PROJECT.md',
        folderId: 'f_proj_a',
        folderPath: 'Project A',
        tags: ['spec'],
        content: '# Project A Spec\nBuild API gateway.',
        permission: 'read',
        allowDiagrams: false,
        updatedAt: Date.now(),
      },
      {
        id: 'n_progress',
        title: 'PROGRESS.md',
        folderId: 'f_proj_a',
        folderPath: 'Project A',
        tags: ['wip'],
        content: '# Progress\n- [x] Init repo',
        permission: 'readwrite',
        allowDiagrams: false,
        updatedAt: Date.now(),
      },
      {
        id: 'n_secret',
        title: 'SECRET.md',
        folderId: 'f_private',
        folderPath: 'Private',
        tags: ['vault'],
        content: 'Do not share',
        permission: 'none',
        allowDiagrams: false,
        updatedAt: Date.now(),
      },
    ],
    [
      {
        id: 'f_proj_a',
        name: 'Project A',
        folderPath: 'Project A',
        permission: 'readwrite',
        allowDiagrams: true,
        updatedAt: Date.now(),
      },
      {
        id: 'f_private',
        name: 'Private',
        folderPath: 'Private',
        permission: 'none',
        allowDiagrams: false,
        updatedAt: Date.now(),
      },
    ],
  );

  const handlers = createMcpRouterHandlers(store);

  const callRpc = (token: string, method: string, params?: Record<string, unknown>) => {
    const res = createMockRes();
    handlers.handlePost(
      {
        headers: { authorization: `Bearer ${token}` },
        query: {},
        body: { jsonrpc: '2.0', id: 1, method, params },
      } as unknown as Request,
      res.res,
    );
    return res.result.body as {
      result?: {
        tools?: Array<{ name: string }>;
        resources?: Array<{ uri: string; name: string }>;
        isError?: boolean;
        content?: Array<{ type: string; text: string }>;
      };
      error?: { code: number; message: string };
    };
  };

  // 1. Read-only token sees only read tools and hidden SECRET.md is excluded
  const roTools = callRpc(readOnlyToken, 'tools/list').result?.tools?.map((t) => t.name) ?? [];
  assert.deepEqual(roTools, ['list_folders', 'list_notes', 'read_note', 'search_notes']);

  const roList = callRpc(readOnlyToken, 'tools/call', { name: 'list_notes', arguments: {} });
  const roListedNotes = JSON.parse(roList.result!.content![0].text) as Array<{ title: string }>;
  assert.deepEqual(
    roListedNotes.map((n) => n.title).sort(),
    ['PROGRESS.md', 'PROJECT.md'],
  );

  const roWriteAttempt = callRpc(readOnlyToken, 'tools/call', {
    name: 'append_note',
    arguments: { id: 'n_progress', content: 'Sneaky append' },
  });
  assert.equal(roWriteAttempt.result?.isError, true);

  // 2. Grant write scope dynamically to reviewer token, then test Read-Only note lock on PROJECT.md
  store.updateMcpToken(user.id, roRecord.id, { scopes: { read: true, write: true, diagrams: false } });
  const roUpgradedTools = callRpc(readOnlyToken, 'tools/list').result?.tools?.map((t) => t.name) ?? [];
  assert.ok(roUpgradedTools.includes('append_note'));
  assert.ok(!roUpgradedTools.includes('upsert_diagram'));

  const lockedNoteWrite = callRpc(readOnlyToken, 'tools/call', {
    name: 'update_note',
    arguments: { id: 'n_project', content: 'Overwrite spec' },
  });
  assert.equal(lockedNoteWrite.result?.isError, true);
  assert.match(lockedNoteWrite.result!.content![0].text, /Read Only/i);

  // 3. Token without diagrams scope cannot use upsert_diagram AND cannot sneak ```concept fence via append_note/update_note
  const sneakDiagram = callRpc(noDiagToken, 'tools/call', {
    name: 'append_note',
    arguments: {
      id: 'n_progress',
      content: '```concept\n{"id":"d1","title":"Bad","nodes":[],"edges":[]}\n```',
    },
  });
  assert.equal(sneakDiagram.result?.isError, true);
  assert.match(sneakDiagram.result!.content![0].text, /Diagram/i);

  const deniedUpsertDiag = callRpc(noDiagToken, 'tools/call', {
    name: 'upsert_diagram',
    arguments: {
      noteTitle: 'DIAGRAM.md',
      folder: 'Project A',
      title: 'System Map',
      nodes: [{ id: 'a', label: 'Core', icon: 'gaia' }],
    },
  });
  assert.equal(deniedUpsertDiag.result?.isError, true);

  // 4. Full agent token appends progress, updates tags, and builds DIAGRAM.md with GAIA + MINERVA icons inside Project A
  const appendRes = callRpc(agentToken, 'tools/call', {
    name: 'append_note',
    arguments: {
      title: 'PROGRESS.md',
      heading: 'Step 2 Complete',
      content: '- [x] Built OAuth middleware',
    },
  });
  assert.notEqual(appendRes.result?.isError, true);

  const tagRes = callRpc(agentToken, 'tools/call', {
    name: 'set_tags',
    arguments: { id: 'n_progress', tags: ['phase-2', 'done'], mode: 'add' },
  });
  assert.notEqual(tagRes.result?.isError, true);

  const diagRes = callRpc(agentToken, 'tools/call', {
    name: 'upsert_diagram',
    arguments: {
      noteTitle: 'DIAGRAM.md',
      folder: 'Project A',
      title: 'Project A Architecture',
      nodes: [
        { id: 'core', label: 'GAIA Hub', icon: 'gaia' },
        { id: 'auth', label: 'MINERVA Auth', icon: 'signal' },
        { id: 'fuel', label: 'Uranium DB', icon: 'uranium' },
      ],
      edges: [
        { fromId: 'core', toId: 'auth', label: 'verifies', routeStyle: 'orthogonal' },
        { fromId: 'auth', toId: 'fuel', label: 'queries', style: 'dashed' },
      ],
    },
  });
  assert.notEqual(diagRes.result?.isError, true);

  // Immediate subsequent read sees live updated PROGRESS.md and newly created DIAGRAM.md!
  const readDiag = callRpc(agentToken, 'tools/call', {
    name: 'read_note',
    arguments: { title: 'DIAGRAM.md' },
  });
  assert.match(readDiag.result!.content![0].text, /```concept/);
  assert.match(readDiag.result!.content![0].text, /"icon": "gaia"/);
  assert.match(readDiag.result!.content![0].text, /Folder: Project A/);

  // 5. Draining inbox produces clean upsert for PROGRESS.md (preserving id & folderId) + create for DIAGRAM.md
  const inbox = store.drainMcpInbox(user.id);
  assert.equal(inbox.length, 2);
  const progressEdit = inbox.find((i) => i.noteId === 'n_progress');
  const diagCreate = inbox.find((i) => i.title === 'DIAGRAM.md');
  assert.ok(progressEdit);
  assert.equal(progressEdit.action, 'upsert');
  assert.equal(progressEdit.folderId, 'f_proj_a');
  assert.match(progressEdit.content, /Step 2 Complete/);
  assert.ok(progressEdit.tags.includes('phase-2'));

  assert.ok(diagCreate);
  assert.equal(diagCreate.action, 'create');
  assert.equal(diagCreate.folderId, 'f_proj_a');
  assert.equal(diagCreate.allowDiagrams, true);
  assert.match(diagCreate.content, /"title": "Project A Architecture"/);
});

test('MCP router isolates multiple tokens by linked folders and individual notes', () => {
  const store = new VaultStore(undefined, ':memory:');
  const user = store.createUser({
    email: 'multi@example.com',
    name: 'multi',
    passwordHash: 'hash',
    vaultSalt: 'salt',
    authProvider: 'password',
  });

  // Token A: linked strictly to Project A folder
  const tokenA = `mcp_a_${crypto.randomBytes(6).toString('hex')}`;
  const recordA = store.createMcpToken(
    user.id,
    'OpenCode Project A',
    tokenA.slice(0, 10),
    hashApiToken(tokenA),
    { read: true, write: true, diagrams: true },
    { allowedFolderIds: ['f_proj_a'], allowedNoteIds: [] },
  );

  // Token B: linked strictly to Spec.md inside Project B (not the folder itself)
  const tokenB = `mcp_b_${crypto.randomBytes(6).toString('hex')}`;
  store.createMcpToken(
    user.id,
    'Spec Reviewer',
    tokenB.slice(0, 10),
    hashApiToken(tokenB),
    { read: true, write: true, diagrams: false },
    { allowedFolderIds: [], allowedNoteIds: ['n_spec'] },
  );

  // Token C: custom scoped with empty link lists (nothing linked yet)
  const tokenEmpty = `mcp_empty_${crypto.randomBytes(6).toString('hex')}`;
  store.createMcpToken(
    user.id,
    'Unlinked Agent',
    tokenEmpty.slice(0, 10),
    hashApiToken(tokenEmpty),
    { read: true, write: true, diagrams: true },
    { allowedFolderIds: [], allowedNoteIds: [] },
  );

  store.setMcpBridgeState(
    user.id,
    [
      {
        id: 'n_plan_a',
        title: 'PLAN_A.md',
        folderId: 'f_proj_a',
        folderPath: 'Project A',
        tags: ['a'],
        content: 'Plan A',
        permission: 'readwrite',
        allowDiagrams: true,
        updatedAt: Date.now(),
      },
      {
        id: 'n_spec',
        title: 'Spec.md',
        folderId: 'f_proj_b',
        folderPath: 'Project B',
        tags: ['b'],
        content: 'Spec B',
        permission: 'readwrite',
        allowDiagrams: false,
        updatedAt: Date.now(),
      },
      {
        id: 'n_other_b',
        title: 'Internal_B.md',
        folderId: 'f_proj_b',
        folderPath: 'Project B',
        tags: ['b'],
        content: 'Other B',
        permission: 'readwrite',
        allowDiagrams: false,
        updatedAt: Date.now(),
      },
    ],
    [
      {
        id: 'f_proj_a',
        name: 'Project A',
        folderPath: 'Project A',
        permission: 'readwrite',
        allowDiagrams: true,
        updatedAt: Date.now(),
      },
      {
        id: 'f_proj_b',
        name: 'Project B',
        folderPath: 'Project B',
        permission: 'readwrite',
        allowDiagrams: false,
        updatedAt: Date.now(),
      },
    ],
  );

  const handlers = createMcpRouterHandlers(store);
  const callRpc = (token: string, method: string, params?: Record<string, unknown>) => {
    const res = createMockRes();
    handlers.handlePost(
      {
        headers: { authorization: `Bearer ${token}` },
        query: {},
        body: { jsonrpc: '2.0', id: 1, method, params },
      } as unknown as Request,
      res.res,
    );
    return res.result.body as {
      result?: {
        isError?: boolean;
        content?: Array<{ type: string; text: string }>;
      };
    };
  };

  // Token A sees only Project A and PLAN_A.md
  const aFolders = JSON.parse(
    callRpc(tokenA, 'tools/call', { name: 'list_folders', arguments: {} }).result!.content![0].text,
  ) as Array<{ name: string }>;
  assert.deepEqual(
    aFolders.map((f) => f.name),
    ['Project A'],
  );

  const aNotes = JSON.parse(
    callRpc(tokenA, 'tools/call', { name: 'list_notes', arguments: {} }).result!.content![0].text,
  ) as Array<{ title: string }>;
  assert.deepEqual(
    aNotes.map((n) => n.title),
    ['PLAN_A.md'],
  );

  // Token A cannot read Spec.md or create notes in Project B
  const aReadB = callRpc(tokenA, 'tools/call', { name: 'read_note', arguments: { id: 'n_spec' } });
  assert.equal(aReadB.result?.isError, true);
  const aCreateB = callRpc(tokenA, 'tools/call', {
    name: 'create_note',
    arguments: { title: 'Sneak.md', folder: 'Project B', content: 'hi' },
  });
  assert.equal(aCreateB.result?.isError, true);

  // Token A CAN create a note in Project A (auto-resolving its single linked writable folder)
  const aCreateA = callRpc(tokenA, 'tools/call', {
    name: 'create_note',
    arguments: { title: 'PROGRESS_A.md', content: 'done' },
  });
  assert.notEqual(aCreateA.result?.isError, true);

  // Token B sees ONLY Spec.md (not Internal_B.md or PLAN_A.md) and cannot create notes in Project B because folder wasn't linked
  const bNotes = JSON.parse(
    callRpc(tokenB, 'tools/call', { name: 'list_notes', arguments: {} }).result!.content![0].text,
  ) as Array<{ title: string }>;
  assert.deepEqual(
    bNotes.map((n) => n.title),
    ['Spec.md'],
  );
  const bCreateB = callRpc(tokenB, 'tools/call', {
    name: 'create_note',
    arguments: { title: 'Unwanted.md', folder: 'Project B', content: 'hi' },
  });
  assert.equal(bCreateB.result?.isError, true);

  // Unlinked token sees zero notes and zero folders
  const emptyNotes = JSON.parse(
    callRpc(tokenEmpty, 'tools/call', { name: 'list_notes', arguments: {} }).result!.content![0]
      .text,
  ) as Array<{ title: string }>;
  assert.equal(emptyNotes.length, 0);

  // Editing Token A links to include Project B immediately grants access to Project B notes
  store.updateMcpToken(user.id, recordA.id, {
    allowedFolderIds: ['f_proj_a', 'f_proj_b'],
    allowedNoteIds: [],
  });
  const aUpdatedNotes = JSON.parse(
    callRpc(tokenA, 'tools/call', { name: 'list_notes', arguments: {} }).result!.content![0].text,
  ) as Array<{ title: string }>;
  assert.ok(aUpdatedNotes.some((n) => n.title === 'Spec.md'));
  assert.ok(aUpdatedNotes.some((n) => n.title === 'PLAN_A.md'));

  // Resetting Token A back to unrestricted (null/null) grants access to all shared items
  store.updateMcpToken(user.id, recordA.id, {
    allowedFolderIds: null,
    allowedNoteIds: null,
  });
  const aAllFolders = JSON.parse(
    callRpc(tokenA, 'tools/call', { name: 'list_folders', arguments: {} }).result!.content![0].text,
  ) as Array<{ name: string }>;
  assert.deepEqual(
    aAllFolders.map((f) => f.name).sort(),
    ['Project A', 'Project B'],
  );

  // Encrypted token storage persists raw secret securely across listing and updates
  const sealed = encryptMcpToken(tokenA);
  assert.notEqual(sealed, tokenA);
  assert.equal(decryptMcpToken(sealed), tokenA);
  const tokenPersisted = store.createMcpToken(
    user.id,
    'Persistent Key',
    tokenA.slice(0, 10),
    hashApiToken(`${tokenA}_persisted`),
    { read: true, write: false, diagrams: false },
    { tokenEncrypted: encryptMcpToken(`${tokenA}_persisted`) },
  );
  const listed = store.listMcpTokens(user.id).find((t) => t.id === tokenPersisted.id);
  assert.ok(listed?.tokenEncrypted);
  assert.equal(decryptMcpToken(listed!.tokenEncrypted!), `${tokenA}_persisted`);
});



