export async function loadSharedNotebook(api, storage) {
  let migrationError = '';
  try {
    const legacy = JSON.parse(storage?.getItem('picinfiniti.coach.prototype.v1') || 'null');
    if (Array.isArray(legacy) && legacy.length) {
      // Idempotent import: preserve the original copy and let SQLite keep any
      // newer edits/statuses when the same ID has already been imported.
      await api('/meetings/import', {meetings: legacy});
    }
  } catch {
    migrationError = 'Older browser notes could not be imported. Their browser copy is preserved; the shared SQLite notebook is loaded below.';
  }
  return {meetings: await api('/meetings', undefined, 'GET'), migrationError};
}
