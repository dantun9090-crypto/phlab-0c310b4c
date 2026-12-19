import { describe, expect, it } from 'vitest';
import { toFirestoreValue } from './firestore-admin';

describe('toFirestoreValue', () => {
  it('stores a "__proto__" key like any other key instead of dropping it', () => {
    const input = JSON.parse('{"__proto__":"hidden","visible":"x"}');
    const sent = JSON.parse(JSON.stringify(toFirestoreValue(input)));
    expect(Object.keys(sent.mapValue.fields).sort()).toEqual(['__proto__', 'visible']);
    expect(sent.mapValue.fields['__proto__']).toEqual({ stringValue: 'hidden' });
  });
});
