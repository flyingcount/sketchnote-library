import { describe, expect, it } from "vitest";
import { buildZip, crc32 } from "./zip";

function readU16(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8);
}

function readU32(buf: Uint8Array, offset: number): number {
  return (buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16) | (buf[offset + 3] << 24)) >>> 0;
}

/** Tiny store-mode reader used only to round-trip archives in tests. */
function readZip(buf: Uint8Array): { name: string; data: Uint8Array; crc: number }[] {
  expect(readU32(buf, buf.length - 22)).toBe(0x06054b50);
  const count = readU16(buf, buf.length - 12);
  const centralSize = readU32(buf, buf.length - 10);
  const centralOffset = readU32(buf, buf.length - 6);
  expect(centralOffset + centralSize).toBe(buf.length - 22);
  const entries: { name: string; data: Uint8Array; crc: number }[] = [];
  let cursor = centralOffset;
  for (let i = 0; i < count; i++) {
    expect(readU32(buf, cursor)).toBe(0x02014b50);
    const crc = readU32(buf, cursor + 16);
    const size = readU32(buf, cursor + 24);
    const nameLen = readU16(buf, cursor + 28);
    const extraLen = readU16(buf, cursor + 30);
    const commentLen = readU16(buf, cursor + 32);
    const localOffset = readU32(buf, cursor + 42);
    const name = new TextDecoder().decode(buf.subarray(cursor + 46, cursor + 46 + nameLen));
    expect(readU32(buf, localOffset)).toBe(0x04034b50);
    const localNameLen = readU16(buf, localOffset + 26);
    const localExtra = readU16(buf, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtra;
    const data = buf.subarray(dataStart, dataStart + size);
    expect(crc32(data)).toBe(crc);
    entries.push({ name, data, crc });
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

describe("crc32", () => {
  it("matches known vectors", () => {
    expect(crc32(new Uint8Array())).toBe(0);
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new TextEncoder().encode("The quick brown fox jumps over the lazy dog"))).toBe(0x414fa339);
  });
});

describe("buildZip", () => {
  it("round-trips stored files, including UTF-8 names and nested folders", () => {
    const hello = new TextEncoder().encode("hello icon");
    const svg = new TextEncoder().encode("<svg></svg>");
    const zip = buildZip(
      [
        { name: "concepts/light-bulb.png", data: hello },
        { name: "svg/concepts/light-bulb.svg", data: svg },
      ],
      new Date("2026-12-28T12:00:00Z"),
    );
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    const entries = readZip(zip);
    expect(entries.map((e) => e.name)).toEqual(["concepts/light-bulb.png", "svg/concepts/light-bulb.svg"]);
    expect(new TextDecoder().decode(entries[0].data)).toBe("hello icon");
    expect(new TextDecoder().decode(entries[1].data)).toBe("<svg></svg>");
    const flags = zip[6] | (zip[7] << 8);
    expect(flags & 0x0800).toBe(0x0800);
  });

  it("writes an empty archive with a valid end record", () => {
    const zip = buildZip([]);
    expect(readZip(zip)).toEqual([]);
  });
});
