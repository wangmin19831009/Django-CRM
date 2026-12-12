import { readFileSync } from 'node:fs';
import { parse, type AST } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { baseLocale, locales } from '#lib/paraglide/runtime.js';

const read = (path: string) => readFileSync(path, 'utf8');
const catalog = (locale: string) =>
  JSON.parse(read(`messages/${locale}.json`)) as Record<string, string>;

function parameters(text: string) {
  return [...new Set(Array.from(text.matchAll(/\{\s*(\w+)\s*\}/g), (match) => match[1]))].sort();
}

it('keeps the five plain-text catalogs in sync, including parameter names', () => {
  expect(baseLocale).toBe('en');
  expect(locales).toEqual(['en', 'zh-CN', 'zh-TW', 'ja', 'ko']);
  const en = catalog(baseLocale);
  const keys = Object.keys(en).sort();
  for (const locale of locales) {
    const messages = catalog(locale);
    expect(Object.keys(messages).sort(), locale).toEqual(keys);
    for (const key of keys) {
      const where = `${locale}:${key}`;
      expect(key, where).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/);
      expect(messages[key], where).toBeTypeOf('string');
      expect(messages[key], where).not.toContain('<');
      expect(parameters(messages[key]), where).toEqual(parameters(en[key]));
    }
  }
});

const attributes = new Set(['placeholder', 'title', 'aria-label', 'alt', 'label']);

function rawCopy(source: string, file: string) {
  const found: string[] = [];
  function report(node: { start: number }, text: string) {
    if (/[a-z]/i.test(text)) {
      const line = source.slice(0, node.start).split('\n').length;
      found.push(`${file}:${line}: ${text.trim()}`);
    }
  }

  function copyIn(expression: AST.ExpressionTag['expression'], tag: AST.ExpressionTag) {
    if (expression.type === 'Literal' && typeof expression.value === 'string') {
      report(tag, expression.value);
    } else if (expression.type === 'TemplateLiteral') {
      for (const part of expression.quasis) report(tag, part.value.raw);
    } else if (expression.type === 'ConditionalExpression') {
      copyIn(expression.consequent, tag);
      copyIn(expression.alternate, tag);
    } else if (expression.type === 'LogicalExpression') {
      copyIn(expression.right, tag);
    }
  }

  // Walk only the template fragment. Attribute text also appears as Text
  // nodes, so stop at attributes that are not part of the visible copy.
  function walk(value: unknown): void {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) return value.forEach(walk);
    const node = value as AST.TemplateNode;
    if (node.type === 'Text') return report(node, node.data ?? '');
    if (node.type === 'StyleDirective') return;
    if (node.type === 'Attribute' && !attributes.has(node.name ?? '')) return;
    if (node.type === 'ExpressionTag') return copyIn(node.expression, node);
    Object.values(value).forEach(walk);
  }

  walk(parse(source, { modern: true, filename: file }).fragment);
  return found;
}

describe('converted Svelte templates', () => {
  it('distinguishes visible copy from scripts, styles, comments and identifiers', () => {
    const markup = `<script lang="ts">const label = 'Script';</script>
      <!-- Ignore this --> <div class="text" style:display={label ? 'none' : null} title="Edit {label}">Hello {label}</div>
      <input placeholder="Name" aria-label={'Search'} /><img alt="Photo" src="/logo.png" />
      <Panel label="Details" />{label ? 'Open' : label}<style>div {color: red}</style>`;
    expect(rawCopy(markup, 'Example.svelte').map((issue) => issue.split(': ').at(-1))).toEqual([
      'Edit',
      'Hello',
      'Name',
      'Search',
      'Photo',
      'Details',
      'Open'
    ]);
  });

  it('has no raw English text or labels in listed files', () => {
    const files = read('scripts/i18n-converted.txt').trim().split(/\r?\n/).filter(Boolean);
    expect(files.length).toBeGreaterThan(0);
    expect(files.flatMap((file) => rawCopy(read(file), file))).toEqual([]);
  });
});
