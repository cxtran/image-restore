const groups = ['original', 'Vietnamese', 'Chinese', 'Asian', 'Caucasian', 'African'];

function resolveEthnicity(value = 'original') {
  if (!groups.includes(value)) {
    throw Object.assign(new Error('Invalid ethnic group'), { status: 422 });
  }
  return value;
}

function ethnicityInstructions(value) {
  if (value === undefined) return '';
  const labels = { Asian: 'East Asian', Caucasian: 'White / European', African: 'Black / African' };
  const group = resolveEthnicity(value);
  if (group === 'original') {
    return 'Use the source photograph as the reference for the subject\'s visible appearance. Preserve facial features, natural skin tone, hair and identity as shown. No ethnic-group label is supplied. Do not infer ethnicity or impose ethnicity-based features. Where details are unclear, preserve their original softness rather than inventing features.';
  }
  return `User-selected ethnic group for the selected subject: ${labels[group] || group}. Treat this as user-provided context, not a request to change identity. Preserve the source person's facial features, natural skin tone and appearance; do not stereotype or alter other people in the photo.`;
}

module.exports = { resolveEthnicity, ethnicityInstructions };
