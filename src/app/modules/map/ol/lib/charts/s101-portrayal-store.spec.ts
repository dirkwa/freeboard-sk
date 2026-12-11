import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import type { Catalogue } from '@dirkwa/s-100/render';
import type { S101Dataset } from '@dirkwa/s-100/s101';

import { S101PortrayalStore } from './s101-portrayal-store';
import { portrayOrReuse } from './s101.service';

describe('S101PortrayalStore', () => {
  it('gives back what it kept, by key', async () => {
    const store = new S101PortrayalStore(new IDBFactory());
    const text = '12\tPointInstruction:BOYLAT13\n'.repeat(1000);
    await store.put('a', text);
    expect(await store.get('a')).toBe(text);
    expect(await store.get('b')).toBeUndefined();
  });

  it('keeps only the most recent portrayals', async () => {
    const store = new S101PortrayalStore(new IDBFactory(), 2);
    for (const key of ['a', 'b', 'c']) {
      await store.put(key, key);
      await new Promise((r) => setTimeout(r, 2));
    }
    expect(await store.get('a')).toBeUndefined();
    expect(await store.get('b')).toBe('b');
    expect(await store.get('c')).toBe('c');
  });

  it('keeps nothing without IndexedDB', async () => {
    const store = new S101PortrayalStore(null);
    await store.put('a', 'x');
    expect(await store.get('a')).toBeUndefined();
  });
});

describe('portrayOrReuse', () => {
  const cat = {
    rules: { 'main.lua': '' },
    hostLua: '',
    fcLua: ''
  } as unknown as Catalogue;
  const ds = { name: 'cell' } as unknown as S101Dataset;
  const files = () => [new Uint8Array([1, 2, 3])];

  it('portrays a cell once, then parses it and takes the kept portrayal', async () => {
    const client = {
      parse: vi.fn(() =>
        Promise.resolve({ type: 'parsed' as const, ds, ms: {} })
      ),
      load: vi.fn(() =>
        Promise.resolve({
          type: 'loaded' as const,
          ds,
          instructions: new Map([['7', 'NullInstruction']]),
          errors: [],
          ms: {}
        })
      )
    };
    const store = new S101PortrayalStore(new IDBFactory());

    const put = vi.spyOn(store, 'put');

    const first = await portrayOrReuse(client, store, cat, files(), []);
    await put.mock.results[0].value;
    const again = await portrayOrReuse(client, store, cat, files(), []);

    expect(first.reused).toBe(false);
    expect(client.load).toHaveBeenCalledTimes(1);
    expect(again.reused).toBe(true);
    expect(again.instructions).toEqual(first.instructions);
    expect(again.ds).toBe(ds);
  });

  it('portrays again when a context parameter changed', async () => {
    const client = {
      parse: vi.fn(),
      load: vi.fn(() =>
        Promise.resolve({
          type: 'loaded' as const,
          ds,
          instructions: new Map(),
          errors: [],
          ms: {}
        })
      )
    };
    const store = {
      get: vi.fn(() => Promise.resolve(undefined)),
      put: vi.fn(() => Promise.resolve())
    };
    await portrayOrReuse(client, store, cat, files(), []);
    await portrayOrReuse(client, store, cat, files(), [
      { name: 'SafetyContour', type: 'real', value: '5' }
    ]);
    expect(client.load).toHaveBeenCalledTimes(2);
    expect(client.parse).not.toHaveBeenCalled();
    const [[first], [second]] = store.put.mock.calls as unknown as [string][];
    expect(first).not.toBe(second);
  });
});
