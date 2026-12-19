function photoKind(version) {
  if (Number(version.is_generated) === 1 || (Number(version.version_num) === 1 && /^\/uploads\/generated-/.test(version.file_path || ''))) return 'generated';
  if (Number(version.is_prepared) === 1) return 'prepared';
  return Number(version.version_num) > 1 ? 'restored' : 'uploaded';
}
module.exports = { photoKind };
