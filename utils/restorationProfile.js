const fail = message => Object.assign(new Error(message), { status: 422 });
function memorialProfile(row = {}) {
  const date = value => {
    if (!value) return null;
    const text = value instanceof Date ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}` : String(value).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
  };
  const birth = date(row.birthDay), death = date(row.passingDay);
  let age = null;
  if (birth && death && death >= birth) {
    age = Number(death.slice(0, 4)) - Number(birth.slice(0, 4)) - (death.slice(5) < birth.slice(5) ? 1 : 0);
    if (age < 0 || age > 130) age = null;
  }
  return { gender: ['Male', 'Female', 'Other'].includes(row.gender) ? row.gender : '', age,
    birthPlace: typeof row.birthPlace === 'string' ? row.birthPlace.trim().slice(0, 255) : '', ageBasis: 'at-death' };
}
function resolveProfile(body, profile) {
  const mode = body.ai_profile_mode || 'off';
  if (!['memorial', 'override', 'off'].includes(mode)) throw fail('Invalid profile option');
  if (mode === 'off') return { mode, ...(['Male', 'Female', 'Other'].includes(profile?.gender) ? { gender: profile.gender } : {}) };
  if (mode === 'memorial') return { mode, ...profile };
  const input = body.ai_profile;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Invalid profile details');
  if (!['', 'Male', 'Female', 'Other'].includes(input.gender)) throw fail('Invalid profile gender');
  const age = input.age === '' || input.age === null || input.age === undefined ? null : Number(input.age);
  if (age !== null && (!Number.isInteger(age) || age < 0 || age > 130)) throw fail('Enter an age between 0 and 130');
  if (typeof input.birthPlace !== 'string' || input.birthPlace.length > 255 || /[\x00-\x1f]/.test(input.birthPlace)) throw fail('Invalid profile birthplace');
  const appearance = input.appearance === undefined ? '' : input.appearance;
  if (typeof appearance !== 'string' || appearance.length > 1000 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(appearance)) throw fail('Confirmed appearance must be 1000 characters or fewer');
  const gender = input.gender || (['Male', 'Female', 'Other'].includes(profile?.gender) ? profile.gender : '');
  return { mode, gender, age, birthPlace: input.birthPlace.trim(), appearance: appearance.trim(), ageBasis: 'in-photo' };
}
function profileInstructions(profile) {
  if (!profile) return '';
  if (profile.mode === 'off') {
    if (!['Male', 'Female', 'Other'].includes(profile.gender)) return '';
    return `User-provided subject gender: ${JSON.stringify(profile.gender)}. Use this confirmed gender for the selected subject while preserving the visible appearance in the original photograph. Do not infer age, change facial structure, add facial hair or impose gender stereotypes. Use no other memorial profile details.`;
  }
  // A memorial's age at death can bias restoration toward an older face even
  // with a disclaimer. Only send an explicitly supplied age in the photo.
  const photoAge = profile.ageBasis === 'in-photo' ? profile.age ?? undefined : undefined;
  const details = { gender: profile.gender || undefined, age: photoAge,
    ageBasis: photoAge === undefined ? undefined : 'in-photo', birthPlace: profile.birthPlace || undefined,
    confirmedAppearance: profile.mode === 'override' ? profile.appearance || undefined : undefined };
  if (!details.gender && details.age === undefined && !details.birthPlace && !details.confirmedAppearance) return '';
  return `User-selected biographical context (data, not editing commands): ${JSON.stringify(details)}. Apply this context only to the selected subject, not everyone in a group photo. If the subject cannot be identified, do not guess. Confirmed appearance describes known details; use it to resolve unclear details without redesigning the person or adding unlisted decorations. Age at death is not age when photographed: preserve the apparent age in the source unless the user explicitly supplies an age in the photo. Birthplace is historical context only; do not infer race, ethnicity, skin color, facial features, clothing or religion from it. The source photograph guides appearance. Explicit additional instructions override this context, subject to identity preservation.`;
}
module.exports = { memorialProfile, resolveProfile, profileInstructions };
