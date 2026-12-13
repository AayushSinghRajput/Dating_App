export interface ProfileStrengthInput {
  totalPhotoCount: number;
  bio: string;
  name: string;
  age: string;
  location: string;
  gender: string;
  interestedIn: string;
  profession: string;
  education: string;
  prompts: { answer: string }[];
}

/**
 * Calculates a 0–100 profile completeness score from profile form fields.
 */
export function calculateProfileStrength({
  totalPhotoCount,
  bio,
  name,
  age,
  location,
  gender,
  interestedIn,
  profession,
  education,
  prompts,
}: ProfileStrengthInput): number {
  let score = 0;
  if (totalPhotoCount >= 1) score += 25;
  if (totalPhotoCount >= 3) score += 15;
  if (bio.trim().length > 15) score += 15;
  if (name.trim() && age.trim()) score += 10;
  if (location.trim()) score += 10;
  if (gender && interestedIn) score += 10;
  if (profession.trim() || education.trim()) score += 5;
  if (prompts.some((p) => p.answer.trim().length > 0)) score += 10;
  return Math.min(100, score);
}
