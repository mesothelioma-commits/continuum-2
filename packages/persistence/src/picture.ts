import { createHash } from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';

export const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');

export function decoded(value: string, max: number) {
    const b = Buffer.from(value,'base64');
    if (b.length > max || b.toString('base64') !== value) throw new Error('Invalid encoding');
    return b;
}

/** Accept bounded, non-interlaced 8-bit RGB(A) PNG. Verify chunks and scan lines,
 * strip all ancillary metadata and never serve bytes as active documents. */
export function cleanPicture(value: string) {
    const b = decoded(value,4194304);
    const bad = () => { throw new Error('Invalid picture'); };
    if (b.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') bad();
    const parts = [b.subarray(0,8)], data: Buffer[] = [];
    let stride = 0, height = 0, count = 0;
    for (let i=8; i+12<=b.length;) {
        const n = b.readUInt32BE(i), end = i+12+n, kind = b.toString('latin1',i+4,i+8), h = i+8;
        if (++count > 8192 || end > b.length || crc32(b.subarray(i+4,end-4)) !== b.readUInt32BE(end-4)) bad();
        if (kind === 'IHDR') {
            if (i !== 8 || n !== 13 || b[h+8] !== 8 || ![2,6].includes(b[h+9]!) || b[h+10] || b[h+11] || b[h+12]) bad();
            const width = b.readUInt32BE(h); height = b.readUInt32BE(h+4);
            if (!width || !height || width>4096 || height>4096 || width*height>4194304) bad();
            stride = 1 + width * (b[h+9] === 6 ? 4 : 3);
        } else if (!stride) bad();
        else if (kind === 'IDAT') data.push(b.subarray(h,end-4));
        else if (kind === 'IEND') {
            if (n || end !== b.length) bad();
            const pixels = inflateSync(Buffer.concat(data),{ maxOutputLength: stride*height });
            if (pixels.length !== stride*height) bad();
            for (let row=0; row<height; row++) if (pixels[row*stride]! > 4) bad();
            const png = Buffer.concat([...parts,b.subarray(i,end)]);
            return { hash: digest(png), png: png.toString('base64') };
        } else {
            if (!/^[a-z][a-zA-Z]{3}$/.test(kind)) bad();
            i = end; continue;
        }
        parts.push(b.subarray(i,end)); i = end;
    }
    throw new Error('Incomplete PNG');
}
