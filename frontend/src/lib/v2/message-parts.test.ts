import { expect, it } from 'vitest';
import { messageParts } from '#lib/v2/message-parts.js';

it('follows the translated order of inline elements', () => {
  expect(
    messageParts(
      ({ guide, option }) => `${option}の説明は${guide}をご覧ください。`,
      'guide',
      'option'
    )
  ).toEqual([{ slot: 'option' }, 'の説明は', { slot: 'guide' }, 'をご覧ください。']);
});

it('leaves the text intact when a marker is missing', () => {
  expect(messageParts(() => 'Nothing to link here.', 'link')).toEqual(['Nothing to link here.']);
});

it('renders an element at every occurrence of a repeated marker', () => {
  expect(messageParts(({ code }) => `${code} then ${code}`, 'code')).toEqual([
    { slot: 'code' },
    ' then ',
    { slot: 'code' }
  ]);
});
