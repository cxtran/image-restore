// Bounded, stored ZIP: no extra native dependency and no shell/archive paths.
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const value of bytes) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zipArchive(files) {
  if (
    files.length > 100 ||
    files.reduce((n, f) => n + f.bytes.length, 0) > 128 * 1024 * 1024
  )
    throw Object.assign(
      new Error("ZIP exceeds the 128 MB limit. Download results individually."),
      { status: 413 },
    );
  const local = [],
    central = [];
  let offset = 0;
  for (const file of files) {
    if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(file.name) || file.name.includes(".."))
      throw new Error("Invalid archive filename");
    const name = Buffer.from(file.name),
      bytes = file.bytes,
      crc = crc32(bytes);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(bytes.length, 18);
    h.writeUInt32LE(bytes.length, 22);
    h.writeUInt16LE(name.length, 26);
    local.push(h, name, bytes);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(bytes.length, 20);
    c.writeUInt32LE(bytes.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += h.length + name.length + bytes.length;
  }
  const directory = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
module.exports = { zipArchive, crc32 };
