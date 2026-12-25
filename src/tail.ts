import { open } from 'node:fs/promises';
import { byteLimit, pretty, readLog } from './log';

interface Row { offset: number; text: string }
interface Snapshot {
  id: string;
  size: number;
  guard: Buffer;
  partial: Buffer;
  rows: Row[];
  limit: number;
  format: boolean;
}

export interface Patch {
  reset: boolean;
  remove: number;
  added: Row[];
  rows: Row[];
  bytesRead: number;
  lineDelta: number;
}

const lines = (text: string) => 1 + (text.match(/\n/g)?.length ?? 0);

export class Tail {
  private previous?: Snapshot;
  constructor(private readonly path: string, private readonly cap = byteLimit) {}

  async update(limit: number, format: boolean, force = false): Promise<Patch> {
    // A whole JSON document may change structure anywhere, including at the end.
    if (format && /\.json$/i.test(this.path)) {
      this.previous = undefined;
      const text = await readLog(this.path, limit, this.cap, true);
      const rows = [{offset: 0, text}];
      return {reset:true, remove:0, added:rows, rows, bytesRead:Buffer.byteLength(text), lineDelta:0};
    }
    const file = await open(this.path, 'r');
    try {
      const stat = await file.stat();
      if (!stat.isFile()) throw Error('Select a regular file.');
      const {size} = stat;
      const id = stat.dev + ':' + stat.ino;
      const floor = Math.max(0, size - this.cap);
      let old = this.previous;
      if (force || old?.id !== id || old.limit !== limit || old.format !== format ||
          size <= old.size || old.size - old.partial.length < floor) old = undefined;

      let bytesRead = 0;
      const read = async (start: number) => {
        const buffer = Buffer.alloc(size - start);
        for (let i = 0; i < buffer.length;) {
          const result = await file.read(buffer, i, buffer.length - i, start + i);
          if (!result.bytesRead) throw Error('Log changed during read. Refresh to retry.');
          i += result.bytesRead;
          bytesRead += result.bytesRead;
        }
        return buffer;
      };
      // Recheck the boundary to catch truncate-and-regrow between polls.
      let block: Buffer | undefined;
      if (old) {
        block = await read(old.size - old.guard.length);
        if (!block.subarray(0, old.guard.length).equals(old.guard)) old = undefined;
      }
      if (!old || !block) block = await read(Math.max(0, floor - 1));
      const guard = Buffer.from(block.subarray(-64));
      const remove = old?.partial.length ? 1 : 0;
      let data = block;
      if (old) {
        const delta = block.subarray(old.guard.length);
        data = remove ? Buffer.concat([old.partial, delta]) : delta;
      } else if (floor) {
        const first = block.indexOf(10) + 1;
        if (!first || first === block.length) throw Error('No complete record fits in the last 8 MiB.');
        data = block.subarray(first);
      }
      const base = size - data.length;
      const terminated = data.at(-1) === 10;
      const partial = terminated ? Buffer.alloc(0) : Buffer.from(data.subarray(data.lastIndexOf(10) + 1));
      const added: Row[] = [];
      let end = data.length - Number(terminated);
      let budget = 2 * byteLimit;
      while (data.length && end >= 0 && added.length < limit) {
        const start = end ? data.lastIndexOf(10, end - 1) + 1 : 0;
        let text = data.toString('utf8', start, end).replace(/\r$/, '');
        if (!base && !start) text = text.replace(/^\uFEFF/, '');
        if (format && /^\s*[\[{]/.test(text)) text = pretty(text) ?? text;
        budget -= text.length;
        if (budget < 0) break;
        added.push({offset:base + start, text});
        end = start - 1;
      }
      const rows = added.slice();
      if (old) {
        for (let i = remove; i < old.rows.length && rows.length < limit; i++) {
          const row = old.rows[i];
          budget -= row.text.length;
          if (row.offset < floor || budget < 0) break;
          rows.push(row);
        }
      }
      const lineDelta = added.reduce((n, row) => n + lines(row.text), 0)
        - (old && remove ? lines(old.rows[0].text) : 0);
      this.previous = {id, size, rows, partial, guard, limit, format};
      return {reset:!old, remove, added, rows, bytesRead, lineDelta};
    } catch (error) {
      this.previous = undefined;
      throw error;
    } finally {
      await file.close();
    }
  }
}
