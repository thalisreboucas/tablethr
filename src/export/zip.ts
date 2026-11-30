/**
 * ZIP mínimo (sem compressão, método STORE) — suficiente para montar .xlsx.
 */

let CRC_TABLE: Uint32Array | null = null;
function crcTable(): Uint32Array {
    if (CRC_TABLE) return CRC_TABLE;
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    CRC_TABLE = t;
    return t;
}

export function crc32(data: Uint8Array): number {
    const t = crcTable();
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++) c = t[(c ^ data[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

export function utf8(s: string): Uint8Array {
    return new TextEncoder().encode(s);
}

/** Monta o arquivo ZIP com os arquivos dados (nome → conteúdo). */
export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
    const parts: Uint8Array[] = [];
    const central: Uint8Array[] = [];
    let offset = 0;
    const u16 = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff];
    const u32 = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
    for (const f of files) {
        const name = utf8(f.name);
        const crc = crc32(f.data);
        const size = f.data.length;
        // Cabeçalho local (bit 11 = nomes em UTF-8)
        const local = new Uint8Array([
            ...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
            ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0)
        ]);
        parts.push(local, name, f.data);
        central.push(
            new Uint8Array([
                ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
                ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
                ...u32(0), ...u32(offset)
            ]),
            name
        );
        offset += local.length + name.length + size;
    }
    const centralSize = central.reduce((n, p) => n + p.length, 0);
    const end = new Uint8Array([
        ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(centralSize), ...u32(offset), ...u16(0)
    ]);
    const all = [...parts, ...central, end];
    const total = all.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    all.forEach(p => {
        out.set(p, at);
        at += p.length;
    });
    return out;
}
