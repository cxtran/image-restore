(function (root) {
  function groupPhotos(photos) {
    const groups = { restored: [], generated: [], uploaded: [], prepared: [] };
    for (const photo of photos) {
      const versions = photo.versions?.length ? photo.versions : [{ version_num: 1, file_path: photo.original_path || photo.current_path }];
      const byKind = new Map();
      for (const version of versions) {
        if (!version.file_path) continue;
        const fallback = Number(version.version_num) > 1 ? 'restored' : /^\/uploads\/generated-/.test(version.file_path) ? 'generated' : 'uploaded';
        const kind = Object.hasOwn(groups, version.kind) ? version.kind : fallback;
        if (!byKind.has(kind)) byKind.set(kind, []);
        byKind.get(kind).push(version);
      }
      for (const [kind, matching] of byKind) {
        matching.sort((a, b) => Number(b.version_num) - Number(a.version_num));
        groups[kind].push({ photo, version: matching[0], count: matching.length });
      }
    }
    return groups;
  }
  function latestPhotos(photos) {
    return photos.flatMap(photo => {
      const versions = (photo.versions?.length ? photo.versions : [{ version_num: 1, file_path: photo.current_path || photo.original_path }]).filter(version => version.file_path);
      if (!versions.length) return [];
      const version = versions.find(version => version.file_path === photo.current_path) || [...versions].sort((a, b) => Number(b.version_num) - Number(a.version_num))[0];
      return [{ photo, version, count: versions.length }];
    });
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { groupPhotos, latestPhotos };
  else root.PhotoLibraryGroups = { groupPhotos, latestPhotos };
})(typeof window === 'undefined' ? globalThis : window);
