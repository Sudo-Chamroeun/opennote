import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractInlineTags,
  extractWikilinks,
  parseMarkdownBlocks,
  toggleChecklistLine,
} from './markdown';

test('extractInlineTags ignores code blocks and extracts unique lowercase tags', () => {
  const md = [
    '# Title',
    'Working on #Architecture and #api-design today.',
    '```ts',
    'const ignored = "#notATag";',
    '```',
    'Repeat #architecture and `#inlineCodeTag`.',
  ].join('\n');

  assert.deepEqual(extractInlineTags(md), ['architecture', 'api-design']);
});

test('extractWikilinks extracts note references with optional aliases', () => {
  const md = 'See [[Auth Flow]] and [[Sync Engine|Sync Spec]] for details.';
  assert.deepEqual(extractWikilinks(md), ['Auth Flow', 'Sync Engine']);
});

test('parseMarkdownBlocks parses headings, checklists, tables, and concept blocks', () => {
  const md = [
    '# Main Heading',
    '',
    '- [ ] Draft schema',
    '- [x] Setup Docker',
    '',
    '| Service | Port |',
    '| --- | --- |',
    '| Web | 3000 |',
    '',
    '```concept',
    '{"id":"d1","title":"API","nodes":[],"edges":[]}',
    '```',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'list');
  if (blocks[1].type === 'list') {
    assert.equal(blocks[1].items[0].checked, false);
    assert.equal(blocks[1].items[1].checked, true);
  }
  assert.equal(blocks[2].type, 'table');
  assert.equal(blocks[3].type, 'concept');
});

test('toggleChecklistLine flips checkbox state on target line', () => {
  const md = '- [ ] First\n- [x] Second';
  const toggled = toggleChecklistLine(md, 0);
  assert.equal(toggled, '- [x] First\n- [x] Second');
  assert.equal(toggleChecklistLine(toggled, 1), '- [x] First\n- [ ] Second');
});

test('parseMarkdownBlocks and applyAlignmentToMarkdown support aligned blocks and Khmer/Arial font classes', async () => {
  const { applyAlignmentToMarkdown, getEditorFontClass } = await import('./markdown');
  assert.equal(getEditorFontClass('arial'), 'font-note-arial');
  assert.equal(getEditorFontClass('khmer_battambang'), 'font-note-khmer-battambang');
  assert.equal(getEditorFontClass('khmer_siemreap'), 'font-note-khmer-siemreap');
  assert.equal(getEditorFontClass('khmer_muollight'), 'font-note-khmer-muollight');

  const aligned = applyAlignmentToMarkdown('Hello World', 0, 11, 'center');
  assert.equal(aligned.content, '<div align="center">\nHello World\n</div>');
  const blocks = parseMarkdownBlocks(aligned.content);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'aligned');
  if (blocks[0].type === 'aligned') {
    assert.equal(blocks[0].align, 'center');
    assert.equal(blocks[0].blocks[0].type, 'paragraph');
  }

  // Toggling same alignment unwraps cleanly
  const unwrapped = applyAlignmentToMarkdown(aligned.content, 0, aligned.content.length, 'center');
  assert.equal(unwrapped.content, 'Hello World');
});

test('parseMarkdownBlocks preserves explicit ordered list numbers (1, 2, 4 and 4) across blocks', async () => {
  const { getNextOrderedListPrefix } = await import('./markdown');
  const md = [
    '4. Standalone fourth item',
    '',
    '1. First item',
    '2. Second item',
    '4. Fourth item',
    '',
    '- Sub note',
    '',
    '5. Fifth item after bullet',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  const lists = blocks.filter((b): b is Extract<typeof b, { type: 'list' }> => b.type === 'list');
  assert.equal(lists.length, 4);

  assert.equal(lists[0].ordered, true);
  assert.deepEqual(lists[0].items.map((it) => it.num), [4]);

  assert.equal(lists[1].ordered, true);
  assert.deepEqual(lists[1].items.map((it) => it.num), [1, 2, 4]);

  assert.equal(lists[2].ordered, false);

  assert.equal(lists[3].ordered, true);
  assert.deepEqual(lists[3].items.map((it) => it.num), [5]);

  assert.equal(getNextOrderedListPrefix('1. One\n2. Two\n', '1. One\n2. Two\n'.length), '3. ');
  assert.equal(getNextOrderedListPrefix('Plain paragraph\n', 'Plain paragraph\n'.length), '1. ');
});

test('parseMarkdownBlocks preserves Unicode bullet lines, single-newline lines, parenthesized numbers, and indentation depth', () => {
  const md = [
    '4. Phases and steps',
    'Phase 0: Foundation',
    'Goal: running skeleton.',
    '• 0.1 Repo and tooling',
    '• 0.2 Database foundation',
    'Owner test: run checks.',
    '',
    '1) Parent step',
    '  2) Indented child step',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0].type, 'list');
  if (blocks[0].type === 'list') {
    assert.equal(blocks[0].ordered, true);
    assert.equal(blocks[0].items[0].num, 4);
    assert.equal(blocks[0].items[0].markerSep, '.');
  }

  assert.equal(blocks[1].type, 'paragraph');
  if (blocks[1].type === 'paragraph') {
    assert.equal(blocks[1].text, 'Phase 0: Foundation\nGoal: running skeleton.');
  }

  assert.equal(blocks[2].type, 'list');
  if (blocks[2].type === 'list') {
    assert.equal(blocks[2].ordered, false);
    assert.equal(blocks[2].items.length, 2);
    assert.equal(blocks[2].items[0].text, '0.1 Repo and tooling');
    assert.equal(blocks[2].items[1].text, '0.2 Database foundation');
  }

  assert.equal(blocks[3].type, 'paragraph');
  if (blocks[3].type === 'paragraph') {
    assert.equal(blocks[3].text, 'Owner test: run checks.');
  }

  assert.equal(blocks[4].type, 'list');
  if (blocks[4].type === 'list') {
    assert.equal(blocks[4].ordered, true);
    assert.deepEqual(
      blocks[4].items.map((it) => ({ num: it.num, sep: it.markerSep, depth: it.depth })),
      [
        { num: 1, sep: ')', depth: 0 },
        { num: 2, sep: ')', depth: 1 },
      ],
    );
  }
});
