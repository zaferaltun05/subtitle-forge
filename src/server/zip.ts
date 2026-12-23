/** Writes ZIP files. The same content always gives the same bytes, because no time is stored. */
import { crc32, deflateRawSync } from 'node:zlib';

export function zip(files: { name: string; data: Uint8Array }[]): Buffer {
  const body: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const { name, data } of files) {
    const title = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data, { level: 9 });
    const same = Buffer.alloc(26); // the part that both headers share
    same.writeUInt16LE(20, 0);
    same.writeUInt16LE(0x0800, 2); // names are UTF-8
    same.writeUInt16LE(8, 4);
    same.writeUInt16LE(0x21, 8); // 1 January 1980
    same.writeUInt32LE(crc32(data), 10);
    same.writeUInt32LE(packed.length, 14);
    same.writeUInt32LE(data.length, 18);
    same.writeUInt16LE(title.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), same, title, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    list.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), same, tail, title]));
    body.push(local);
    at += local.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(directory.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...body, directory, Buffer.from('PK\x05\x06'), end]);
}
