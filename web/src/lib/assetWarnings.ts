const HERO_PORTRAITS = [
  'tariq_zayn.png', 'elena_reyes.png', 'nadia_volkov.png', 'sora_takahashi.png',
  'marcus_hale.png', 'julian_mercer.png', 'kaelen_voss.png',
] as const;

export async function warnForMissingHeroPortraits(): Promise<void> {
  const missing: string[] = [];
  await Promise.all(HERO_PORTRAITS.map(async (filename) => {
    try {
      const response = await fetch(`/heroes/${filename}`, { method: 'HEAD', cache: 'no-store' });
      if (!response.ok) missing.push(filename);
    } catch {
      missing.push(filename);
    }
  }));
  if (missing.length) {
    console.warn(`[SANCTUARY ASSETS] Missing hero PNGs in web/public/heroes/: ${missing.join(', ')}`);
  }
}
